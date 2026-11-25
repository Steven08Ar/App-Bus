import * as path from 'node:path';
import { AdaptadorConsola } from './adaptadores/consola';
import { AdaptadorHttp } from './adaptadores/http';
import { ClienteSesionBackend } from './adaptadores/sesionBackend';
import { AdaptadorTransporte } from './adaptadores/tipos';
import { AdaptadorWebSocket } from './adaptadores/websocket';
import { cargarDatosDesdeCarpeta } from './cargadorDatos';
import { cargarConfiguracion } from './config';
import { SimuladorBuses } from './simulador';
import { ConfigSimulador } from './tipos';

function crearAdaptador(config: ConfigSimulador): AdaptadorTransporte {
  if (config.modo === 'consola') {
    return new AdaptadorConsola();
  }

  const sesion = new ClienteSesionBackend({
    urlBase: config.urlBase,
    email: config.email || undefined,
    password: config.password || undefined,
    accessToken: config.token || undefined,
    refreshToken: config.refreshToken || undefined,
    tripIdFijo: config.tripId || undefined,
  });

  if (config.modo === 'http') {
    return new AdaptadorHttp({
      urlBase: config.urlBase,
      tamanoLote: config.tamanoLote,
      precisionMetros: config.precisionMetros,
      sesion,
    });
  }

  return new AdaptadorWebSocket({
    wsUrl: config.wsUrl,
    precisionMetros: config.precisionMetros,
    sesion,
  });
}

async function main(): Promise<void> {
  const directorioRaizSimulador = path.resolve(__dirname, '..');
  const config = cargarConfiguracion(process.argv.slice(2), directorioRaizSimulador);
  const { rutas, buses } = cargarDatosDesdeCarpeta(config.rutaDatos, config.cantidadBuses);
  const adaptador = crearAdaptador(config);

  const simulador = new SimuladorBuses({
    buses,
    rutas,
    adaptador,
    intervaloMs: config.intervaloMs,
    velocidadGlobalKmh: config.velocidadGlobalKmh,
    alOcurrirErrorEnvio: (error, evento) => {
      const detalle = error instanceof Error ? error.message : String(error);
      console.error(`[simulador] Error enviando posición de ${evento.placa}: ${detalle}`);
    },
  });

  const detener = (): void => {
    simulador.detener();
  };

  process.once('SIGINT', detener);
  process.once('SIGTERM', detener);

  await simulador.iniciar(config.pasosMaximos);
}

main().catch((error: unknown) => {
  const mensaje = error instanceof Error ? error.message : String(error);
  console.error(`[simulador] Error fatal: ${mensaje}`);
  process.exitCode = 1;
});
