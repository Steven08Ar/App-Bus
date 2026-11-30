import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { RetentionService } from '../privacy/retention.service';
import { loadLocalEnv } from './load-env';

/** Ejecuta una vez la purga por retención: npm run retention:run */
async function main(): Promise<void> {
  loadLocalEnv();
  // Solo esta ejecución manual: que no se programe además la tarea periódica.
  process.env.RETENTION_JOB_ENABLED = 'false';

  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn', 'log'],
  });
  try {
    const result = await app.get(RetentionService).runOnce();
    console.log(
      `Retención aplicada: ${result.total} filas afectadas`,
      result.byContributor,
    );
    if (result.failed.length > 0) {
      console.error('Contribuyentes con error:', result.failed.join(', '));
      process.exitCode = 1;
    }
  } finally {
    await app.close();
  }
}

main().catch((err: unknown) => {
  console.error('Error al ejecutar la retención:', err);
  process.exit(1);
});
