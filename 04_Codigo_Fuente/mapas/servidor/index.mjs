#!/usr/bin/env node
/**
 * Servidor HTTP local de desarrollo para el mapa propio de App Bus (puerto 8080).
 *
 * Funcionalidades:
 * - Entrega de estilos MapLibre (/estilos/claro.json, /estilos/oscuro.json)
 *   reescribiendo dinámicamente la base URL según el Host recibido (localhost:8080, 10.0.2.2:8080, etc.).
 * - Entrega de archivo PMTiles (/amb.pmtiles) con soporte de peticiones por rango (HTTP 206 Range).
 * - Salida alternativa de teselas vectoriales {z}/{x}/{y}.mvt (/tiles/{z}/{x}/{y}.mvt) extraídas del PMTiles.
 * - Entrega de fuentes (/fonts/{fontstack}/{range}.pbf) y sprites (/sprites/*).
 * - Entrega de librería local (maplibre-gl y pmtiles) y datos GeoJSON simulados para la página de prueba (/).
 * - CORS habilitado para http://localhost:5173 y emulador Android (10.0.2.2).
 */

import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PMTiles } from 'pmtiles';

const __dirname = dirname(fileURLToPath(import.meta.url));
const RAIZ_MAPAS = resolve(__dirname, '..');
const DIR_ESTILOS = join(RAIZ_MAPAS, 'estilos');
const DIR_ASSETS = join(RAIZ_MAPAS, 'assets');
const DIR_PUBLIC = join(RAIZ_MAPAS, 'public');
const DIR_NODE_MODULES = join(RAIZ_MAPAS, 'node_modules');
const DIR_SIMULADOR_DATOS = resolve(RAIZ_MAPAS, '..', 'simulador', 'datos');
const RUTA_PMTILES = join(RAIZ_MAPAS, 'descargas', 'amb.pmtiles');

const PORT = Number(process.env.PORT ?? 8080);

const ORIGENES_PERMITIDOS = new Set([
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:8080',
  'http://127.0.0.1:8080',
  'http://10.0.2.2:8080',
]);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.geojson': 'application/geo+json; charset=utf-8',
  '.png': 'image/png',
  '.pbf': 'application/x-protobuf',
  '.mvt': 'application/vnd.mapbox-vector-tile',
  '.pmtiles': 'application/vnd.pmtiles',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

class LocalNodeSource {
  constructor(ruta) {
    this.ruta = ruta;
  }

  getKey() {
    return this.ruta;
  }

  async getBytes(offset, length) {
    const fh = await open(this.ruta, 'r');
    try {
      const buf = Buffer.allocUnsafe(length);
      const { bytesRead } = await fh.read(buf, 0, length, offset);
      return {
        data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + bytesRead),
      };
    } finally {
      await fh.close();
    }
  }
}

let pmtilesReader = null;
let pmtilesHeader = null;

async function getPmtilesReader() {
  if (!existsSync(RUTA_PMTILES)) return null;
  if (!pmtilesReader) {
    pmtilesReader = new PMTiles(new LocalNodeSource(RUTA_PMTILES));
    pmtilesHeader = await pmtilesReader.getHeader();
  }
  return { reader: pmtilesReader, header: pmtilesHeader };
}

function aplicarCors(req, res) {
  const origin = req.headers.origin;
  if (origin && ORIGENES_PERMITIDOS.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  } else {
    // Permite herramientas locales y emulador Android (10.0.2.2 / nativo)
    res.setHeader('Access-Control-Allow-Origin', '*');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type, Accept');
  res.setHeader(
    'Access-Control-Expose-Headers',
    'Content-Range, Content-Length, Accept-Ranges, ETag',
  );
}

function resolverSeguro(baseDir, subruta) {
  const limpio = normalize(subruta).replace(/^(\.\.(\/|\\|$))+/, '');
  const completo = resolve(baseDir, limpio);
  if (!completo.startsWith(baseDir)) {
    return null;
  }
  return completo;
}

function servirArchivoEstatico(res, rutaArchivo, method) {
  if (!existsSync(rutaArchivo)) {
    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'Archivo no encontrado' }));
    return;
  }
  const stat = statSync(rutaArchivo);
  if (!stat.isFile()) {
    res.writeHead(404);
    res.end();
    return;
  }
  const ext = extname(rutaArchivo).toLowerCase();
  const mime = MIME_TYPES[ext] ?? 'application/octet-stream';
  res.writeHead(200, {
    'Content-Type': mime,
    'Content-Length': stat.size,
    'Cache-Control': 'public, max-age=300',
  });
  if (method === 'HEAD') {
    res.end();
    return;
  }
  createReadStream(rutaArchivo).pipe(res);
}

