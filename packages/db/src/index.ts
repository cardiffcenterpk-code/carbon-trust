import { PrismaClient } from '@prisma/client';

/**
 * Singleton Prisma client. Importing `prisma` anywhere in the monorepo gives the
 * same pooled connection. Re-exports Prisma's generated types and enums too.
 */
export const prisma = new PrismaClient();
export * from '@prisma/client';
