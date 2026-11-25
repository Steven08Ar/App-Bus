import * as fs from 'node:fs';
import * as path from 'node:path';
import { InformeCarga } from './metricas';

function fmtMs(valor: number | null): string {
  return valor === null ? 'N/D' : `${valor.toFixed(2)} ms`;
}

export function formatearInformeConsola(informe: InformeCarga): string {
  const { configuracion, conexiones, mensajesPorCliente, latenciaMs } = informe;
  const lineas: string[] = [
    '============================================================',
    'INFORME DE PRUEBA DE CARGA WEBSOCKET',
    '============================================================',
    `Inicio (UTC)        : ${informe.fechaInicioUtc}`,
    `Fin (UTC)           : ${informe.fechaFinUtc}`,
    `Duración real       : ${(informe.duracionRealMs / 1000).toFixed(2)} s`,
    `Destino WS          : ${configuracion.wsUrl}`,
    `Clientes objetivo   : ${configuracion.clientesObjetivo} (escalonamiento: ${configuracion.escalonamientoMs} ms)`,
    `Evento medido       : ${configuracion.tipoEvento} | Suscripción: ${configuracion.suscripcionActiva ? 'activa' : 'desactivada'}`,
    `Token Bearer        : ${configuracion.tokenConfigurado ? 'configurado' : 'no configurado'}`,
    '------------------------------------------------------------',
    `Conexiones          : intentadas=${conexiones.intentadas}, exitosas=${conexiones.exitosas}, fallidas=${conexiones.fallidas}, desconexiones=${conexiones.desconexionesInesperadas}`,
    `Mensajes recibidos  : total=${mensajesPorCliente.total}, min/cliente=${mensajesPorCliente.min}, promedio/cliente=${mensajesPorCliente.promedio}, max/cliente=${mensajesPorCliente.max}, sin_mensajes=${mensajesPorCliente.clientesSinMensajes}`,
    `Latencia (muestras) : ${latenciaMs.muestras}`,
    `Latencia (ms)       : min=${fmtMs(latenciaMs.min)} | prom=${fmtMs(latenciaMs.promedio)} | p50=${fmtMs(latenciaMs.p50)} | p95=${fmtMs(latenciaMs.p95)} | p99=${fmtMs(latenciaMs.p99)} | max=${fmtMs(latenciaMs.max)}`,
  ];

  if (informe.erroresMuestra.length > 0) {
    lineas.push('------------------------------------------------------------');
    lineas.push(`Muestra de errores (${informe.erroresMuestra.length}):`);
    for (const err of informe.erroresMuestra) {
      lineas.push(`  - ${err}`);
    }
  }

  lineas.push('============================================================');
  return lineas.join('\n');
}

export function guardarInformeJson(rutaArchivo: string, informe: InformeCarga): string {
  const rutaResuelta = path.resolve(rutaArchivo);
  const carpetaPadre = path.dirname(rutaResuelta);
  fs.mkdirSync(carpetaPadre, { recursive: true });
  fs.writeFileSync(rutaResuelta, `${JSON.stringify(informe, null, 2)}\n`, 'utf8');
  return rutaResuelta;
}
