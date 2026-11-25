import { EventoPosicion } from '../tipos';
import {
  ClienteSesionBackend,
  PuntoPosicionContrato,
  construirPuntoPosicionContrato,
} from './sesionBackend';
import { AdaptadorTransporte } from './tipos';

export interface OpcionesAdaptadorHttp {
  urlBase: string;
  token?: string;
  refreshToken?: string;
  email?: string;
  password?: string;
  tripIdFijo?: string;
  tamanoLote?: number;
  precisionMetros?: number;
  timeoutMs?: number;
  sesion?: ClienteSesionBackend;
  fetchImpl?: typeof fetch;
}

const MAX_TAMANO_LOTE = 200;

/**
 * Adaptador HTTP ajustado al contrato del API (/auth/login, /auth/refresh,
 * /trips/start, /trips/:tripId/positions, /trips/:tripId/positions/batch y /trips/:tripId/end).
 */
export class AdaptadorHttp implements AdaptadorTransporte {
  public readonly nombre = 'http';
  private readonly sesion: ClienteSesionBackend;
  private readonly tamanoLote: number;
  private readonly precisionMetros: number;
  private readonly lotesPorViaje = new Map<string, PuntoPosicionContrato[]>();

  constructor(opciones: OpcionesAdaptadorHttp) {
    const tamanoLote = opciones.tamanoLote ?? 1;
    if (!Number.isInteger(tamanoLote) || tamanoLote < 1 || tamanoLote > MAX_TAMANO_LOTE) {
      throw new Error(
        `El tamaño de lote HTTP debe ser un entero entre 1 y ${MAX_TAMANO_LOTE} (recibido: ${tamanoLote}).`,
      );
    }

    this.tamanoLote = tamanoLote;
    this.precisionMetros = opciones.precisionMetros ?? 10;
    this.sesion =
      opciones.sesion ??
      new ClienteSesionBackend({
        urlBase: opciones.urlBase,
        email: opciones.email,
        password: opciones.password,
        accessToken: opciones.token,
        refreshToken: opciones.refreshToken,
        tripIdFijo: opciones.tripIdFijo,
        timeoutMs: opciones.timeoutMs,
        fetchImpl: opciones.fetchImpl,
      });
  }

  async conectar(): Promise<void> {
    await this.sesion.iniciarSesionSiHaceFalta();
  }

  private async enviarIndividual(tripId: string, punto: PuntoPosicionContrato): Promise<void> {
    const ruta = `/api/v1/trips/${encodeURIComponent(tripId)}/positions`;
    const respuesta = await this.sesion.solicitudAutenticada(ruta, {
      method: 'POST',
      body: punto,
    });

    if (!respuesta.ok) {
      const detalle = await respuesta.text().catch(() => '');
      throw new Error(
        `Error HTTP ${respuesta.status} al enviar posición a ${ruta}${detalle ? `: ${detalle}` : ''}`,
      );
    }
  }

  private async enviarLote(tripId: string, lote: PuntoPosicionContrato[]): Promise<void> {
    if (lote.length === 0) {
      return;
    }

    const ruta = `/api/v1/trips/${encodeURIComponent(tripId)}/positions/batch`;
    const respuesta = await this.sesion.solicitudAutenticada(ruta, {
      method: 'POST',
      body: { positions: lote },
    });

    if (!respuesta.ok) {
      const detalle = await respuesta.text().catch(() => '');
      throw new Error(
        `Error HTTP ${respuesta.status} al enviar lote (${lote.length}) a ${ruta}${detalle ? `: ${detalle}` : ''}`,
      );
    }
  }

  async enviarPosicion(evento: EventoPosicion): Promise<void> {
    const tripId = await this.sesion.obtenerOIniciarViaje(evento.busId, evento.rutaId);
    const punto = construirPuntoPosicionContrato(evento, this.precisionMetros);

    if (this.tamanoLote === 1) {
      await this.enviarIndividual(tripId, punto);
      return;
    }

    const pendientes = this.lotesPorViaje.get(tripId) ?? [];
    pendientes.push(punto);
    this.lotesPorViaje.set(tripId, pendientes);

    if (pendientes.length >= this.tamanoLote) {
      const bloque = pendientes.splice(0, MAX_TAMANO_LOTE);
      await this.enviarLote(tripId, bloque);
    }
  }

  async desconectar(): Promise<void> {
    try {
      for (const [tripId, pendientes] of this.lotesPorViaje.entries()) {
        while (pendientes.length > 0) {
          const bloque = pendientes.splice(0, MAX_TAMANO_LOTE);
          await this.enviarLote(tripId, bloque);
        }
      }
      this.lotesPorViaje.clear();
    } finally {
      await this.sesion.finalizarViajesIniciados('FINALIZADO');
    }
  }
}
