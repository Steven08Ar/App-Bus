import { runMigrations } from '../db/migrate';
import { loadLocalEnv } from './load-env';

async function main(): Promise<void> {
  loadLocalEnv();
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error(
      'Falta la variable de entorno DATABASE_URL para ejecutar migraciones.',
    );
  }

  console.log('Aplicando migraciones de base de datos...');
  await runMigrations(databaseUrl);
  console.log('Migraciones aplicadas correctamente.');
}

main().catch((err: unknown) => {
  console.error('Error al aplicar migraciones:', err);
  process.exit(1);
});
