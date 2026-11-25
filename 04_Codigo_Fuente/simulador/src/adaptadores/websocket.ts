import WebSocket from 'ws';
import { EventoPosicion } from '../tipos';
import { AdaptadorTransporte } from './tipos';

export interface SocketMinimo {
  readonly readyState: number;
  send(data: string, cb?: (err?: Error) => void): void;
  close(): void;
  once(evento: string, listener: (...args: unknown[]) => void): void;
}

export interface OpcionesAdaptadorWebSocket {
  wsUrl: string;
  token?: string;
  tipoMensaje?: string;
  timeoutConexionMs?: number;
  headersAdicionales?: Record<string, string>;
  construirMensaje?: (evento: EventoPosicion, tipoMensaje: string) => unknown;
  crearSocket?: (url: string, headers: Record<string, string>) => SocketMinimo;
}

const WS_OPEN = 1;

/**
 * Adaptador WebSocket aislado usando WebSocket estándar (ws) con formato { type, data }
 * y autenticación Bearer, listo para ajustarse al contrato definitivo del backend.
 */
export class AdaptadorWebSocket implements AdaptadorTransporte {
  public readonly nombre = 'ws';
  private readonly wsUrl: string;
  private readonly token?: string;
  private readonly tipoMensaje: string;
  private readonly timeoutConexionMs: number;
  private readonly headersAdicionales: Record<string, string>;
  private readonly construirMensaje: (evento: EventoPosicion, tipoMensaje: string) => unknown;
  private readonly crearSocket: (url: string, headers: Record<string, string>) => SocketMinimo;
  private socket: SocketMinimo | null = null;

  constructor(opciones: OpcionesAdaptadorWebSocket) {
    this.wsUrl = opciones.wsUrl;
    this.token = opciones.token;
    this.tipoMensaje = opciones.tipoMensaje ?? 'bus.posicion';
    this.timeoutConexionMs = opciones.timeoutConexionMs ?? 5000;
    this.headersAdicionales = { ...(opciones.headersAdicionales ?? {}) };
    this.construirMensaje =
      opciones.construirMensaje ?? ((evento, tipo) => ({ type: tipo, data: evento }));
    this.crearSocket =
      opciones.crearSocket ??
      ((url, headers) => new WebSocket(url, { headers }) as unknown as SocketMinimo);
  }

  async conectar(): Promise<void> {
    if (this.socket && this.socket.readyState === WS_OPEN) {
      return;
    }

    const headers: Record<string, string> = { ...this.headersAdicionales };
    if (this.token) {
      headers.Authorization = `Bearer ${this.token}`;
    }

    const socket = this.crearSocket(this.wsUrl, headers);
    this.socket = socket;

    if (socket.readyState === WS_OPEN) {
      return;
    }

    await new Promise<void>((resolve, reject) => {
      const temporizador = setTimeout(() => {
        reject(new Error(`Tiempo de espera agotado al conectar WebSocket con ${this.wsUrl}`));
      }, this.timeoutConexionMs);

      socket.once('open', () => {
        clearTimeout(temporizador);
        resolve();
      });

      socket.once('error', (err: unknown) => {
        clearTimeout(temporizador);
        const mensaje = err instanceof Error ? err.message : String(err);
        reject(new Error(`Error de conexión WebSocket (${this.wsUrl}): ${mensaje}`));
      });
    });
  }

  async enviarPosicion(evento: EventoPosicion): Promise<void> {
    if (!this.socket || this.socket.readyState !== WS_OPEN) {
      throw new Error('El socket WebSocket no está conectado.');
    }

    const carga = JSON.stringify(this.construirMensaje(evento, this.tipoMensaje));
    await new Promise<void>((resolve, reject) => {
      this.socket?.send(carga, (err?: Error) => {
        if (err) {
          reject(err);
        } else {
          resolve();
        }
      });
    });
  }

  async desconectar(): Promise<void> {
    if (this.socket) {
      this.socket.close();
      this.socket = null;
    }
  }
}
