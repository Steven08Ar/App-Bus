// Genera estilos/claro.json y estilos/oscuro.json desde una sola definición.
// Claro: fondo crema cálido, calles blancas, autopistas en gris medio, parques verdes y agua celeste.
// Oscuro: fondo azul pizarra, calles en azul grisáceo claro, parques verde azulado y agua azul profundo.
// Barrios y calles con letras en mayúsculas espaciadas. Sin límites administrativos, para que destaquen
// las rutas, las paradas y los buses que dibuja la app encima.
// Uso: npm run estilos
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');

const paletas = {
  claro: {
    nombre: 'App Bus - Claro',
    fondo: '#f3f1ea',
    vegetacion: '#e4ead6',
    parque: '#bfe3a6',
    comercial: '#f2ead6',
    agua: '#9fd0f2',
    edificio: '#e9e6dd',
    pista: '#e3e0d7',
    calle: '#ffffff',
    calleBorde: '#dedad0',
    principal: '#ffffff',
    principalBorde: '#cfcbc0',
    autopista: '#a9abb1',
    autopistaBorde: '#9a9ca3',
    texto: '#6e6e73',
    textoBarrio: '#5f5f64',
    textoFuerte: '#2c2c2e',
    textoParque: '#2f8a3e',
    textoLugar: '#8a5a3c',
    halo: '#f3f1ea',
  },
  oscuro: {
    nombre: 'App Bus - Oscuro',
    fondo: '#34405a',
    vegetacion: '#35455c',
    parque: '#0f6a57',
    comercial: '#3c4762',
    agua: '#1b2a5c',
    edificio: '#3b4863',
    pista: '#3f4b66',
    calle: '#5d6b88',
    calleBorde: '#34405a',
    principal: '#7d8ba6',
    principalBorde: '#34405a',
    autopista: '#9aa7bf',
    autopistaBorde: '#34405a',
    texto: '#c3cad8',
    textoBarrio: '#e6e9f0',
    textoFuerte: '#f2f4f8',
    textoParque: '#6fdc9c',
    textoLugar: '#d9b08c',
    halo: '#34405a',
  },
};

const nombre = ['coalesce', ['get', 'name:es'], ['get', 'name']];
const ancho = (pares) => ['interpolate', ['exponential', 1.5], ['zoom'], ...pares];
const porZoom = (pares) => ['interpolate', ['linear'], ['zoom'], ...pares];
const linea = { 'line-cap': 'round', 'line-join': 'round' };
const capa = (id, type, sourceLayer, extra) => ({ id, type, source: 'openmaptiles', 'source-layer': sourceLayer, ...extra });

