// Genera estilos/claro.json y estilos/oscuro.json desde una sola definición.
// Estilo minimalista: fondo neutro, calles sin bordes, pocos nombres y sin límites ni puntos de interés,
// para que destaquen las rutas, las paradas y los buses que dibuja la app encima.
// Uso: npm run estilos
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');

const paletas = {
  claro: {
    nombre: 'App Bus - Claro',
    fondo: '#f2f3f5',
    parque: '#e1ebdf',
    agua: '#cddff0',
    edificio: '#e7e9ec',
    pista: '#e4e6e9',
    calle: '#ffffff',
    calleBorde: '#dcdfe4',
    principal: '#ffffff',
    principalBorde: '#d3d7dd',
    texto: '#6b7280',
    textoFuerte: '#374151',
    halo: '#f2f3f5',
  },
  oscuro: {
    nombre: 'App Bus - Oscuro',
    fondo: '#17191c',
    parque: '#1c2520',
    agua: '#1d2a36',
    edificio: '#1f2226',
    pista: '#24272b',
    calle: '#2a2e33',
    calleBorde: '#17191c',
    principal: '#3a3f46',
    principalBorde: '#17191c',
    texto: '#8a919b',
    textoFuerte: '#c9ced6',
    halo: '#17191c',
  },
};

const nombre = ['coalesce', ['get', 'name:es'], ['get', 'name']];
const ancho = (pares) => ['interpolate', ['exponential', 1.5], ['zoom'], ...pares];
const linea = { 'line-cap': 'round', 'line-join': 'round' };
const capa = (id, type, sourceLayer, extra) => ({ id, type, source: 'openmaptiles', 'source-layer': sourceLayer, ...extra });

function capas(p) {
  return [
    { id: 'background', type: 'background', paint: { 'background-color': p.fondo } },
    capa('park', 'fill', 'park', { paint: { 'fill-color': p.parque, 'fill-opacity': 0.7 } }),
    capa('water', 'fill', 'water', { paint: { 'fill-color': p.agua } }),
    capa('waterway', 'line', 'waterway', {
      minzoom: 13,
      paint: { 'line-color': p.agua, 'line-width': ancho([13, 0.6, 17, 2.5]) },
    }),
    capa('aeroway-runway', 'line', 'aeroway', {
      filter: ['==', 'class', 'runway'],
      paint: { 'line-color': p.pista, 'line-width': ancho([11, 2, 15, 18]) },
    }),
    capa('building', 'fill', 'building', {
      minzoom: 15,
      paint: { 'fill-color': p.edificio, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 15, 0, 16, 1] },
    }),
    // Calles: sin bordes salvo un borde sutil en las principales al acercarse.
    capa('road-minor', 'line', 'transportation', {
      minzoom: 12.5,
      filter: ['in', 'class', 'minor', 'service', 'tertiary'],
      layout: linea,
      paint: { 'line-color': p.calle, 'line-width': ancho([12.5, 0.5, 17, 9]) },
    }),
    capa('road-major-casing', 'line', 'transportation', {
      minzoom: 13,
      filter: ['in', 'class', 'secondary', 'primary', 'trunk', 'motorway'],
      layout: linea,
      paint: { 'line-color': p.principalBorde, 'line-width': ancho([13, 3, 17, 16]) },
    }),
    capa('road-major', 'line', 'transportation', {
      filter: ['in', 'class', 'secondary', 'primary', 'trunk', 'motorway'],
      layout: linea,
      paint: { 'line-color': p.principal, 'line-width': ancho([9, 0.8, 13, 2.2, 17, 13]) },
    }),
    // Nombres: solo vías principales, barrios al acercarse y la ciudad.
    capa('road-label', 'symbol', 'transportation_name', {
      minzoom: 14,
      filter: ['in', 'class', 'motorway', 'trunk', 'primary', 'secondary'],
      layout: {
        'symbol-placement': 'line',
        'text-field': nombre,
        'text-font': ['Noto Sans Regular'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 14, 10, 17, 12.5],
        'text-max-angle': 30,
      },
      paint: { 'text-color': p.texto, 'text-halo-color': p.halo, 'text-halo-width': 1.5 },
    }),
    capa('place-neighbourhood', 'symbol', 'place', {
      minzoom: 14,
      filter: ['in', 'class', 'suburb', 'quarter', 'neighbourhood'],
      layout: {
        'text-field': nombre,
        'text-font': ['Noto Sans Regular'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 14, 10.5, 17, 12.5],
        'text-max-width': 8,
      },
      paint: { 'text-color': p.texto, 'text-halo-color': p.halo, 'text-halo-width': 1.5 },
    }),
    capa('place-city-town', 'symbol', 'place', {
      minzoom: 8,
      maxzoom: 14,
      filter: ['in', 'class', 'city', 'town'],
      layout: {
        'text-field': nombre,
        'text-font': ['Noto Sans Medium'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 9, 12, 13, 15],
        'text-max-width': 8,
      },
      paint: { 'text-color': p.textoFuerte, 'text-halo-color': p.halo, 'text-halo-width': 2 },
    }),
  ];
}

for (const [archivo, paleta] of Object.entries(paletas)) {
  const ruta = join(raiz, 'estilos', `${archivo}.json`);
  const actual = JSON.parse(await readFile(ruta, 'utf8'));
  // Se conservan fuentes, tipografías, sprites y la atribución de OpenStreetMap (ODbL) del estilo actual.
  const estilo = {
    version: 8,
    name: paleta.nombre,
    metadata: {
      description: 'Estilo minimalista para seguir los buses universitarios del área metropolitana de Bucaramanga',
    },
    center: actual.center,
    zoom: actual.zoom,
    sources: actual.sources,
    glyphs: actual.glyphs,
    sprite: actual.sprite,
    layers: capas(paleta),
  };
  await writeFile(ruta, JSON.stringify(estilo, null, 2) + '\n', 'utf8');
  console.log(`Estilo ${archivo}: ${estilo.layers.length} capas`);
}
