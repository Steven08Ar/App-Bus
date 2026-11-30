import * as path from 'node:path';
import { cargarEnvLocal, parsearArgumentos } from '../config';

export interface ConfigSembrar {
  urlBase: string;
  wsUrl: string;
  emailAdmin: string;
  passwordAdmin: string;
  rutaDatos: string;
  simular: boolean;
  modoSimulacion: 'ws' | 'http';
  intervaloMs: number;
  pasosMaximos: number | null;
  tamanoLote: number;
  precisionMetros: number;
  velocidadGlobalKmh: number | null;
  claveBusExistente?: string;
}

function derivarWsUrl(urlBase: string): string {
  const sinBarra = urlBase.replace(/\/+$/, '');
  if (sinBarra.startsWith('https://')) {
    return `wss://${sinBarra.slice('https://'.length)}/ws`;
  }
  if (sinBarra.startsWith('http://')) {
    return `ws://${sinBarra.slice('http://'.length)}/ws`;
  }
  return `${sinBarra}/ws`;
}

function leerEnteroOpcional(valor: string | undefined, nombre: string): number | null {
  if (!valor || valor.trim() === '') {
    return null;
  }
  const n = Number(valor);
  if (!Number.isInteger(n) || n <= 0) {
    throw new Error(`El parámetro ${nombre} debe ser un entero positivo (recibido: "${valor}").`);
  }
  return n;
}

function leerNumeroOpcional(valor: string | undefined, nombre: string): number | null {
  if (!valor || valor.trim() === '') {
    return null;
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

function parsearModoSimulacion(valor: string | undefined): 'ws' | 'http' {
  const modo = (valor ?? 'ws').trim().toLowerCase();
  if (modo === 'ws' || modo === 'http') {
    return modo;
  }
  throw new Error(`El parámetro --modo en sembrar solo admite "ws" o "http" (recibido: "${valor}").`);
}

export function cargarConfiguracionSembrar(
  argv: readonly string[] = process.argv.slice(2),
  directorioBase: string = process.cwd(),
): ConfigSembrar {
  cargarEnvLocal(path.join(directorioBase, '.env'));
  const cli = parsearArgumentos(argv);

  const urlBase = (
    cli.url ??
    process.env.SEMBRAR_URL_BASE ??
    process.env.SIMULADOR_URL_BASE ??
    'http://localhost:3000'
  ).replace(/\/+$/, '');

  const wsUrl =
    cli['ws-url'] ??
    process.env.SEMBRAR_WS_URL ??
    derivarWsUrl(urlBase);

  const emailAdmin = (cli.email ?? process.env.SEMBRAR_ADMIN_EMAIL ?? '').trim();
  const passwordAdmin = cli.password ?? process.env.SEMBRAR_ADMIN_PASSWORD ?? '';

  if (!emailAdmin || !passwordAdmin) {
    throw new Error(
      'Debes indicar --email y --password de una cuenta ADMIN (o definir SEMBRAR_ADMIN_EMAIL y SEMBRAR_ADMIN_PASSWORD).',
    );
  }

  const tamanoLote =
    leerEnteroOpcional(cli.lote ?? process.env.SIMULADOR_HTTP_LOTE, 'lote') ?? 1;
  if (tamanoLote > 200) {
    throw new Error(`El parámetro --lote no puede superar 200 (recibido: ${tamanoLote}).`);
  }

  return {
    urlBase,
    wsUrl,
    emailAdmin,
    passwordAdmin,
    rutaDatos: path.resolve(
      directorioBase,
      cli.datos ?? process.env.SIMULADOR_RUTA_DATOS ?? './datos',
    ),
    simular:
      cli.simular !== undefined
        ? leerBooleano(cli.simular)
        : leerBooleano(process.env.SEMBRAR_SIMULAR),
    modoSimulacion: parsearModoSimulacion(cli.modo ?? process.env.SEMBRAR_MODO),
    intervaloMs:
      leerEnteroOpcional(cli.intervalo ?? process.env.SIMULADOR_INTERVALO_MS, 'intervalo') ??
      3000,
    pasosMaximos: leerEnteroOpcional(cli.pasos ?? process.env.SIMULADOR_PASOS, 'pasos'),
    tamanoLote,
    precisionMetros:
      leerNumeroOpcional(cli.precision ?? process.env.SIMULADOR_PRECISION_METROS, 'precision') ??
      10,
    claveBusExistente:
      (cli['clave-bus'] ?? process.env.SEMBRAR_CLAVE_BUS ?? '').trim() || undefined,
    velocidadGlobalKmh: leerNumeroOpcional(
      cli.velocidad ?? process.env.SIMULADOR_VELOCIDAD_KMH,
      'velocidad',
    ),
  };
}
