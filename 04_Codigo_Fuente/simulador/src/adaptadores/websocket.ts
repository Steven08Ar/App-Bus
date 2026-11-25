import WebSocket from 'ws';
import { EventoPosicion } from '../tipos';
import {
  ClienteSesionBackend,
  MensajePosicionWsContrato,
  construirPuntoPosicionContrato,
} from './sesionBackend';
import { AdaptadorTransporte } from './tipos';

export interface SocketMinimo {
  readonly readyState: number;
  send(data: string, cb?: (err?: Error) => void): void;
  close(): void;
  once(evento: string, listener: (...args: unknown[]) => void): void;
}

export interface OpcionesAdaptadorWebSocket {
  wsUrl: string;
  urlBase?: string;
  token?: string;
  refreshToken?: string;
  email?: string;
  password?: string;
  tripIdFijo?: string;
  precisionMetros?: number;
  timeoutConexionMs?: number;
  headersAdicionales?: Record<string, string>;
  sesion?: ClienteSesionBackend;
  crearSocket?: (url: string, headers: Record<string, string>) => SocketMinimo;
}

const WS_OPEN = 1;

/**
 * Adaptador WebSocket estándar (/ws) ajustado al contrato del API:
 * autentica por Bearer en handshake, refresca con auth.refresh, inicia/finaliza
 * viajes vía REST cuando hay sesión configurada y emite tramas bus.position.
 */
export class AdaptadorWebSocket implements AdaptadorTransporte {
  public readonly nombre = 'ws';
  private readonly wsUrl: string;
  private readonly tokenInicial?: string;
  private readonly tripIdFijo?: string;
  private readonly precisionMetros: number;
  private readonly timeoutConexionMs: number;
  private readonly headersAdicionales: Record<string, string>;
  private readonly sesion: ClienteSesionBackend | null;
  private readonly crearSocket: (url: string, headers: Record<string, string>) => SocketMinimo;
  private socket: SocketMinimo | null = null;

  constructor(opciones: OpcionesAdaptadorWebSocket) {
    this.wsUrl = opciones.wsUrl;
    this.tokenInicial = opciones.token;
    this.tripIdFijo = opciones.tripIdFijo;
    this.precisionMetros = opciones.precisionMetros ?? 10;
    this.timeoutConexionMs = opciones.timeoutConexionMs ?? 5000;
    this.headersAdicionales = { ...(opciones.headersAdicionales ?? {}) };

    if (opciones.sesion) {
      this.sesion = opciones.sesion;
    } else if (opciones.urlBase) {
      this.sesion = new ClienteSesionBackend({
        urlBase: opciones.urlBase,
        email: opciones.email,
        password: opciones.password,
        accessToken: opciones.token,
        refreshToken: opciones.refreshToken,
        tripIdFijo: opciones.tripIdFijo,
      });
    } else {
      this.sesion = null;
    }

    if (this.sesion) {
      this.sesion.establecerAlRefrescarToken(async (nuevoAccessToken) => {
        await this.enviarMensajeSocket({
          type: 'auth.refresh',
          data: { accessToken: nuevoAccessToken },
        });
      });
    }

    this.crearSocket =
      opciones.crearSocket ??
      ((url, headers) => new WebSocket(url, { headers }) as unknown as SocketMinimo);
  }

  private async enviarMensajeSocket(payload: unknown): Promise<void> {
    if (!this.socket || this.socket.readyState !== WS_OPEN) {
      return;
    }

    const carga = JSON.stringify(payload);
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

  async conectar(): Promise<void> {
    if (this.socket && this.socket.readyState === WS_OPEN) {
      return;
    }

    const token = this.sesion
      ? await this.sesion.iniciarSesionSiHaceFalta()
      : (this.tokenInicial ?? null);

    const headers: Record<string, string> = { ...this.headersAdicionales };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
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

    let tripId = this.tripIdFijo ?? evento.busId;
    if (this.sesion) {
      await this.sesion.asegurarTokenVigente();
      tripId = await this.sesion.obtenerOIniciarViaje(evento.busId, evento.rutaId);
    }

    const mensaje: MensajePosicionWsContrato = {
      type: 'bus.position',
      data: {
        tripId,
        ...construirPuntoPosicionContrato(evento, this.precisionMetros),
      },
    };

    await this.enviarMensajeSocket(mensaje);
  }

  async desconectar(): Promise<void> {
    try {
      if (this.socket) {
        this.socket.close();
        this.socket = null;
      }
    } finally {
      if (this.sesion) {
        await this.sesion.finalizarViajesIniciados('FINALIZADO');
      }
    }
  }
}
