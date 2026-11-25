import { EventoPosicion } from '../tipos';
import { AdaptadorTransporte } from './tipos';

export interface OpcionesAdaptadorHttp {
  urlBase: string;
  endpointPosicion: string;
  metodo?: 'POST' | 'PUT' | 'PATCH';
  token?: string;
  headersAdicionales?: Record<string, string>;
  timeoutMs?: number;
  construirCuerpo?: (evento: EventoPosicion) => unknown;
  fetchImpl?: typeof fetch;
}

/**
 * Adaptador HTTP aislado para ajustar ruta, método, autenticación y formato del payload
 * cuando el contrato definitivo del backend esté cerrado.
 */
export class AdaptadorHttp implements AdaptadorTransporte {
  public readonly nombre = 'http';
  private readonly urlBase: string;
  private readonly endpointPosicion: string;
  private readonly metodo: 'POST' | 'PUT' | 'PATCH';
  private readonly token?: string;
  private readonly headersAdicionales: Record<string, string>;
  private readonly timeoutMs: number;
  private readonly construirCuerpo: (evento: EventoPosicion) => unknown;
  private readonly fetchImpl: typeof fetch;

  constructor(opciones: OpcionesAdaptadorHttp) {
    this.urlBase = opciones.urlBase.replace(/\/+$/, '');
    this.endpointPosicion = opciones.endpointPosicion.startsWith('/')
      ? opciones.endpointPosicion
      : `/${opciones.endpointPosicion}`;
    this.metodo = opciones.metodo ?? 'POST';
    this.token = opciones.token;
    this.headersAdicionales = { ...(opciones.headersAdicionales ?? {}) };
    this.timeoutMs = opciones.timeoutMs ?? 5000;
    this.construirCuerpo = opciones.construirCuerpo ?? ((evento) => evento);
    this.fetchImpl = opciones.fetchImpl ?? fetch;
  }

  async conectar(): Promise<void> {
    // HTTP es sin estado; no requiere conexión previa.
  }

  public resolverUrl(evento: EventoPosicion): string {
    const rutaResuelta = this.endpointPosicion
      .replace(/\{busId\}/g, encodeURIComponent(evento.busId))
      .replace(/\{placa\}/g, encodeURIComponent(evento.placa))
      .replace(/\{rutaId\}/g, encodeURIComponent(evento.rutaId));
    return `${this.urlBase}${rutaResuelta}`;
  }

  async enviarPosicion(evento: EventoPosicion): Promise<void> {
    const url = this.resolverUrl(evento);
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...this.headersAdicionales,
    };

    if (this.token) {
      headers.Authorization = `Bearer ${this.token}`;
    }

    const respuesta = await this.fetchImpl(url, {
      method: this.metodo,
      headers,
      body: JSON.stringify(this.construirCuerpo(evento)),
      signal: AbortSignal.timeout(this.timeoutMs),
    });

    if (!respuesta.ok) {
      const detalle = await respuesta.text().catch(() => '');
      throw new Error(
        `Error HTTP ${respuesta.status} al enviar posición a ${url}${detalle ? `: ${detalle}` : ''}`,
      );
    }
  }

  async desconectar(): Promise<void> {
    // Sin recursos persistentes por cerrar.
  }
}
