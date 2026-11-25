import * as path from 'node:path';
import { EjecutorCargaWs } from './clienteCarga';
import { cargarConfiguracionCarga } from './config';
import { formatearInformeConsola, guardarInformeJson } from './informe';

async function main(): Promise<void> {
  const directorioRaizSimulador = path.resolve(__dirname, '../..');
  const config = cargarConfiguracionCarga(process.argv.slice(2), directorioRaizSimulador);
  const ejecutor = new EjecutorCargaWs(config);

  const detener = (): void => {
    ejecutor.detener();
  };

  process.once('SIGINT', detener);
  process.once('SIGTERM', detener);

  console.log(
    `[carga] Iniciando prueba: ${config.clientes} clientes hacia ${config.wsUrl} durante ${config.duracionSegundos}s (escalonamiento ${config.escalonamientoMs} ms, rutas=${config.routeIds.length})...`,
  );

  const informe = await ejecutor.ejecutar();
  console.log(formatearInformeConsola(informe));

  if (config.rutaSalida) {
    const rutaGuardada = guardarInformeJson(config.rutaSalida, informe);
    console.log(`[carga] Informe JSON guardado en: ${rutaGuardada}`);
  }
}

main().catch((error: unknown) => {
  const mensaje = error instanceof Error ? error.message : String(error);
  console.error(`[carga] Error fatal: ${mensaje}`);
  process.exitCode = 1;
});
