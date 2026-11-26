import './setup-env';
import * as path from 'node:path';
import { runMigrations } from '../src/db/migrate';

export default async function globalSetup(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('Falta DATABASE_URL para ejecutar las pruebas e2e');
  }
  const migrationsFolder = path.resolve(__dirname, '../drizzle');
  await runMigrations(databaseUrl, migrationsFolder);
}
