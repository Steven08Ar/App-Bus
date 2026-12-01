#!/usr/bin/env node
/**
 * Descarga local de fuentes (glyphs PBF) y sprites (iconos) desde protomaps/basemaps-assets
 * para servirlos sin depender de terceros en tiempo de ejecución.
 *
 * Licencias verificadas en el repositorio origen:
 *   - Fuentes (Noto Sans Regular/Medium/Italic): SIL Open Font License 1.1 (fonts/OFL.txt)
 *   - Sprites (light/dark): MIT (derivados de tangrams/icons)
 */

import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const RAIZ_MAPAS = resolve(__dirname, '..');
const DIR_ASSETS = join(RAIZ_MAPAS, 'assets');

const BASE_RAW = 'https://raw.githubusercontent.com/protomaps/basemaps-assets/main';

const FUENTES = ['Noto Sans Regular', 'Noto Sans Medium', 'Noto Sans Italic'];
const RANGOS_PBF = [
  '0-255.pbf',
  '256-511.pbf',
  '512-767.pbf',
  '768-1023.pbf',
  '8192-8447.pbf',
];

const SPRITES = [
  'light.json',
  'light.png',
  'light@2x.json',
  'light@2x.png',
  'dark.json',
  'dark.png',
  'dark@2x.json',
  'dark@2x.png',
];

async function bajar(url, destino) {
  if (existsSync(destino)) return;
  mkdirSync(dirname(destino), { recursive: true });
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) {
    throw new Error(`Error HTTP ${res.status} descargando ${url}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  writeFileSync(destino, buf);
}

async function main() {
  console.log('[assets] Descargando licencia OFL.txt...');
  await bajar(`${BASE_RAW}/fonts/OFL.txt`, join(DIR_ASSETS, 'fonts', 'OFL.txt'));

  for (const fuente of FUENTES) {
    console.log(`[assets] Descargando glyphs para "${fuente}"...`);
    for (const rango of RANGOS_PBF) {
      const url = `${BASE_RAW}/fonts/${encodeURIComponent(fuente)}/${rango}`;
      await bajar(url, join(DIR_ASSETS, 'fonts', fuente, rango));
    }
  }

  console.log('[assets] Descargando sprites (light / dark)...');
  for (const archivo of SPRITES) {
    const url = `${BASE_RAW}/sprites/v4/${archivo}`;
    await bajar(url, join(DIR_ASSETS, 'sprites', archivo));
  }

  console.log('[assets] Todos los assets descargados correctamente en:', DIR_ASSETS);
}

main().catch((err) => {
  console.error('[ERROR]', err.message);
  process.exit(1);
});
