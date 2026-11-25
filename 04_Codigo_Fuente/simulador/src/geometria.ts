import { Coordenada, Parada } from './tipos';

const RADIO_TIERRA_METROS = 6_371_000;

export interface SegmentoRuta {
  indice: number;
  inicio: Coordenada;
  fin: Coordenada;
  distanciaInicioMetros: number;
  longitudMetros: number;
  rumboGrados: number;
}

export interface ResultadoInterpolacion {
  coordenada: Coordenada;
  rumboGrados: number;
  distanciaRecorridaMetros: number;
  progresoRuta: number;
}

export interface ParadaEnRuta {
  parada: Parada;
  distanciaDesdeInicioMetros: number;
}

export function aRadianes(grados: number): number {
  return (grados * Math.PI) / 180;
}

export function aGrados(radianes: number): number {
  return (radianes * 180) / Math.PI;
}

/**
 * Calcula la distancia geodésica en metros entre dos coordenadas usando la fórmula de Haversine.
 */
export function distanciaMetros(a: Coordenada, b: Coordenada): number {
  const dLat = aRadianes(b.lat - a.lat);
  const dLng = aRadianes(b.lng - a.lng);
  const lat1 = aRadianes(a.lat);
  const lat2 = aRadianes(b.lat);

  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng;
  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));

  return RADIO_TIERRA_METROS * c;
}

/**
 * Calcula el rumbo inicial en grados sexagesimales [0, 360) desde un punto origen hasta destino.
 */
export function calcularRumboGrados(desde: Coordenada, hasta: Coordenada): number {
  if (desde.lat === hasta.lat && desde.lng === hasta.lng) {
    return 0;
  }

  const lat1 = aRadianes(desde.lat);
  const lat2 = aRadianes(hasta.lat);
  const dLng = aRadianes(hasta.lng - desde.lng);

  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  const rumbo = (aGrados(Math.atan2(y, x)) + 360) % 360;

  return Number(rumbo.toFixed(2));
}

/**
 * Convierte una lista de vértices de una LineString en segmentos con distancias acumuladas.
 */
export function construirSegmentos(coordenadas: readonly Coordenada[]): SegmentoRuta[] {
  if (coordenadas.length < 2) {
    throw new Error('Una ruta requiere al menos 2 coordenadas para construir segmentos.');
  }

  const segmentos: SegmentoRuta[] = [];
  let distanciaAcumulada = 0;

  for (let i = 0; i < coordenadas.length - 1; i += 1) {
    const inicio = coordenadas[i];
    const fin = coordenadas[i + 1];
    const longitudMetros = distanciaMetros(inicio, fin);
    const rumboGrados = calcularRumboGrados(inicio, fin);

    segmentos.push({
      indice: i,
      inicio,
      fin,
      distanciaInicioMetros: distanciaAcumulada,
      longitudMetros,
      rumboGrados,
    });

    distanciaAcumulada += longitudMetros;
  }

  return segmentos;
}

export function longitudTotalMetros(segmentos: readonly SegmentoRuta[]): number {
  if (segmentos.length === 0) {
    return 0;
  }
  const ultimo = segmentos[segmentos.length - 1];
  return ultimo.distanciaInicioMetros + ultimo.longitudMetros;
}

/**
 * Interpola una posición y rumbo sobre los segmentos de la ruta dada una distancia desde el inicio.
 */
export function interpolarEnRuta(
  segmentos: readonly SegmentoRuta[],
  distanciaSolicitadaMetros: number,
): ResultadoInterpolacion {
  if (segmentos.length === 0) {
    throw new Error('No hay segmentos disponibles para interpolar.');
  }

  const total = longitudTotalMetros(segmentos);
  if (total <= 0 || distanciaSolicitadaMetros <= 0) {
    const primero = segmentos[0];
    return {
      coordenada: { ...primero.inicio },
      rumboGrados: primero.rumboGrados,
      distanciaRecorridaMetros: 0,
      progresoRuta: 0,
    };
  }

  if (distanciaSolicitadaMetros >= total) {
    const ultimo = segmentos[segmentos.length - 1];
    return {
      coordenada: { ...ultimo.fin },
      rumboGrados: ultimo.rumboGrados,
      distanciaRecorridaMetros: total,
      progresoRuta: 1,
    };
  }

  for (const segmento of segmentos) {
    const distanciaFin = segmento.distanciaInicioMetros + segmento.longitudMetros;
    if (distanciaSolicitadaMetros <= distanciaFin && segmento.longitudMetros > 0) {
      const fraccion = (distanciaSolicitadaMetros - segmento.distanciaInicioMetros) / segmento.longitudMetros;
      return {
        coordenada: {
          lat: segmento.inicio.lat + (segmento.fin.lat - segmento.inicio.lat) * fraccion,
          lng: segmento.inicio.lng + (segmento.fin.lng - segmento.inicio.lng) * fraccion,
        },
        rumboGrados: segmento.rumboGrados,
        distanciaRecorridaMetros: distanciaSolicitadaMetros,
        progresoRuta: distanciaSolicitadaMetros / total,
      };
    }
  }

  const ultimo = segmentos[segmentos.length - 1];
  return {
    coordenada: { ...ultimo.fin },
    rumboGrados: ultimo.rumboGrados,
    distanciaRecorridaMetros: total,
    progresoRuta: 1,
  };
}

/**
 * Proyecta una parada sobre el punto más cercano de la polilínea y retorna la distancia acumulada desde el inicio.
 */
export function proyectarParadaEnRuta(coordenada: Coordenada, segmentos: readonly SegmentoRuta[]): number {
  if (segmentos.length === 0) {
    throw new Error('No hay segmentos disponibles para proyectar la parada.');
  }

  let mejorErrorMetros = Number.POSITIVE_INFINITY;
  let mejorDistancia = 0;

  for (const segmento of segmentos) {
    const latRef = (segmento.inicio.lat + segmento.fin.lat) / 2;
    const cosLat = Math.cos(aRadianes(latRef));

    const ax = (segmento.fin.lng - segmento.inicio.lng) * cosLat;
    const ay = segmento.fin.lat - segmento.inicio.lat;
    const px = (coordenada.lng - segmento.inicio.lng) * cosLat;
    const py = coordenada.lat - segmento.inicio.lat;

    const lenSq = ax * ax + ay * ay;
    const t = lenSq === 0 ? 0 : Math.max(0, Math.min(1, (px * ax + py * ay) / lenSq));

    const puntoProyectado: Coordenada = {
      lat: segmento.inicio.lat + t * (segmento.fin.lat - segmento.inicio.lat),
      lng: segmento.inicio.lng + t * (segmento.fin.lng - segmento.inicio.lng),
    };

    const errorMetros = distanciaMetros(coordenada, puntoProyectado);
    if (errorMetros < mejorErrorMetros) {
      mejorErrorMetros = errorMetros;
      mejorDistancia = segmento.distanciaInicioMetros + t * segmento.longitudMetros;
    }
  }

  return mejorDistancia;
}

/**
 * Proyecta y ordena las paradas de una ruta según su avance sobre la polilínea.
 */
export function ordenarParadasEnRuta(
  paradas: readonly Parada[],
  segmentos: readonly SegmentoRuta[],
): ParadaEnRuta[] {
  return paradas
    .map((parada) => ({
      parada,
      distanciaDesdeInicioMetros: proyectarParadaEnRuta(parada.coordenada, segmentos),
    }))
    .sort((a, b) => a.distanciaDesdeInicioMetros - b.distanciaDesdeInicioMetros || a.parada.orden - b.parada.orden);
}
