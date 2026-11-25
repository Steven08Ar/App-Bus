import * as path from 'node:path';
import { AdaptadorConsola } from './adaptadores/consola';
import { AdaptadorHttp } from './adaptadores/http';
import { AdaptadorTransporte } from './adaptadores/tipos';
import { AdaptadorWebSocket } from './adaptadores/websocket';
import { cargarDatosDesdeCarpeta } from './cargadorDatos';
import { cargarConfiguracion } from './config';
import { SimuladorBuses } from './simulador';
import { ConfigSimulador } from './tipos';

function crearAdaptador(config: ConfigSimulador): AdaptadorTransporte {
  if (config.modo === 'http') {
    return new AdaptadorHttp({
      urlBase: config.urlBase,
      endpointPosicion: config.endpointPosicion,
      metodo: config.metodoHttp,
      token: config.token || undefined,
    });
  }

  if (config.modo === 'ws') {
    return new AdaptadorWebSocket({
      wsUrl: config.wsUrl,
      tipoMensaje: config.wsTipoMensaje,
      token: config.token || undefined,
    });
  }

  return new AdaptadorConsola();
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
