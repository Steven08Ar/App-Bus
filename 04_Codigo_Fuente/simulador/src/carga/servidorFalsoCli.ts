import * as path from 'node:path';
import { cargarEnvLocal, parsearArgumentos } from '../config';
import { ServidorWsFalso } from './servidorFalso';

function leerEntero(valor: string | undefined, defecto: number, permitirCero = false): number {
  if (!valor || valor.trim() === '') {
    return defecto;
  }
  const n = Number(valor);
  const minimo = permitirCero ? 0 : 1;
  if (!Number.isInteger(n) || n < minimo) {
    throw new Error(`Valor numérico inválido: "${valor}".`);
  }
  return n;
}

async function main(): Promise<void> {
  const directorioRaizSimulador = path.resolve(__dirname, '../..');
  cargarEnvLocal(path.join(directorioRaizSimulador, '.env'));
  const cli = parsearArgumentos(process.argv.slice(2));

  const puerto = leerEntero(cli.puerto ?? process.env.SERVIDOR_FALSO_PUERTO, 3000, true);
  const ruta = cli.ruta ?? process.env.SERVIDOR_FALSO_RUTA ?? '/ws';
  const token = cli.token ?? process.env.CARGA_TOKEN ?? process.env.SIMULADOR_TOKEN ?? '';
  const intervaloMs = leerEntero(
    cli.intervalo ?? process.env.SIMULADOR_INTERVALO_MS,
    3000,
    false,
  );
  const cantidadBuses = leerEntero(cli.buses ?? process.env.SIMULADOR_BUSES, 3, false);
  const sinSimulador = cli['sin-simulador'] === 'true' || cli['sin-simulador'] === '1';

  const servidor = new ServidorWsFalso({
    puerto,
    ruta,
    tokenRequerido: token,
    activarSimuladorInterno: !sinSimulador,
    intervaloSimuladorMs: intervaloMs,
    cantidadBuses,
    rutaDatos: path.join(directorioRaizSimulador, 'datos'),
  });

  await servidor.iniciar();
  console.log(`[servidor-falso] HTTP en ${servidor.obtenerUrlHttp()} | WS en ${servidor.obtenerUrl()}`);
  console.log(
    `[servidor-falso] Auth: ${token ? 'requerida (Bearer/auth + login ficticio)' : 'abierta para pruebas'} | Difusión bus.position.updated: ${sinSimulador ? 'desactivada' : `activa (${cantidadBuses} buses cada ${intervaloMs} ms)`}`,
  );
  console.log('[servidor-falso] Presiona Ctrl+C para detener.');

  const cerrar = (): void => {
    console.log('\n[servidor-falso] Deteniendo servidor...');
    void servidor.detener().then(() => {
      process.exit(0);
    });
  };

  process.once('SIGINT', cerrar);
  process.once('SIGTERM', cerrar);
}

main().catch((error: unknown) => {
  const mensaje = error instanceof Error ? error.message : String(error);
  console.error(`[servidor-falso] Error fatal: ${mensaje}`);
  process.exitCode = 1;
});
