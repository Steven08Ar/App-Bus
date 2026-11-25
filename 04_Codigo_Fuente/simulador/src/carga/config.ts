import * as path from 'node:path';
import { cargarEnvLocal, parsearArgumentos } from '../config';

export interface ConfigCarga {
  clientes: number;
  duracionSegundos: number;
  rampaSegundos: number;
  escalonamientoMs: number;
  wsUrl: string;
  token: string;
  suscripcionPersonalizada: unknown | null;
  tipoSuscripcion: string;
  sinSuscripcion: boolean;
  tipoEvento: string;
  timeoutConexionMs: number;
  rutaSalida: string | null;
}

function leerEnteroPositivo(valor: string | undefined, nombre: string, defecto: number): number {
  if (!valor || valor.trim() === '') {
    return defecto;
  }
  const n = Number(valor);
  if (!Number.isInteger(n) || n <= 0) {
    throw new Error(`El parámetro ${nombre} debe ser un entero positivo (recibido: "${valor}").`);
  }
  return n;
}

function leerNumeroNoNegativo(valor: string | undefined, nombre: string, defecto: number): number {
  if (!valor || valor.trim() === '') {
    return defecto;
  }
  const n = Number(valor);
  if (!Number.isFinite(n) || n < 0) {
    throw new Error(`El parámetro ${nombre} debe ser un número mayor o igual a cero (recibido: "${valor}").`);
  }
  return n;
}

function leerNumeroPositivo(valor: string | undefined, nombre: string, defecto: number): number {
  if (!valor || valor.trim() === '') {
    return defecto;
  }
  const n = Number(valor);
  if (!Number.isFinite(n) || n <= 0) {
    throw new Error(`El parámetro ${nombre} debe ser un número positivo (recibido: "${valor}").`);
  }
  return n;
}

function leerBooleano(valor: string | undefined): boolean {
  if (!valor) {
    return false;
  }
  const normalizado = valor.trim().toLowerCase();
  return normalizado === 'true' || normalizado === '1' || normalizado === 'si';
}

function parsearJsonOpcional(valor: string | undefined): unknown | null {
  if (!valor || valor.trim() === '') {
    return null;
  }
  try {
    return JSON.parse(valor) as unknown;
  } catch (error) {
    const detalle = error instanceof Error ? error.message : String(error);
    throw new Error(`El parámetro --suscripcion no contiene JSON válido: ${detalle}`);
  }
}

export function cargarConfiguracionCarga(
  argv: readonly string[] = process.argv.slice(2),
  directorioBase: string = process.cwd(),
): ConfigCarga {
  cargarEnvLocal(path.join(directorioBase, '.env'));
  const cli = parsearArgumentos(argv);

  const clientes = leerEnteroPositivo(
    cli.clientes ?? process.env.CARGA_CLIENTES,
    'clientes',
    10,
  );
  const duracionSegundos = leerNumeroPositivo(
    cli.duracion ?? process.env.CARGA_DURACION_SEGUNDOS,
    'duracion',
    30,
  );
  const rampaSegundos = leerNumeroNoNegativo(
    cli.rampa ?? process.env.CARGA_RAMPA_SEGUNDOS,
    'rampa',
    5,
  );

  const escalonamientoCrudo = cli['escalonamiento-ms'] ?? process.env.CARGA_ESCALONAMIENTO_MS;
  const escalonamientoMs =
    escalonamientoCrudo && escalonamientoCrudo.trim() !== ''
      ? leerNumeroNoNegativo(escalonamientoCrudo, 'escalonamiento-ms', 0)
      : clientes > 1 && rampaSegundos > 0
        ? Math.round((rampaSegundos * 1000) / (clientes - 1))
        : 0;

  const salidaCruda = cli.salida ?? process.env.CARGA_SALIDA;
  const rutaSalida =
    salidaCruda && salidaCruda.trim() !== ''
      ? path.resolve(directorioBase, salidaCruda.trim())
      : null;

  return {
    clientes,
    duracionSegundos,
    rampaSegundos,
    escalonamientoMs,
    wsUrl:
      cli['ws-url'] ??
      process.env.CARGA_WS_URL ??
      process.env.SIMULADOR_WS_URL ??
      'ws://localhost:3000/ws',
    token: cli.token ?? process.env.CARGA_TOKEN ?? process.env.SIMULADOR_TOKEN ?? '',
    suscripcionPersonalizada: parsearJsonOpcional(
      cli.suscripcion ?? process.env.CARGA_SUSCRIPCION_JSON,
    ),
    tipoSuscripcion:
      cli['tipo-suscripcion'] ?? process.env.CARGA_TIPO_SUSCRIPCION ?? 'suscribir',
    sinSuscripcion:
      cli['sin-suscripcion'] !== undefined
        ? leerBooleano(cli['sin-suscripcion'])
        : leerBooleano(process.env.CARGA_SIN_SUSCRIPCION),
    tipoEvento: cli['tipo-evento'] ?? process.env.CARGA_TIPO_EVENTO ?? 'bus.posicion',
    timeoutConexionMs: leerEnteroPositivo(
      cli['timeout-conexion-ms'] ?? process.env.CARGA_TIMEOUT_CONEXION_MS,
      'timeout-conexion-ms',
      5000,
    ),
    rutaSalida,
  };
}
