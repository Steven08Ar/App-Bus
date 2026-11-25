import { AdaptadorTransporte } from './adaptadores/tipos';
import {
  ParadaEnRuta,
  SegmentoRuta,
  construirSegmentos,
  interpolarEnRuta,
  longitudTotalMetros,
  ordenarParadasEnRuta,
} from './geometria';
import { BusConfig, EventoPosicion, Parada, Reloj, Ruta } from './tipos';

export class RelojSistema implements Reloj {
  ahoraMs(): number {
    return Date.now();
  }

  esperar(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}

export interface EstadoBus {
  bus: BusConfig;
  ruta: Ruta;
  segmentos: SegmentoRuta[];
  longitudTotalMetros: number;
  paradasOrdenadas: ParadaEnRuta[];
  velocidadKmh: number;
  distanciaRecorridaMetros: number;
  enParada: boolean;
  paradaActual: Parada | null;
  tiempoRestanteParadaMs: number;
  siguienteIndiceParada: number;
  vueltasCompletadas: number;
}

export interface OpcionesSimulador {
  buses: readonly BusConfig[];
  rutas: ReadonlyMap<string, Ruta>;
  adaptador: AdaptadorTransporte;
  intervaloMs: number;
  velocidadGlobalKmh?: number | null;
  reloj?: Reloj;
  detenerEnPrimeraParadaAlIniciar?: boolean;
  alOcurrirErrorEnvio?: (error: unknown, evento: EventoPosicion) => void;
}

export class SimuladorBuses {
  private readonly estados: EstadoBus[];
  private readonly adaptador: AdaptadorTransporte;
  private readonly intervaloMs: number;
  private readonly reloj: Reloj;
  private readonly alOcurrirErrorEnvio?: (error: unknown, evento: EventoPosicion) => void;
  private activo = false;

  constructor(opciones: OpcionesSimulador) {
    if (opciones.intervaloMs <= 0) {
      throw new Error('El intervalo del simulador debe ser mayor que cero.');
    }

    this.adaptador = opciones.adaptador;
    this.intervaloMs = opciones.intervaloMs;
    this.reloj = opciones.reloj ?? new RelojSistema();
    this.alOcurrirErrorEnvio = opciones.alOcurrirErrorEnvio;

    this.estados = opciones.buses.map((bus) => {
      const ruta = opciones.rutas.get(bus.rutaId);
      if (!ruta) {
        throw new Error(`No se encontró la ruta ${bus.rutaId} para el bus ${bus.placa}.`);
      }

      const segmentos = construirSegmentos(ruta.coordenadas);
      const total = longitudTotalMetros(segmentos);
      const paradasOrdenadas = ordenarParadasEnRuta(ruta.paradas, segmentos);
      const velocidadKmh = opciones.velocidadGlobalKmh ?? bus.velocidadKmh;

      if (velocidadKmh <= 0) {
        throw new Error(`La velocidad del bus ${bus.placa} debe ser mayor que cero.`);
      }

      const primeraEnInicio =
        paradasOrdenadas.length > 0 && paradasOrdenadas[0].distanciaDesdeInicioMetros <= 1;

      const detenerAlInicio = Boolean(opciones.detenerEnPrimeraParadaAlIniciar && primeraEnInicio);
      const paradaInicial = detenerAlInicio ? paradasOrdenadas[0].parada : null;

      return {
        bus,
        ruta,
        segmentos,
        longitudTotalMetros: total,
        paradasOrdenadas,
        velocidadKmh,
        distanciaRecorridaMetros: 0,
        enParada: detenerAlInicio && (paradaInicial?.tiempoEsperaSegundos ?? 0) > 0,
        paradaActual: detenerAlInicio ? paradaInicial : null,
        tiempoRestanteParadaMs: detenerAlInicio ? (paradaInicial?.tiempoEsperaSegundos ?? 0) * 1000 : 0,
        siguienteIndiceParada: primeraEnInicio ? 1 : 0,
        vueltasCompletadas: 0,
      };
    });
  }

  public obtenerEstados(): readonly EstadoBus[] {
    return this.estados;
  }

