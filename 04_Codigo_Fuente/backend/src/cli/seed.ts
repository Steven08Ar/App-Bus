import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { seedAdminFromEnv } from '../auth/seed-admin';
import * as schema from '../db/schema';
import { loadLocalEnv } from './load-env';

async function main(): Promise<void> {
  loadLocalEnv();
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error(
      'Falta la variable de entorno DATABASE_URL para ejecutar la semilla.',
    );
  }

  const pool = new Pool({ connectionString: databaseUrl });
  try {
    const db = drizzle(pool, { schema });
    const admin = await seedAdminFromEnv(db, process.env);
    console.log(
      `Administrador sembrado correctamente: ${admin.email} (${admin.id})`,
    );
  } finally {
    await pool.end();
  }
}

main().catch((err: unknown) => {
  console.error('Error al ejecutar la semilla de administrador:', err);
  process.exit(1);
});