function servirPmtilesConRange(req, res) {
  if (!existsSync(RUTA_PMTILES)) {
    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(
      JSON.stringify({
        error: 'Archivo amb.pmtiles no encontrado. Ejecuta primero "npm run generar".',
      }),
    );
    return;
  }

  const { size, mtimeMs } = statSync(RUTA_PMTILES);
  const etag = `"${size}-${Math.floor(mtimeMs)}"`;
  const rangeHeader = req.headers.range;

  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Type', MIME_TYPES['.pmtiles']);
  res.setHeader('ETag', etag);
  res.setHeader('Cache-Control', 'public, max-age=3600');

  if (!rangeHeader) {
    res.writeHead(200, { 'Content-Length': size });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    createReadStream(RUTA_PMTILES).pipe(res);
    return;
  }

  const match = /^bytes=(\d+)-(\d*)$/.exec(rangeHeader.trim());
  if (!match) {
    res.writeHead(416, { 'Content-Range': `bytes */${size}` });
    res.end();
    return;
  }

  const start = Number(match[1]);
  const end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;

  if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= size) {
    res.writeHead(416, { 'Content-Range': `bytes */${size}` });
    res.end();
    return;
  }

  const chunkSize = end - start + 1;
  res.writeHead(206, {
    'Content-Range': `bytes ${start}-${end}/${size}`,
    'Content-Length': chunkSize,
  });

  if (req.method === 'HEAD') {
    res.end();
    return;
  }

  createReadStream(RUTA_PMTILES, { start, end }).pipe(res);
}

