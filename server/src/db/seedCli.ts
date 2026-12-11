import 'dotenv/config';
import { createDatabaseClient, runMigrations } from './client.js';
import { seedDatabase } from './seed.js';

async function main() {
  const force = process.argv.includes('--force');
  const db = await createDatabaseClient();
  try {
    await runMigrations(db);
    const seeded = await seedDatabase(db, { force });
    console.log(
      seeded
        ? `Seeded database successfully (${db.dialect}${force ? ', forced reset' : ''}).`
        : `Database already contains users (${db.dialect}); pass --force to reset and re-seed.`
    );
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
