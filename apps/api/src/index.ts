import { serve } from '@hono/node-server';
import { config } from './config.js';
import { initDatabase } from './db/index.js';
import { seedDatabaseIfEmpty } from './db/seed-data.js';
import { createApp } from './app.js';

async function main() {
  const dbCtx = await initDatabase();
  if (config.SEED_DEMO_DATA) {
    await seedDatabaseIfEmpty(dbCtx.db);
  }
  const app = createApp(dbCtx.db);

  serve({ fetch: app.fetch, port: config.API_PORT }, (info) => {
    console.log(
      `[qiyas-api] listening on http://localhost:${info.port} (db=${dbCtx.driver}, env=${config.NODE_ENV})`,
    );
  });

  const shutdown = async () => {
    await dbCtx.close();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

main().catch((err) => {
  console.error('[qiyas-api] failed to start:', err);
  process.exit(1);
});