function servirEstilo(req, res, nombreArchivo, modoZxy) {
  const rutaEstilo = resolverSeguro(DIR_ESTILOS, nombreArchivo);
  if (!rutaEstilo || !existsSync(rutaEstilo)) {
    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'Estilo no encontrado' }));
    return;
  }

  const host = req.headers.host ?? `localhost:${PORT}`;
  const baseUrl = `http://${host}`;

  const raw = readFileSync(rutaEstilo, 'utf8');
  const estilo = JSON.parse(raw);

  // Reescribe dinámicamente la base URL para que funcione en web (localhost) y Android (10.0.2.2)
  if (estilo.sprite && typeof estilo.sprite === 'string') {
    estilo.sprite = estilo.sprite.replace('http://localhost:8080', baseUrl);
  }
  if (estilo.glyphs && typeof estilo.glyphs === 'string') {
    estilo.glyphs = estilo.glyphs.replace('http://localhost:8080', baseUrl);
  }
  if (estilo.sources?.openmaptiles) {
    if (modoZxy) {
      delete estilo.sources.openmaptiles.url;
      estilo.sources.openmaptiles.tiles = [`${baseUrl}/tiles/{z}/{x}/{y}.mvt`];
      estilo.sources.openmaptiles.minzoom = 0;
      estilo.sources.openmaptiles.maxzoom = 14;
    } else if (estilo.sources.openmaptiles.url) {
      estilo.sources.openmaptiles.url = estilo.sources.openmaptiles.url.replace(
        'http://localhost:8080',
        baseUrl,
      );
    }
  }

  const body = JSON.stringify(estilo, null, 2);
  res.writeHead(200, {
    'Content-Type': MIME_TYPES['.json'],
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-cache',
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  res.end(body);
}

async function servirTeselaZxy(res, z, x, y, method) {
  const info = await getPmtilesReader();
  if (!info) {
    res.writeHead(404);
    res.end();
    return;
  }

  const tile = await info.reader.getZxy(z, x, y);
  if (!tile || !tile.data) {
    res.writeHead(204);
    res.end();
    return;
  }

  const buffer = Buffer.from(tile.data);
  // PMTiles.getZxy() ya entrega el buffer MVT descomprimido
  const headers = {
    'Content-Type': MIME_TYPES['.mvt'],
    'Content-Length': buffer.length,
    'Cache-Control': 'public, max-age=3600',
  };

  res.writeHead(200, headers);
  if (method === 'HEAD') {
    res.end();
    return;
  }
  res.end(buffer);
}

const server = createServer(async (req, res) => {
  try {
    aplicarCors(req, res);

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'Método no permitido' }));
      return;
    }

    const urlObj = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
    const pathname = decodeURIComponent(urlObj.pathname);

    if (pathname === '/' || pathname === '/index.html') {
      servirArchivoEstatico(res, join(DIR_PUBLIC, 'index.html'), req.method);
      return;
    }

    if (pathname === '/amb.pmtiles') {
      servirPmtilesConRange(req, res);
      return;
    }

    if (pathname === '/estilos/claro.json' || pathname === '/estilos/oscuro.json') {
      const nombre = pathname.split('/').pop();
      const modoZxy = urlObj.searchParams.get('modo') === 'zxy';
      servirEstilo(req, res, nombre, modoZxy);
      return;
    }

    const zxyMatch = /^\/tiles\/(\d+)\/(\d+)\/(\d+)\.(mvt|pbf)$/.exec(pathname);
    if (zxyMatch) {
      const z = Number(zxyMatch[1]);
      const x = Number(zxyMatch[2]);
      const y = Number(zxyMatch[3]);
      await servirTeselaZxy(res, z, x, y, req.method);
      return;
    }

    if (pathname.startsWith('/fonts/')) {
      const rel = pathname.slice('/fonts/'.length);
      const ruta = resolverSeguro(join(DIR_ASSETS, 'fonts'), rel);
      if (!ruta) {
        res.writeHead(403);
        res.end();
        return;
      }
      servirArchivoEstatico(res, ruta, req.method);
      return;
    }

    if (pathname.startsWith('/sprites/')) {
      const rel = pathname.slice('/sprites/'.length);
      const ruta = resolverSeguro(join(DIR_ASSETS, 'sprites'), rel);
      if (!ruta) {
        res.writeHead(403);
        res.end();
        return;
      }
      servirArchivoEstatico(res, ruta, req.method);
      return;
    }

    if (pathname.startsWith('/vendor/maplibre-gl/')) {
      const rel = pathname.slice('/vendor/maplibre-gl/'.length);
      const ruta = resolverSeguro(join(DIR_NODE_MODULES, 'maplibre-gl', 'dist'), rel);
      if (!ruta) {
        res.writeHead(403);
        res.end();
        return;
      }
      servirArchivoEstatico(res, ruta, req.method);
      return;
    }

    if (pathname.startsWith('/vendor/pmtiles/')) {
      const rel = pathname.slice('/vendor/pmtiles/'.length);
      const ruta = resolverSeguro(join(DIR_NODE_MODULES, 'pmtiles', 'dist', 'esm'), rel);
      if (!ruta) {
        res.writeHead(403);
        res.end();
        return;
      }
      servirArchivoEstatico(res, ruta, req.method);
      return;
    }

    if (pathname.startsWith('/datos/')) {
      const rel = pathname.slice('/datos/'.length);
      const ruta = resolverSeguro(DIR_SIMULADOR_DATOS, rel);
      if (!ruta) {
        res.writeHead(403);
        res.end();
        return;
      }
      servirArchivoEstatico(res, ruta, req.method);
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'Recurso no encontrado' }));
  } catch (err) {
    console.error('[servidor] Error atendiendo petición:', err);
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'Error interno en servidor de mapas' }));
    }
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[servidor] Mapa propio App Bus escuchando en http://localhost:${PORT}`);
  console.log(`[servidor] Estilo claro  : http://localhost:${PORT}/estilos/claro.json`);
  console.log(`[servidor] Estilo oscuro : http://localhost:${PORT}/estilos/oscuro.json`);
  console.log(`[servidor] PMTiles       : http://localhost:${PORT}/amb.pmtiles`);
  console.log(`[servidor] Teselas ZXY   : http://localhost:${PORT}/tiles/{z}/{x}/{y}.mvt`);
  console.log(`[servidor] Emulador Android host: http://10.0.2.2:${PORT}`);
});
