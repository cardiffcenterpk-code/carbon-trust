import type { Metadata } from 'next';
import Link from 'next/link';
import './globals.css';

export const metadata: Metadata = {
  title: 'Carbon-Trust — Registry Integrity Ledger',
  description:
    'Tamper-evident, after-the-fact transparency for carbon credits. Search projects, inspect their full lifecycle, and verify retirements against an on-chain proof.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;500;600&family=Inter:wght@400;500&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>
        <header className="masthead">
          <div className="wrap">
            <Link href="/" className="wordmark">
              Carbon<b>·</b>Trust
            </Link>
            <nav className="nav">
              <Link href="/">Search</Link>
              <Link href="/verify">Verify</Link>
            </nav>
          </div>
        </header>
        {children}
      </body>
    </html>
  );
}
