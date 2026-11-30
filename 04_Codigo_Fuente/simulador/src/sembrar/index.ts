import * as path from 'node:path';
import { cargarConfiguracionSembrar } from './config';
import {
  ResultadoSiembra,
  ejecutarSimulacionPostSiembra,
  sembrarDatosEnBackend,
} from './sembrador';

function imprimirResumenSiembra(resultado: ResultadoSiembra): void {
  console.log('============================================================');
  console.log('SIEMBRA DE DATOS FICTICIOS COMPLETADA');
  console.log('============================================================');
  console.log(
    `Paradas            : creadas=${resultado.paradas.creados}, existentes=${resultado.paradas.existentes}`,
  );
  console.log(
    `Rutas              : creadas=${resultado.rutas.creados}, existentes=${resultado.rutas.existentes} (secuencias actualizadas: ${resultado.secuenciasActualizadas})`,
  );
  console.log(
    `Cuentas BUS        : creadas=${resultado.usuariosBus.creados}, existentes=${resultado.usuariosBus.existentes}`,
  );
  console.log(
    `Buses              : creados=${resultado.buses.creados}, existentes=${resultado.buses.existentes}`,
  );
  console.log('------------------------------------------------------------');
  console.log('Cuentas BUS (las contraseñas generadas se muestran UNA SOLA VEZ):');
  for (const cred of resultado.credencialesBus) {
    if (cred.passwordGenerada) {
      console.log(
        `  - ${cred.plate} (${cred.busCode}) | ${cred.email} | clave: ${cred.passwordGenerada}`,
      );
    } else {
      console.log(
        `  - ${cred.plate} (${cred.busCode}) | ${cred.email} | (cuenta ya existente; contraseña previa conservada)`,
      );
    }
  }
  console.log('============================================================');
}

async function main(): Promise<void> {
  const directorioRaizSimulador = path.resolve(__dirname, '../..');
  const config = cargarConfiguracionSembrar(process.argv.slice(2), directorioRaizSimulador);

  console.log(`[sembrar] Conectando como ADMIN a ${config.urlBase}...`);
  const resultado = await sembrarDatosEnBackend({
    urlBase: config.urlBase,
    emailAdmin: config.emailAdmin,
    passwordAdmin: config.passwordAdmin,
    rutaDatos: config.rutaDatos,
  });

  imprimirResumenSiembra(resultado);

  if (!config.simular) {
    return;
  }

  console.log(
    `[sembrar] Iniciando simulación en modo ${config.modoSimulacion} (${config.wsUrl}) cada ${config.intervaloMs} ms...`,
  );

  await ejecutarSimulacionPostSiembra(resultado, {
    urlBase: config.urlBase,
    wsUrl: config.wsUrl,
    modo: config.modoSimulacion,
    intervaloMs: config.intervaloMs,
    pasosMaximos: config.pasosMaximos,
    tamanoLote: config.tamanoLote,
    precisionMetros: config.precisionMetros,
    velocidadGlobalKmh: config.velocidadGlobalKmh,
    claveBusExistente: config.claveBusExistente,
    registrarControlador: (simulador) => {
      const detener = (): void => {
        simulador.detener();
      };
      process.once('SIGINT', detener);
      process.once('SIGTERM', detener);
    },
    alOcurrirErrorEnvio: (error, evento) => {
      const detalle = error instanceof Error ? error.message : String(error);
      console.error(`[sembrar] Error enviando posición de ${evento.placa}: ${detalle}`);
    },
  });
}

main().catch((error: unknown) => {
  const mensaje = error instanceof Error ? error.message : String(error);
  console.error(`[sembrar] Error fatal: ${mensaje}`);
  process.exitCode = 1;
});
