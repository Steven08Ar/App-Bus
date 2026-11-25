export interface OpcionesProtocoloCarga {
  sinSuscripcion?: boolean;
  tipoSuscripcion?: string;
  suscripcionPersonalizada?: unknown | null;
  routeIds?: readonly string[];
  tipoEvento?: string;
}

export interface ResultadoMensajeCarga {
  contabilizar: boolean;
  enviadoMs: number | null;
  tipo: string | null;
  datos: Record<string, unknown> | null;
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
 * Aísla el contrato WebSocket del cliente de carga conforme a 02_Documentacion/API.md (§7):
 * trama `auth`, suscripción `route.subscribe` y evento `bus.position.updated` (`lastPositionAt`).
 */
export class ProtocoloCargaWs {
  private readonly sinSuscripcion: boolean;
  private readonly tipoSuscripcion: string;
  private readonly suscripcionPersonalizada: unknown | null;
  private readonly routeIds: readonly string[];
  private readonly tipoEvento: string;

  constructor(opciones: OpcionesProtocoloCarga = {}) {
    this.sinSuscripcion = opciones.sinSuscripcion ?? false;
    this.tipoSuscripcion = opciones.tipoSuscripcion ?? 'route.subscribe';
    this.suscripcionPersonalizada = opciones.suscripcionPersonalizada ?? null;
    this.routeIds = opciones.routeIds ?? [];
    this.tipoEvento = opciones.tipoEvento ?? 'bus.position.updated';
  }

  public estaSuscripcionActiva(): boolean {
    return !this.sinSuscripcion;
  }

  public construirMensajeAuth(accessToken: string): string {
    return JSON.stringify({
      type: 'auth',
      data: {
        accessToken,
      },
    });
  }

  public construirMensajesSuscripcion(indiceCliente: number): string[] {
    if (this.sinSuscripcion) {
      return [];
    }

    if (this.suscripcionPersonalizada !== null && this.suscripcionPersonalizada !== undefined) {
      const texto =
        typeof this.suscripcionPersonalizada === 'string'
          ? this.suscripcionPersonalizada
          : JSON.stringify(this.suscripcionPersonalizada);
      return [texto];
    }

    if (this.routeIds.length > 0) {
      return this.routeIds.slice(0, 10).map((routeId) =>
        JSON.stringify({
          type: this.tipoSuscripcion,
          data: { routeId },
        }),
      );
    }

    return [
      JSON.stringify({
        type: this.tipoSuscripcion,
        data: {
          clienteIndice: indiceCliente + 1,
        },
      }),
    ];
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
          datos: null,
        };
      }
      objeto = parseado as Record<string, unknown>;
    } catch {
      return {
        contabilizar: this.tipoEvento === '*',
        enviadoMs: null,
        tipo: null,
        datos: null,
      };
    }

    const tipo = typeof objeto.type === 'string' ? objeto.type : null;
    const datos =
      typeof objeto.data === 'object' && objeto.data !== null && !Array.isArray(objeto.data)
        ? (objeto.data as Record<string, unknown>)
        : null;

    if (this.tipoEvento !== '*' && tipo !== this.tipoEvento) {
      return {
        contabilizar: false,
        enviadoMs: null,
        tipo,
        datos,
      };
    }

    const enviadoMs =
      extraerTimestampMs(datos?.lastPositionAt) ??
      extraerTimestampMs(datos?.recordedAt) ??
      extraerTimestampMs(datos?.timestamp) ??
      extraerTimestampMs(datos?.enviadoEn) ??
      extraerTimestampMs(objeto.timestamp) ??
      extraerTimestampMs(objeto.enviadoEn);

    return {
      contabilizar: true,
      enviadoMs,
      tipo,
      datos,
    };
  }
}
