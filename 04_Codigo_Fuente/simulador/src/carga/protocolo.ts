export interface OpcionesProtocoloCarga {
  sinSuscripcion?: boolean;
  tipoSuscripcion?: string;
  suscripcionPersonalizada?: unknown | null;
  tipoEvento?: string;
}

export interface ResultadoMensajeCarga {
  contabilizar: boolean;
  enviadoMs: number | null;
  tipo: string | null;
}

function extraerTimestampMs(valor: unknown): number | null {
  if (typeof valor === 'number' && Number.isFinite(valor)) {
    return valor;
  }
  if (typeof valor === 'string' && valor.trim() !== '') {
    const parseado = Date.parse(valor);
    if (Number.isFinite(parseado)) {
      return parseado;
    }
  }
  return null;
}

/**
 * Aísla el formato de suscripción y extracción de marca de tiempo de los mensajes WebSocket
 * para ajustarlo cuando el contrato definitivo del backend esté cerrado.
 */
export class ProtocoloCargaWs {
  private readonly sinSuscripcion: boolean;
  private readonly tipoSuscripcion: string;
  private readonly suscripcionPersonalizada: unknown | null;
  private readonly tipoEvento: string;

  constructor(opciones: OpcionesProtocoloCarga = {}) {
    this.sinSuscripcion = opciones.sinSuscripcion ?? false;
    this.tipoSuscripcion = opciones.tipoSuscripcion ?? 'suscribir';
    this.suscripcionPersonalizada = opciones.suscripcionPersonalizada ?? null;
    this.tipoEvento = opciones.tipoEvento ?? 'bus.posicion';
  }

  public estaSuscripcionActiva(): boolean {
    return !this.sinSuscripcion;
  }

  public construirMensajeSuscripcion(indiceCliente: number): string | null {
    if (this.sinSuscripcion) {
      return null;
    }

    if (this.suscripcionPersonalizada !== null && this.suscripcionPersonalizada !== undefined) {
      return typeof this.suscripcionPersonalizada === 'string'
        ? this.suscripcionPersonalizada
        : JSON.stringify(this.suscripcionPersonalizada);
    }

    return JSON.stringify({
      type: this.tipoSuscripcion,
      data: {
        canal: 'buses',
        clienteIndice: indiceCliente + 1,
      },
    });
  }

  public procesarMensaje(textoCrudo: string): ResultadoMensajeCarga {
    let objeto: Record<string, unknown>;
    try {
      const parseado = JSON.parse(textoCrudo) as unknown;
      if (typeof parseado !== 'object' || parseado === null || Array.isArray(parseado)) {
        return {
          contabilizar: this.tipoEvento === '*',
          enviadoMs: null,
          tipo: null,
        };
      }
      objeto = parseado as Record<string, unknown>;
    } catch {
      return {
        contabilizar: this.tipoEvento === '*',
        enviadoMs: null,
        tipo: null,
      };
    }

    const tipo = typeof objeto.type === 'string' ? objeto.type : null;
    if (this.tipoEvento !== '*' && tipo !== this.tipoEvento) {
      return {
        contabilizar: false,
        enviadoMs: null,
        tipo,
      };
    }

    const datos =
      typeof objeto.data === 'object' && objeto.data !== null && !Array.isArray(objeto.data)
        ? (objeto.data as Record<string, unknown>)
        : null;

    const enviadoMs =
      extraerTimestampMs(datos?.timestamp) ??
      extraerTimestampMs(datos?.enviadoEn) ??
      extraerTimestampMs(objeto.timestamp) ??
      extraerTimestampMs(objeto.enviadoEn);

    return {
      contabilizar: true,
      enviadoMs,
      tipo,
    };
  }
}
