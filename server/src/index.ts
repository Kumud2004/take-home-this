import 'dotenv/config';
import { createDatabaseClient, runMigrations } from './db/client.js';
import { seedDatabase } from './db/seed.js';
import { createApp } from './app.js';

async function main() {
  const port = Number(process.env.PORT || 4000);
  const db = await createDatabaseClient();
  await runMigrations(db);
  const seeded = await seedDatabase(db);
  if (seeded) {
    console.log(`Auto-seeded initial demo dataset (${db.dialect}).`);
  }

  const app = createApp(db);
  const server = app.listen(port, () => {
    console.log(`Hiring Pipeline API listening on http://localhost:${port} (${db.dialect})`);
  });

  const shutdown = async () => {
    server.close();
    await db.close();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
