import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzlePglite, type PgliteDatabase } from 'drizzle-orm/pglite';
import { drizzle as drizzlePg, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { config } from '../config.js';
import * as schema from './schema.js';
import { SCHEMA_DDL } from './migrations.js';

export type AppDb = PgliteDatabase<typeof schema>;

export interface DatabaseContext {
  db: AppDb;
  driver: 'pglite' | 'postgres';
  close: () => Promise<void>;
}

let cachedContext: DatabaseContext | null = null;

export async function initDatabase(options?: {
  databaseUrl?: string;
  pgliteDir?: string;
  inMemory?: boolean;
}): Promise<DatabaseContext> {
  if (cachedContext && !options) return cachedContext;

  const databaseUrl = options?.databaseUrl ?? config.DATABASE_URL;
  if (databaseUrl && databaseUrl.trim().length > 0) {
    const pool = new pg.Pool({ connectionString: databaseUrl });
    await pool.query(SCHEMA_DDL);
    const db = drizzlePg(pool, { schema }) as unknown as AppDb;
    const ctx: DatabaseContext = {
      db,
      driver: 'postgres',
      close: () => pool.end(),
    };
    if (!options) cachedContext = ctx;
    return ctx;
  }

  const target = options?.inMemory ? undefined : (options?.pgliteDir ?? config.pgliteDir);
  if (target) {
    fs.mkdirSync(target, { recursive: true });
  }
  const client = new PGlite(target);
  await client.waitReady;
  await client.exec(SCHEMA_DDL);
  const db = drizzlePglite(client, { schema });
  const ctx: DatabaseContext = {
    db,
    driver: 'pglite',
    close: () => client.close(),
  };
  if (!options) cachedContext = ctx;
  return ctx;
}

export function getDb(): AppDb {
  if (!cachedContext) {
    throw new Error('Database not initialized. Call initDatabase() first.');
  }
  return cachedContext.db;
}

export function resetCachedDb(): void {
  cachedContext = null;
}

export { schema };