  private avanzarBus(estado: EstadoBus, deltaMs: number): void {
    if (deltaMs <= 0 || estado.longitudTotalMetros <= 0) {
      return;
    }

    const velocidadMps = (estado.velocidadKmh * 1000) / 3600;
    if (velocidadMps <= 0) {
      return;
    }

    let tiempoDisponibleMs = deltaMs;

    if (estado.enParada) {
      estado.tiempoRestanteParadaMs -= tiempoDisponibleMs;
      if (estado.tiempoRestanteParadaMs > 0) {
        return;
      }
      tiempoDisponibleMs = Math.abs(estado.tiempoRestanteParadaMs);
      estado.enParada = false;
      estado.paradaActual = null;
      estado.tiempoRestanteParadaMs = 0;
    }

    let iteraciones = 0;
    const maxIteraciones = estado.paradasOrdenadas.length + 20;

    while (tiempoDisponibleMs > 0 && iteraciones < maxIteraciones) {
      iteraciones += 1;
      const avancePosible = velocidadMps * (tiempoDisponibleMs / 1000);

      if (estado.siguienteIndiceParada < estado.paradasOrdenadas.length) {
        const objetivo = estado.paradasOrdenadas[estado.siguienteIndiceParada];
        const distanciaHastaParada = Math.max(
          0,
          objetivo.distanciaDesdeInicioMetros - estado.distanciaRecorridaMetros,
        );

        if (avancePosible >= distanciaHastaParada) {
          estado.distanciaRecorridaMetros = objetivo.distanciaDesdeInicioMetros;
          const tiempoUsadoMs = (distanciaHastaParada / velocidadMps) * 1000;
          tiempoDisponibleMs = Math.max(0, tiempoDisponibleMs - tiempoUsadoMs);
          estado.siguienteIndiceParada += 1;

          const esperaMs = objetivo.parada.tiempoEsperaSegundos * 1000;
          if (esperaMs > 0) {
            if (tiempoDisponibleMs < esperaMs) {
              estado.enParada = true;
              estado.paradaActual = objetivo.parada;
              estado.tiempoRestanteParadaMs = esperaMs - tiempoDisponibleMs;
              tiempoDisponibleMs = 0;
            } else {
              tiempoDisponibleMs -= esperaMs;
            }
          }
        } else {
          estado.distanciaRecorridaMetros += avancePosible;
          tiempoDisponibleMs = 0;
        }
      } else {
        const distanciaHastaFin = Math.max(
          0,
          estado.longitudTotalMetros - estado.distanciaRecorridaMetros,
        );

        if (avancePosible >= distanciaHastaFin) {
          const tiempoUsadoMs = (distanciaHastaFin / velocidadMps) * 1000;
          tiempoDisponibleMs = Math.max(0, tiempoDisponibleMs - tiempoUsadoMs);
          estado.distanciaRecorridaMetros = 0;
          estado.vueltasCompletadas += 1;
          estado.siguienteIndiceParada = 0;
        } else {
          estado.distanciaRecorridaMetros += avancePosible;
          tiempoDisponibleMs = 0;
        }
      }
    }
  }

  private construirEvento(estado: EstadoBus, timestampIso: string): EventoPosicion {
    const interpolado = interpolarEnRuta(estado.segmentos, estado.distanciaRecorridaMetros);
    return {
      busId: estado.bus.id,
      placa: estado.bus.placa,
      rutaId: estado.ruta.id,
      rutaCodigo: estado.ruta.codigo,
      posicion: {
        lat: Number(interpolado.coordenada.lat.toFixed(6)),
        lng: Number(interpolado.coordenada.lng.toFixed(6)),
      },
      velocidadKmh: estado.enParada ? 0 : estado.velocidadKmh,
      rumboGrados: interpolado.rumboGrados,
      enParada: estado.enParada,
      paradaActualId: estado.paradaActual?.id ?? null,
      paradaActualNombre: estado.paradaActual?.nombre ?? null,
      progresoRuta: Number(interpolado.progresoRuta.toFixed(4)),
      timestamp: timestampIso,
    };
  }

  /**
   * Avanza la simulación un paso de `deltaMs`, construye las posiciones y las envía al adaptador.
   */
  public async avanzar(deltaMs: number): Promise<EventoPosicion[]> {
    const timestampIso = new Date(this.reloj.ahoraMs()).toISOString();
    const eventos: EventoPosicion[] = [];

    for (const estado of this.estados) {
      this.avanzarBus(estado, deltaMs);
      const evento = this.construirEvento(estado, timestampIso);
      eventos.push(evento);

      try {
        await this.adaptador.enviarPosicion(evento);
      } catch (error) {
        if (this.alOcurrirErrorEnvio) {
          this.alOcurrirErrorEnvio(error, evento);
        } else {
          throw error;
        }
      }
    }

    return eventos;
  }

  /**
   * Ejecuta el bucle principal del simulador hasta completar `pasosMaximos` o recibir `detener()`.
   */
  public async iniciar(pasosMaximos: number | null = null): Promise<number> {
    if (pasosMaximos !== null && pasosMaximos <= 0) {
      return 0;
    }

    this.activo = true;
    await this.adaptador.conectar();
    let pasosEjecutados = 0;

    try {
      while (this.activo) {
        await this.avanzar(pasosEjecutados === 0 ? 0 : this.intervaloMs);
        pasosEjecutados += 1;

        if (pasosMaximos !== null && pasosEjecutados >= pasosMaximos) {
          break;
        }

        await this.reloj.esperar(this.intervaloMs);
      }
    } finally {
      this.activo = false;
      await this.adaptador.desconectar();
    }

    return pasosEjecutados;
  }

  public detener(): void {
    this.activo = false;
  }
}
