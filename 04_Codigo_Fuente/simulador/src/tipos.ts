export interface Coordenada {
  lat: number;
  lng: number;
}

export type PosicionGeoJson = [number, number];

export interface Parada {
  id: string;
  rutaId: string;
  orden: number;
  nombre: string;
  coordenada: Coordenada;
  tiempoEsperaSegundos: number;
}

export interface Ruta {
  id: string;
  codigo: string;
  nombre: string;
  descripcion: string;
  coordenadas: Coordenada[];
  paradas: Parada[];
}

export interface BusConfig {
  id: string;
  placa: string;
  etiqueta: string;
  rutaId: string;
  velocidadKmh: number;
  capacidad: number;
  ficticio: boolean;
}

export interface EventoPosicion {
  busId: string;
  placa: string;
  rutaId: string;
  rutaCodigo: string;
  posicion: Coordenada;
  velocidadKmh: number;
  rumboGrados: number;
  enParada: boolean;
  paradaActualId: string | null;
  paradaActualNombre: string | null;
  progresoRuta: number;
  timestamp: string;
}

export interface Reloj {
  ahoraMs(): number;
  esperar(ms: number): Promise<void>;
}

export type ModoSalida = 'consola' | 'http' | 'ws';

export interface ConfigSimulador {
  modo: ModoSalida;
  intervaloMs: number;
  velocidadGlobalKmh: number | null;
  cantidadBuses: number;
  pasosMaximos: number | null;
  rutaDatos: string;
  urlBase: string;
  wsUrl: string;
  token: string;
  refreshToken: string;
  email: string;
  password: string;
  tripId: string;
  tamanoLote: number;
  precisionMetros: number;
}
