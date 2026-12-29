import { initDatabase } from './index.js';
import { seedDatabaseIfEmpty } from './seed-data.js';

async function run() {
  const ctx = await initDatabase();
  await seedDatabaseIfEmpty(ctx.db);
  await ctx.close();
}

run().catch((err) => {
  console.error('[seed] failed:', err);
  process.exit(1);
});
