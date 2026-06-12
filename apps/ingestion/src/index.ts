import cron from 'node-cron';
import { loadConfig } from './config.js';
import { runPipeline } from './pipeline.js';

async function runOnce() {
  const config = loadConfig();
  const startedAt = Date.now();
  console.log('[ingest] starting run', {
    projectsMode: config.verra.projectsMode,
    anchoring: config.anchor.enabled ? config.anchor.chain : 'disabled (root computed only)',
  });
  const summary = await runPipeline(config);
  console.log('[ingest] done in', ((Date.now() - startedAt) / 1000).toFixed(1), 's', summary);
  return summary;
}

const mode = process.argv[2] ?? 'run-once';

if (mode === 'run-once') {
  runOnce()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('[ingest] failed', err);
      process.exit(1);
    });
} else if (mode === 'schedule') {
  const { cron: expr } = loadConfig();
  console.log('[ingest] scheduling with cron', expr);
  cron.schedule(expr, () => {
    runOnce().catch((err) => console.error('[ingest] scheduled run failed', err));
  });
  // run once immediately on boot, then on schedule
  runOnce().catch((err) => console.error('[ingest] initial run failed', err));
} else {
  console.error(`Unknown mode "${mode}". Use "run-once" or "schedule".`);
  process.exit(1);
}
