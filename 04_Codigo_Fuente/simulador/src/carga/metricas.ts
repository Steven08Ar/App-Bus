export interface ResumenLatenciaMs {
  muestras: number;
  min: number | null;
  promedio: number | null;
  p50: number | null;
  p95: number | null;
  p99: number | null;
  max: number | null;
}

export interface ResumenMensajesCliente {
  total: number;
  min: number;
  promedio: number;
  max: number;
  clientesSinMensajes: number;
}

export interface ConfiguracionResumenCarga {
  clientesObjetivo: number;
  duracionSolicitadaSegundos: number;
  rampaSegundos: number;
  escalonamientoMs: number;
  wsUrl: string;
  tipoEvento: string;
  suscripcionActiva: boolean;
  tokenConfigurado: boolean;
}

export interface InformeCarga {
  fechaInicioUtc: string;
  fechaFinUtc: string;
  duracionRealMs: number;
  configuracion: ConfiguracionResumenCarga;
  conexiones: {
    intentadas: number;
    exitosas: number;
    fallidas: number;
    desconexionesInesperadas: number;
  };
  mensajesPorCliente: ResumenMensajesCliente;
  latenciaMs: ResumenLatenciaMs;
  erroresMuestra: string[];
}

function redondear2(valor: number): number {
  return Number(valor.toFixed(2));
}

/**
 * Calcula un percentil sobre un arreglo previamente ordenado de menor a mayor
 * usando el método de rango más cercano.
 */
export function calcularPercentil(
  valoresOrdenados: readonly number[],
  percentil: number,
): number | null {
  if (percentil < 0 || percentil > 100 || !Number.isFinite(percentil)) {
    throw new Error(`El percentil debe estar entre 0 y 100 (recibido: ${percentil}).`);
  }
  const n = valoresOrdenados.length;
  if (n === 0) {
    return null;
  }
  if (percentil === 0) {
    return valoresOrdenados[0];
  }
  const indice = Math.max(0, Math.min(n - 1, Math.ceil((percentil / 100) * n) - 1));
  return valoresOrdenados[indice];
}

export function resumirLatencias(muestrasCrudas: readonly number[]): ResumenLatenciaMs {
  if (muestrasCrudas.length === 0) {
    return {
      muestras: 0,
      min: null,
      promedio: null,
      p50: null,
      p95: null,
      p99: null,
      max: null,
    };
  }

  const ordenadas = [...muestrasCrudas].sort((a, b) => a - b);
  const suma = ordenadas.reduce((acc, v) => acc + v, 0);

  return {
    muestras: ordenadas.length,
    min: redondear2(ordenadas[0]),
    promedio: redondear2(suma / ordenadas.length),
    p50: redondear2(calcularPercentil(ordenadas, 50) ?? ordenadas[0]),
    p95: redondear2(calcularPercentil(ordenadas, 95) ?? ordenadas[0]),
    p99: redondear2(calcularPercentil(ordenadas, 99) ?? ordenadas[0]),
    max: redondear2(ordenadas[ordenadas.length - 1]),
  };
}

export class RecolectorMetricas {
  private intentadas = 0;
  private exitosas = 0;
  private fallidas = 0;
  private desconexionesInesperadas = 0;
  private readonly mensajesPorCliente = new Map<number, number>();
  private readonly latenciasMs: number[] = [];
  private readonly erroresMuestra: string[] = [];
  private readonly limiteErrores = 20;

  public registrarIntento(): void {
    this.intentadas += 1;
  }

  public registrarConexionExitosa(clienteId: number): void {
    this.exitosas += 1;
    if (!this.mensajesPorCliente.has(clienteId)) {
      this.mensajesPorCliente.set(clienteId, 0);
    }
  }

  public registrarConexionFallida(detalleError: string): void {
    this.fallidas += 1;
    this.agregarErrorMuestra(detalleError);
  }

  public registrarDesconexionInesperada(detalleError?: string): void {
    this.desconexionesInesperadas += 1;
    if (detalleError) {
      this.agregarErrorMuestra(detalleError);
    }
  }

  public registrarMensaje(clienteId: number, enviadoMs: number | null, recibidoMs: number): void {
    const anterior = this.mensajesPorCliente.get(clienteId) ?? 0;
    this.mensajesPorCliente.set(clienteId, anterior + 1);

    if (enviadoMs !== null && Number.isFinite(enviadoMs)) {
      const latencia = Math.max(0, recibidoMs - enviadoMs);
      this.latenciasMs.push(latencia);
    }
  }

  private agregarErrorMuestra(detalle: string): void {
    if (this.erroresMuestra.length < this.limiteErrores) {
      this.erroresMuestra.push(detalle);
    }
  }

  public construirInforme(
    fechaInicioMs: number,
    fechaFinMs: number,
    configuracion: ConfiguracionResumenCarga,
  ): InformeCarga {
    const conteos = Array.from(this.mensajesPorCliente.values());
    let mensajesResumen: ResumenMensajesCliente;

    if (conteos.length === 0) {
      mensajesResumen = {
        total: 0,
        min: 0,
        promedio: 0,
        max: 0,
        clientesSinMensajes: 0,
      };
    } else {
      let total = 0;
      let min = Number.POSITIVE_INFINITY;
      let max = Number.NEGATIVE_INFINITY;
      let clientesSinMensajes = 0;

      for (const c of conteos) {
        total += c;
        if (c < min) min = c;
        if (c > max) max = c;
        if (c === 0) clientesSinMensajes += 1;
      }

      mensajesResumen = {
        total,
        min,
        promedio: redondear2(total / conteos.length),
        max,
        clientesSinMensajes,
      };
    }

    return {
      fechaInicioUtc: new Date(fechaInicioMs).toISOString(),
      fechaFinUtc: new Date(fechaFinMs).toISOString(),
      duracionRealMs: Math.max(0, fechaFinMs - fechaInicioMs),
      configuracion,
      conexiones: {
        intentadas: this.intentadas,
        exitosas: this.exitosas,
        fallidas: this.fallidas,
        desconexionesInesperadas: this.desconexionesInesperadas,
      },
      mensajesPorCliente: mensajesResumen,
      latenciaMs: resumirLatencias(this.latenciasMs),
      erroresMuestra: [...this.erroresMuestra],
    };
  }
}