function capas(p) {
  const etiqueta = (color, tamano, { fuente = 'Noto Sans Medium', mayusculas = false, espacio = 0 } = {}) => ({
    layout: {
      'text-field': nombre,
      'text-font': [fuente],
      'text-size': tamano,
      'text-max-width': 8,
      'text-transform': mayusculas ? 'uppercase' : 'none',
      'text-letter-spacing': espacio,
    },
    paint: { 'text-color': color, 'text-halo-color': p.halo, 'text-halo-width': 1.4 },
  });
  const nombreVia = (id, minzoom, clases, tamano) =>
    capa(id, 'symbol', 'transportation_name', {
      minzoom,
      filter: ['in', 'class', ...clases],
      layout: {
        'symbol-placement': 'line',
        'text-field': nombre,
        'text-font': ['Noto Sans Medium'],
        'text-size': tamano,
        'text-transform': 'uppercase',
        'text-letter-spacing': 0.06,
        'text-max-angle': 30,
      },
      paint: { 'text-color': p.texto, 'text-halo-color': p.halo, 'text-halo-width': 1.4 },
    });
  const calles = ['minor', 'service', 'tertiary'];
  const principales = ['secondary', 'primary'];
  const autopistas = ['trunk', 'motorway'];

  return [
    { id: 'background', type: 'background', paint: { 'background-color': p.fondo } },
    capa('landcover-wood', 'fill', 'landcover', {
      filter: ['in', 'class', 'wood', 'forest', 'grass'],
      paint: { 'fill-color': p.vegetacion, 'fill-opacity': 0.7 },
    }),
    capa('landuse-commercial', 'fill', 'landuse', {
      minzoom: 12,
      filter: ['in', 'class', 'commercial', 'retail'],
      paint: { 'fill-color': p.comercial },
    }),
    capa('park', 'fill', 'park', { paint: { 'fill-color': p.parque } }),
    capa('water', 'fill', 'water', { paint: { 'fill-color': p.agua } }),
    capa('waterway', 'line', 'waterway', {
      minzoom: 12,
      paint: { 'line-color': p.agua, 'line-width': ancho([12, 0.8, 17, 3.5]) },
    }),
    capa('aeroway-runway', 'line', 'aeroway', {
      filter: ['==', 'class', 'runway'],
      paint: { 'line-color': p.pista, 'line-width': ancho([11, 2, 15, 18]) },
    }),
    capa('building', 'fill', 'building', {
      minzoom: 15,
      paint: { 'fill-color': p.edificio, 'fill-opacity': porZoom([15, 0, 16, 1]) },
    }),
    // Bordes primero y rellenos después, para que los cruces se vean limpios.
    capa('road-minor-casing', 'line', 'transportation', {
      minzoom: 13,
      filter: ['in', 'class', ...calles],
      layout: linea,
      paint: { 'line-color': p.calleBorde, 'line-width': ancho([13, 1.6, 17, 11]) },
    }),
    capa('road-major-casing', 'line', 'transportation', {
      minzoom: 11,
      filter: ['in', 'class', ...principales],
      layout: linea,
      paint: { 'line-color': p.principalBorde, 'line-width': ancho([11, 2, 17, 17]) },
    }),
    capa('road-highway-casing', 'line', 'transportation', {
      minzoom: 11,
      filter: ['in', 'class', ...autopistas],
      layout: linea,
      paint: { 'line-color': p.autopistaBorde, 'line-width': ancho([11, 3, 17, 21]) },
    }),
    capa('road-minor', 'line', 'transportation', {
      minzoom: 11.5,
      filter: ['in', 'class', ...calles],
      layout: linea,
      paint: { 'line-color': p.calle, 'line-width': ancho([11.5, 0.5, 17, 9]) },
    }),
    capa('road-major', 'line', 'transportation', {
      filter: ['in', 'class', ...principales],
      layout: linea,
      paint: { 'line-color': p.principal, 'line-width': ancho([9, 0.9, 13, 2.6, 17, 14]) },
    }),
    capa('road-highway', 'line', 'transportation', {
      filter: ['in', 'class', ...autopistas],
      layout: linea,
      paint: { 'line-color': p.autopista, 'line-width': ancho([9, 1.4, 13, 3.6, 17, 17]) },
    }),
    // Nombres de vías en mayúsculas: avenidas desde el zoom 13 y calles desde el 14,5.
    nombreVia('road-label-major', 13, [...autopistas, ...principales], porZoom([13, 9.5, 17, 12.5])),
    nombreVia('road-label-minor', 14.5, ['tertiary', 'minor'], porZoom([14.5, 8.5, 17, 11])),
    capa('poi-park', 'symbol', 'poi', {
      minzoom: 15,
      filter: ['==', 'class', 'park'],
      ...etiqueta(p.textoParque, 11),
    }),
    capa('poi-campus', 'symbol', 'poi', {
      // Solo universidades y hospitales: los colegios saturan el mapa.
      minzoom: 15,
      filter: ['in', 'class', 'college', 'hospital'],
      ...etiqueta(p.textoLugar, 11),
    }),
    // Barrios en mayúsculas espaciadas, visibles desde una vista de ciudad.
    capa('place-neighbourhood', 'symbol', 'place', {
      minzoom: 13,
      filter: ['in', 'class', 'suburb', 'quarter', 'neighbourhood'],
      ...etiqueta(p.textoBarrio, porZoom([13, 10.5, 17, 14]), { mayusculas: true, espacio: 0.1 }),
    }),
    capa('place-city-town', 'symbol', 'place', {
      minzoom: 8,
      maxzoom: 13.5,
      filter: ['in', 'class', 'city', 'town'],
      ...etiqueta(p.textoFuerte, porZoom([9, 12, 13, 16]), { mayusculas: true, espacio: 0.12 }),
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
      description: 'Estilo de mapa para seguir los buses universitarios del área metropolitana de Bucaramanga',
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
