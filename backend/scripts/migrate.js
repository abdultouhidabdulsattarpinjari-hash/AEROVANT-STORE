import { loadConfig } from '../src/config.js';
import { createSqliteDatabase } from '../src/db.js';

const config = loadConfig();
const db = createSqliteDatabase(config.sqlitePath);
const catCount = db.one('SELECT COUNT(*) AS cnt FROM categories')?.cnt || 0;
const setCount = db.one('SELECT COUNT(*) AS cnt FROM system_settings')?.cnt || 0;
db.close();

console.log(`Migration complete: ${config.sqlitePath}`);
console.log(`Categories seeded: ${catCount}, System settings: ${setCount}`);
console.log('For PostgreSQL production deployments, apply backend/migrations/001_initial_schema.sql and 002_seed_categories_and_settings.sql via psql or Supabase CLI.');
