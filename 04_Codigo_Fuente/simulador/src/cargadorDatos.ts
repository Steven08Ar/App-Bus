import * as fs from 'node:fs';
import * as path from 'node:path';
import { BusConfig, Coordenada, Parada, PosicionGeoJson, Ruta } from './tipos';

interface GeoJsonFeature {
  type: string;
  properties?: Record<string, unknown>;
  geometry?: {
    type: string;
    coordinates: unknown;
  };
}

interface GeoJsonFeatureCollection {
  type: string;
  features: GeoJsonFeature[];
}

interface ArchivoBuses {
  buses: BusConfig[];
}

export interface DatosSimulador {
  rutas: Map<string, Ruta>;
  buses: BusConfig[];
}

function convertirGeoJsonACoordenada(pos: unknown, contexto: string): Coordenada {
  if (!Array.isArray(pos) || pos.length < 2 || typeof pos[0] !== 'number' || typeof pos[1] !== 'number') {
    throw new Error(`Coordenada GeoJSON inválida en ${contexto}.`);
  }
  const [lng, lat] = pos as PosicionGeoJson;
  return { lat, lng };
}

function leerTextoPropiedad(props: Record<string, unknown>, clave: string, contexto: string): string {
  const valor = props[clave];
  if (typeof valor !== 'string' || valor.trim() === '') {
    throw new Error(`Falta la propiedad de texto "${clave}" en ${contexto}.`);
  }
  return valor;
}

function leerNumeroPropiedad(props: Record<string, unknown>, clave: string, contexto: string): number {
  const valor = props[clave];
  if (typeof valor !== 'number' || Number.isNaN(valor)) {
    throw new Error(`Falta la propiedad numérica "${clave}" en ${contexto}.`);
  }
  return valor;
}

export function cargarRutaGeoJson(rutaArchivo: string): Ruta {
  const contenido = fs.readFileSync(rutaArchivo, 'utf8');
  const coleccion = JSON.parse(contenido) as GeoJsonFeatureCollection;

  if (coleccion.type !== 'FeatureCollection' || !Array.isArray(coleccion.features)) {
    throw new Error(`El archivo ${rutaArchivo} no es una FeatureCollection GeoJSON válida.`);
  }

  let featureRuta: GeoJsonFeature | null = null;
  const paradas: Parada[] = [];

  for (const feature of coleccion.features) {
    if (feature.geometry?.type === 'LineString') {
      featureRuta = feature;
    } else if (feature.geometry?.type === 'Point') {
      const props = feature.properties ?? {};
      const nombre = leerTextoPropiedad(props, 'nombre', rutaArchivo);
      paradas.push({
        id: leerTextoPropiedad(props, 'id', `${rutaArchivo} (${nombre})`),
        rutaId: leerTextoPropiedad(props, 'rutaId', `${rutaArchivo} (${nombre})`),
        orden: leerNumeroPropiedad(props, 'orden', `${rutaArchivo} (${nombre})`),
        nombre,
        coordenada: convertirGeoJsonACoordenada(feature.geometry.coordinates, `${rutaArchivo} (${nombre})`),
        tiempoEsperaSegundos: leerNumeroPropiedad(props, 'tiempoEsperaSegundos', `${rutaArchivo} (${nombre})`),
      });
    }
  }

  if (!featureRuta || !featureRuta.geometry) {
    throw new Error(`El archivo ${rutaArchivo} no contiene una geometría LineString.`);
  }

  if (!Array.isArray(featureRuta.geometry.coordinates)) {
    throw new Error(`Las coordenadas de la LineString en ${rutaArchivo} son inválidas.`);
  }

  const propsRuta = featureRuta.properties ?? {};
  const id = leerTextoPropiedad(propsRuta, 'id', rutaArchivo);
  const codigo = leerTextoPropiedad(propsRuta, 'codigo', rutaArchivo);
  const nombre = leerTextoPropiedad(propsRuta, 'nombre', rutaArchivo);
  const descripcion = typeof propsRuta.descripcion === 'string' ? propsRuta.descripcion : '';

  const coordenadas = featureRuta.geometry.coordinates.map((pos, idx) =>
    convertirGeoJsonACoordenada(pos, `${rutaArchivo} vértice ${idx}`),
  );

  paradas.sort((a, b) => a.orden - b.orden);

  return {
    id,
    codigo,
    nombre,
    descripcion,
    coordenadas,
    paradas,
  };
}

function construirBusesSolicitados(busesBase: readonly BusConfig[], cantidadBuses: number): BusConfig[] {
  if (cantidadBuses <= 0) {
    throw new Error('La cantidad de buses debe ser mayor que cero.');
  }

  if (cantidadBuses <= busesBase.length) {
    return busesBase.slice(0, cantidadBuses).map((b) => ({ ...b }));
  }

  const resultado: BusConfig[] = busesBase.map((b) => ({ ...b }));
  for (let i = busesBase.length; i < cantidadBuses; i += 1) {
    const plantilla = busesBase[i % busesBase.length];
    const numero = String(i + 1).padStart(3, '0');
    const sufijoUuid = String(201 + i).padStart(12, '0');
    resultado.push({
      ...plantilla,
      id: `00000000-0000-4000-8000-${sufijoUuid}`,
      placa: `TST-${numero}`,
      etiqueta: `${plantilla.etiqueta} (${i + 1})`,
      ficticio: true,
    });
  }

  return resultado;
}

export function cargarDatosDesdeCarpeta(directorioDatos: string, cantidadBuses?: number): DatosSimulador {
  const rutaAbsoluta = path.resolve(directorioDatos);
  if (!fs.existsSync(rutaAbsoluta)) {
    throw new Error(`No existe el directorio de datos: ${rutaAbsoluta}`);
  }

  const archivos = fs.readdirSync(rutaAbsoluta).sort();
  const archivosGeoJson = archivos.filter((nombre) => nombre.endsWith('.geojson'));
  if (archivosGeoJson.length === 0) {
    throw new Error(`No se encontraron archivos .geojson en ${rutaAbsoluta}.`);
  }

  const rutas = new Map<string, Ruta>();
  for (const archivo of archivosGeoJson) {
    const ruta = cargarRutaGeoJson(path.join(rutaAbsoluta, archivo));
    rutas.set(ruta.id, ruta);
  }

  const rutaArchivoBuses = path.join(rutaAbsoluta, 'buses.json');
  if (!fs.existsSync(rutaArchivoBuses)) {
    throw new Error(`No se encontró el archivo buses.json en ${rutaAbsoluta}.`);
  }

  const datosBuses = JSON.parse(fs.readFileSync(rutaArchivoBuses, 'utf8')) as ArchivoBuses;
  if (!Array.isArray(datosBuses.buses) || datosBuses.buses.length === 0) {
    throw new Error(`El archivo ${rutaArchivoBuses} debe incluir al menos un bus ficticio.`);
  }

  for (const bus of datosBuses.buses) {
    if (!rutas.has(bus.rutaId)) {
      throw new Error(`El bus ${bus.placa} referencia una ruta inexistente: ${bus.rutaId}`);
    }
  }

  const totalSolicitado = cantidadBuses ?? datosBuses.buses.length;
  const buses = construirBusesSolicitados(datosBuses.buses, totalSolicitado);

  return { rutas, buses };
}
