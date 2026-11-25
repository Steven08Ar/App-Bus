import * as fs from 'node:fs';
import * as path from 'node:path';
import { ConfigSimulador, ModoSalida } from './tipos';

export function cargarEnvLocal(rutaArchivo: string): void {
  if (!fs.existsSync(rutaArchivo)) {
    return;
  }

  const contenido = fs.readFileSync(rutaArchivo, 'utf8');
  for (const lineaCruda of contenido.split(/\r?\n/)) {
    const linea = lineaCruda.trim();
    if (!linea || linea.startsWith('#')) {
      continue;
    }
    const separador = linea.indexOf('=');
    if (separador <= 0) {
      continue;
    }
    const clave = linea.slice(0, separador).trim();
    const valor = linea.slice(separador + 1).trim();
    if (!(clave in process.env)) {
      process.env[clave] = valor;
    }
  }
}

function leerEnteroOpcional(valor: string | undefined, nombre: string): number | null {
  if (!valor || valor.trim() === '') {
    return null;
  }
  const numero = Number(valor);
  if (!Number.isInteger(numero) || numero <= 0) {
    throw new Error(`El parámetro ${nombre} debe ser un entero positivo (recibido: "${valor}").`);
  }
  return numero;
}

function leerNumeroOpcional(valor: string | undefined, nombre: string): number | null {
  if (!valor || valor.trim() === '') {
    return null;
  }
  const numero = Number(valor);
  if (!Number.isFinite(numero) || numero <= 0) {
    throw new Error(`El parámetro ${nombre} debe ser un número positivo (recibido: "${valor}").`);
  }
  return numero;
}

function parsearModo(valor: string | undefined): ModoSalida {
  const modo = (valor ?? 'consola').toLowerCase();
  if (modo === 'consola' || modo === 'http' || modo === 'ws') {
    return modo;
  }
  throw new Error(`Modo no válido "${valor}". Usa: consola, http o ws.`);
}

function parsearMetodoHttp(valor: string | undefined): 'POST' | 'PUT' | 'PATCH' {
  const metodo = (valor ?? 'POST').toUpperCase();
  if (metodo === 'POST' || metodo === 'PUT' || metodo === 'PATCH') {
    return metodo;
  }
  throw new Error(`Método HTTP no válido "${valor}". Usa: POST, PUT o PATCH.`);
}

export function parsearArgumentos(argv: readonly string[]): Record<string, string> {
  const resultado: Record<string, string> = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith('--')) {
      continue;
    }
    const sinGuiones = arg.slice(2);
    const igual = sinGuiones.indexOf('=');
    if (igual > 0) {
      resultado[sinGuiones.slice(0, igual)] = sinGuiones.slice(igual + 1);
    } else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) {
      resultado[sinGuiones] = argv[i + 1];
      i += 1;
    } else {
      resultado[sinGuiones] = 'true';
    }
  }
  return resultado;
}

export function cargarConfiguracion(
  argv: readonly string[] = process.argv.slice(2),
  directorioBase: string = process.cwd(),
): ConfigSimulador {
  cargarEnvLocal(path.join(directorioBase, '.env'));
  const cli = parsearArgumentos(argv);

  const modo = parsearModo(cli.modo ?? process.env.SIMULADOR_MODO);
  const intervaloMs =
    leerEnteroOpcional(cli.intervalo ?? process.env.SIMULADOR_INTERVALO_MS, 'intervalo') ?? 3000;
  const velocidadGlobalKmh = leerNumeroOpcional(
    cli.velocidad ?? process.env.SIMULADOR_VELOCIDAD_KMH,
    'velocidad',
  );
  const cantidadBuses =
    leerEnteroOpcional(cli.buses ?? process.env.SIMULADOR_BUSES, 'buses') ?? 3;
  const pasosMaximos = leerEnteroOpcional(cli.pasos ?? process.env.SIMULADOR_PASOS, 'pasos');
  const rutaDatos = path.resolve(
    directorioBase,
    cli.datos ?? process.env.SIMULADOR_RUTA_DATOS ?? './datos',
  );

  return {
    modo,
    intervaloMs,
    velocidadGlobalKmh,
    cantidadBuses,
    pasosMaximos,
    rutaDatos,
    urlBase: cli.url ?? process.env.SIMULADOR_URL_BASE ?? 'http://localhost:3000',
    endpointPosicion:
      cli.endpoint ?? process.env.SIMULADOR_ENDPOINT_POSICION ?? '/api/v1/buses/{busId}/posicion',
    metodoHttp: parsearMetodoHttp(cli.metodo ?? process.env.SIMULADOR_METODO_HTTP),
    wsUrl: cli['ws-url'] ?? process.env.SIMULADOR_WS_URL ?? 'ws://localhost:3000/ws',
    wsTipoMensaje: cli['ws-tipo'] ?? process.env.SIMULADOR_WS_TIPO_MENSAJE ?? 'bus.posicion',
    token: cli.token ?? process.env.SIMULADOR_TOKEN ?? '',
  };
}
