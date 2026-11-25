import * as fs from 'node:fs';
import * as path from 'node:path';
import { cargarDatosDesdeCarpeta } from '../cargadorDatos';
import { cargarEnvLocal, parsearArgumentos } from '../config';

export const RUTAS_FICTICIAS_DEFECTO = [
  '00000000-0000-4000-8000-000000000101',
  '00000000-0000-4000-8000-000000000102',
  '00000000-0000-4000-8000-000000000103',
] as const;

export interface ConfigCarga {
  clientes: number;
  duracionSegundos: number;
  rampaSegundos: number;
  escalonamientoMs: number;
  wsUrl: string;
  urlBase: string;
  token: string;
  email: string;
  password: string;
  sinAuth: boolean;
  routeIds: string[];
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

function resolverRutasSuscripcion(
  valorCrudo: string | undefined,
  directorioBase: string,
): string[] {
  if (valorCrudo && valorCrudo.trim() !== '') {
    const ids = valorCrudo
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    if (ids.length > 10) {
      throw new Error('No se pueden suscribir más de 10 rutas por conexión WebSocket.');
    }
    return ids;
  }

  const carpetaDatos = path.resolve(directorioBase, process.env.SIMULADOR_RUTA_DATOS ?? './datos');
  if (fs.existsSync(carpetaDatos)) {
    try {
      const { rutas } = cargarDatosDesdeCarpeta(carpetaDatos);
      const ids = Array.from(rutas.keys()).slice(0, 10);
      if (ids.length > 0) {
        return ids;
      }
    } catch {
      // Usa los IDs ficticios por defecto si la carpeta no tiene datos cargables.
    }
  }

  return [...RUTAS_FICTICIAS_DEFECTO];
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

  const routeIds = resolverRutasSuscripcion(
    cli.rutas ?? cli['ruta-id'] ?? process.env.CARGA_RUTAS,
    directorioBase,
  );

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
    urlBase:
      cli.url ??
      process.env.CARGA_URL_BASE ??
      process.env.SIMULADOR_URL_BASE ??
      'http://localhost:3000',
    token: cli.token ?? process.env.CARGA_TOKEN ?? process.env.SIMULADOR_TOKEN ?? '',
    email: cli.email ?? process.env.CARGA_EMAIL ?? '',
    password: cli.password ?? process.env.CARGA_PASSWORD ?? '',
    sinAuth:
      cli['sin-auth'] !== undefined
        ? leerBooleano(cli['sin-auth'])
        : leerBooleano(process.env.CARGA_SIN_AUTH),
    routeIds,
    suscripcionPersonalizada: parsearJsonOpcional(
      cli.suscripcion ?? process.env.CARGA_SUSCRIPCION_JSON,
    ),
    tipoSuscripcion:
      cli['tipo-suscripcion'] ?? process.env.CARGA_TIPO_SUSCRIPCION ?? 'route.subscribe',
    sinSuscripcion:
      cli['sin-suscripcion'] !== undefined
        ? leerBooleano(cli['sin-suscripcion'])
        : leerBooleano(process.env.CARGA_SIN_SUSCRIPCION),
    tipoEvento:
      cli['tipo-evento'] ?? process.env.CARGA_TIPO_EVENTO ?? 'bus.position.updated',
    timeoutConexionMs: leerEnteroPositivo(
      cli['timeout-conexion-ms'] ?? process.env.CARGA_TIMEOUT_CONEXION_MS,
      'timeout-conexion-ms',
      5000,
    ),
    rutaSalida,
  };
}
