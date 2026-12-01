#!/usr/bin/env node
/**
 * Script reproducible para descargar el extracto de OpenStreetMap de Colombia (Geofabrik),
 * recortarlo al área metropolitana de Bucaramanga (Bucaramanga, Floridablanca, Girón y Piedecuesta)
 * y generar las teselas vectoriales en formato PMTiles usando Planetiler.
 *
 * Uso:
 *   node scripts/generar-mapa.mjs [--refrescar] [--maxzoom=14] [--memoria=2g]
 */

import { spawn } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const RAIZ_MAPAS = resolve(__dirname, '..');
const DIR_DESCARGAS = join(RAIZ_MAPAS, 'descargas');
const DIR_SOURCES = join(DIR_DESCARGAS, 'sources');
const DIR_TMP = join(DIR_DESCARGAS, 'tmp');

const URL_PLANETILER =
  'https://github.com/onthegomap/planetiler/releases/latest/download/planetiler.jar';
const URL_COLOMBIA_PBF =
  'https://download.geofabrik.de/south-america/colombia-latest.osm.pbf';

const RUTA_PLANETILER = join(DIR_DESCARGAS, 'planetiler.jar');
const RUTA_PBF = join(DIR_DESCARGAS, 'colombia-latest.osm.pbf');
const RUTA_PMTILES = join(DIR_DESCARGAS, 'amb.pmtiles');

/**
 * Recuadro (bounding box) del área metropolitana de Bucaramanga:
 * minLng,minLat,maxLng,maxLat
 * Cubre Bucaramanga, Floridablanca, Girón y Piedecuesta con margen operativo
 * (coincide con la envolvente geográfica del backend: lat 6.85..7.35, lng -73.35..-72.95).
 */
const BOUNDS_AMB = '-73.35,6.85,-72.95,7.35';

const args = process.argv.slice(2);
const refrescar = args.includes('--refrescar');
const argMaxZoom = args.find((a) => a.startsWith('--maxzoom='));
const maxZoom = argMaxZoom ? argMaxZoom.split('=')[1] : '14';
const argMem = args.find((a) => a.startsWith('--memoria='));
const memoriaJvm = argMem ? argMem.split('=')[1] : '2g';

function formatoBytes(bytes) {
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(2)} MB (${bytes.toLocaleString('es-CO')} bytes)`;
}

function formatoSegundos(ms) {
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(2)} s`;
  const min = Math.floor(s / 60);
  const rem = (s % 60).toFixed(1);
  return `${min} min ${rem} s`;
}

async function descargarArchivo(url, destino, etiqueta) {
  if (!refrescar && existsSync(destino)) {
    const { size } = statSync(destino);
    console.log(`[omitido] ${etiqueta} ya existe: ${destino} (${formatoBytes(size)})`);
    return;
  }

  console.log(`[descarga] Descargando ${etiqueta} desde ${url}...`);
  const inicio = Date.now();
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok || !res.body) {
    throw new Error(`Error al descargar ${url}: HTTP ${res.status} ${res.statusText}`);
  }

  const totalHeader = res.headers.get('content-length');
  const totalBytes = totalHeader ? Number(totalHeader) : 0;
  let descargados = 0;
  let ultimoReporte = Date.now();

  const readable = Readable.fromWeb(res.body);
  readable.on('data', (chunk) => {
    descargados += chunk.length;
    const ahora = Date.now();
    if (ahora - ultimoReporte > 3000) {
      const pct = totalBytes > 0 ? ` (${((descargados / totalBytes) * 100).toFixed(1)}%)` : '';
      console.log(`  ... ${(descargados / (1024 * 1024)).toFixed(1)} MB${pct}`);
      ultimoReporte = ahora;
    }
  });

  await pipeline(readable, createWriteStream(destino));
  const { size } = statSync(destino);
  console.log(
    `[descarga] ${etiqueta} completado en ${formatoSegundos(Date.now() - inicio)}: ${formatoBytes(size)}`,
  );
}

function ejecutarComando(cmd, cmdArgs, cwd) {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(cmd, cmdArgs, { cwd, stdio: 'inherit' });
    child.on('error', rejectPromise);
    child.on('exit', (code) => {
      if (code === 0) resolvePromise();
      else rejectPromise(new Error(`El comando ${cmd} salió con código ${code}`));
    });
  });
}

async function main() {
  const inicioTotal = Date.now();
  mkdirSync(DIR_DESCARGAS, { recursive: true });
  mkdirSync(DIR_SOURCES, { recursive: true });
  mkdirSync(DIR_TMP, { recursive: true });

  console.log('=== Generador de mapa propio App Bus (Área Metropolitana de Bucaramanga) ===');
  console.log(`Recuadro (bounds): ${BOUNDS_AMB} | Zoom: 0..${maxZoom}`);

  // 1. Verificar Java
  await ejecutarComando('java', ['-version'], RAIZ_MAPAS);

  // 2. Descargar Planetiler si no existe
  await descargarArchivo(URL_PLANETILER, RUTA_PLANETILER, 'Planetiler (jar)');

  // 3. Descargar extracto de Colombia de Geofabrik
  await descargarArchivo(
    URL_COLOMBIA_PBF,
    RUTA_PBF,
    'OpenStreetMap Colombia (colombia-latest.osm.pbf)',
  );

  // 4. Generar PMTiles con Planetiler
  console.log('[planetiler] Generando teselas vectoriales en PMTiles...');
  const inicioPlanetiler = Date.now();
  const planetilerArgs = [
    `-Xmx${memoriaJvm}`,
    '-jar',
    RUTA_PLANETILER,
    `--osm_path=${RUTA_PBF}`,
    `--bounds=${BOUNDS_AMB}`,
    '--minzoom=0',
    `--maxzoom=${maxZoom}`,
    '--download=true',
    `--download_dir=${DIR_SOURCES}`,
    `--tmpdir=${DIR_TMP}`,
    `--output=${RUTA_PMTILES}`,
    '--force=true',
  ];

  await ejecutarComando('java', planetilerArgs, RAIZ_MAPAS);
  const duracionPlanetiler = Date.now() - inicioPlanetiler;

  if (!existsSync(RUTA_PMTILES)) {
    throw new Error(`No se generó el archivo esperado: ${RUTA_PMTILES}`);
  }

  const { size } = statSync(RUTA_PMTILES);
  console.log('========================================================================');
  console.log('MAPA PROPIO GENERADO CORRECTAMENTE');
  console.log(`Archivo de salida : ${RUTA_PMTILES}`);
  console.log(`Tamaño final      : ${formatoBytes(size)}`);
  console.log(`Tiempo Planetiler : ${formatoSegundos(duracionPlanetiler)}`);
  console.log(`Tiempo total      : ${formatoSegundos(Date.now() - inicioTotal)}`);
  console.log('========================================================================');
}

main().catch((err) => {
  console.error('[ERROR]', err.message);
  process.exit(1);
});
