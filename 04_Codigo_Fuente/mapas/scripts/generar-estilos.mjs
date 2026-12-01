// Genera estilos/claro.json y estilos/oscuro.json desde una sola definición.
// Estilo de mapa de navegación: fondo gris claro, calles blancas con borde gris azulado, autopistas en azul
// pizarra, parques verdes y zonas comerciales en beige. Sin límites administrativos, para que destaquen las
// rutas, las paradas y los buses que dibuja la app encima.
// Uso: npm run estilos
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');

const paletas = {
  claro: {
    nombre: 'App Bus - Claro',
    fondo: '#f4f5f7',
    vegetacion: '#d7ecd9',
    parque: '#c5e8cc',
    comercial: '#f7ecd6',
    agua: '#a9d3f5',
    edificio: '#e6e8eb',
    pista: '#dde1e6',
    calle: '#ffffff',
    calleBorde: '#d4dbe4',
    principal: '#ffffff',
    principalBorde: '#b8c4d3',
    autopista: '#a3b4cb',
    autopistaBorde: '#8b9fba',
    texto: '#5f6b7a',
    textoFuerte: '#2f3742',
    textoParque: '#3d8b52',
    textoLugar: '#6b7280',
    halo: '#ffffff',
  },
  oscuro: {
    nombre: 'App Bus - Oscuro',
    fondo: '#1c1f24',
    vegetacion: '#1e2a22',
    parque: '#203527',
    comercial: '#2a2721',
    agua: '#1a2d42',
    edificio: '#24282e',
    pista: '#2a2e34',
    calle: '#30353d',
    calleBorde: '#1c1f24',
    principal: '#3b414b',
    principalBorde: '#1c1f24',
    autopista: '#4d5e78',
    autopistaBorde: '#1c1f24',
    texto: '#98a1ad',
    textoFuerte: '#d6dae0',
    textoParque: '#6fbf86',
    textoLugar: '#8a929d',
    halo: '#1c1f24',
  },
};

const nombre = ['coalesce', ['get', 'name:es'], ['get', 'name']];
const ancho = (pares) => ['interpolate', ['exponential', 1.5], ['zoom'], ...pares];
const porZoom = (pares) => ['interpolate', ['linear'], ['zoom'], ...pares];
const linea = { 'line-cap': 'round', 'line-join': 'round' };
const capa = (id, type, sourceLayer, extra) => ({ id, type, source: 'openmaptiles', 'source-layer': sourceLayer, ...extra });

function capas(p) {
  const etiqueta = (color, tamano, fuente = 'Noto Sans Regular') => ({
    layout: { 'text-field': nombre, 'text-font': [fuente], 'text-size': tamano, 'text-max-width': 8 },
    paint: { 'text-color': color, 'text-halo-color': p.halo, 'text-halo-width': 1.5 },
  });
  const nombreVia = (id, minzoom, clases, tamano) =>
    capa(id, 'symbol', 'transportation_name', {
      minzoom,
      filter: ['in', 'class', ...clases],
      layout: {
        'symbol-placement': 'line',
        'text-field': nombre,
        'text-font': ['Noto Sans Regular'],
        'text-size': tamano,
        'text-max-angle': 30,
      },
      paint: { 'text-color': p.texto, 'text-halo-color': p.halo, 'text-halo-width': 1.6 },
    });
  const calles = ['minor', 'service', 'tertiary'];
  const principales = ['secondary', 'primary'];
  const autopistas = ['trunk', 'motorway'];

  return [
    { id: 'background', type: 'background', paint: { 'background-color': p.fondo } },
    capa('landcover-wood', 'fill', 'landcover', {
      filter: ['in', 'class', 'wood', 'forest', 'grass'],
      paint: { 'fill-color': p.vegetacion, 'fill-opacity': 0.6 },
    }),
    capa('landuse-commercial', 'fill', 'landuse', {
      minzoom: 12,
      filter: ['in', 'class', 'commercial', 'retail'],
      paint: { 'fill-color': p.comercial },
    }),
    capa('park', 'fill', 'park', { paint: { 'fill-color': p.parque } }),
    capa('water', 'fill', 'water', { paint: { 'fill-color': p.agua } }),
    capa('waterway', 'line', 'waterway', {
      minzoom: 13,
      paint: { 'line-color': p.agua, 'line-width': ancho([13, 0.8, 17, 3]) },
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
      paint: { 'line-color': p.calleBorde, 'line-width': ancho([13, 1.5, 17, 11]) },
    }),
    capa('road-major-casing', 'line', 'transportation', {
      minzoom: 11,
      filter: ['in', 'class', ...principales],
      layout: linea,
      paint: { 'line-color': p.principalBorde, 'line-width': ancho([11, 1.8, 17, 17]) },
    }),
    capa('road-highway-casing', 'line', 'transportation', {
      minzoom: 11,
      filter: ['in', 'class', ...autopistas],
      layout: linea,
      paint: { 'line-color': p.autopistaBorde, 'line-width': ancho([11, 2.6, 17, 20]) },
    }),
    capa('road-minor', 'line', 'transportation', {
      minzoom: 12,
      filter: ['in', 'class', ...calles],
      layout: linea,
      paint: { 'line-color': p.calle, 'line-width': ancho([12, 0.5, 17, 9]) },
    }),
    capa('road-major', 'line', 'transportation', {
      filter: ['in', 'class', ...principales],
      layout: linea,
      paint: { 'line-color': p.principal, 'line-width': ancho([9, 0.8, 13, 2.4, 17, 14]) },
    }),
    capa('road-highway', 'line', 'transportation', {
      filter: ['in', 'class', ...autopistas],
      layout: linea,
      paint: { 'line-color': p.autopista, 'line-width': ancho([9, 1.2, 13, 3.2, 17, 16]) },
    }),
    // Nombres: avenidas desde el zoom 13 y calles desde el 15.
    nombreVia('road-label-major', 13, [...autopistas, ...principales], porZoom([13, 10, 17, 13])),
    nombreVia('road-label-minor', 15, ['tertiary', 'minor'], porZoom([15, 10, 17, 12])),
    capa('poi-park', 'symbol', 'poi', {
      minzoom: 15,
      filter: ['==', 'class', 'park'],
      ...etiqueta(p.textoParque, 11, 'Noto Sans Medium'),
    }),
    capa('poi-campus', 'symbol', 'poi', {
      // Solo universidades y hospitales: los colegios saturan el mapa.
      minzoom: 15,
      filter: ['in', 'class', 'college', 'hospital'],
      ...etiqueta(p.texto, 11, 'Noto Sans Medium'),
    }),
    capa('place-neighbourhood', 'symbol', 'place', {
      minzoom: 14,
      filter: ['in', 'class', 'suburb', 'quarter', 'neighbourhood'],
      ...etiqueta(p.textoLugar, porZoom([14, 10.5, 17, 12.5])),
    }),
    capa('place-city-town', 'symbol', 'place', {
      minzoom: 8,
      maxzoom: 14,
      filter: ['in', 'class', 'city', 'town'],
      ...etiqueta(p.textoFuerte, porZoom([9, 12, 13, 15]), 'Noto Sans Medium'),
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
      description: 'Estilo de navegación para seguir los buses universitarios del área metropolitana de Bucaramanga',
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
