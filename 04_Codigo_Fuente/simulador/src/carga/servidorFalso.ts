import * as http from 'node:http';
import * as path from 'node:path';
import WebSocket, { WebSocketServer } from 'ws';
import { AdaptadorTransporte } from '../adaptadores/tipos';
import { cargarDatosDesdeCarpeta } from '../cargadorDatos';
import { SimuladorBuses } from '../simulador';
import { EventoPosicion } from '../tipos';

export interface OpcionesServidorWsFalso {
  puerto?: number;
  host?: string;
  ruta?: string;
  tokenRequerido?: string;
  activarSimuladorInterno?: boolean;
  intervaloSimuladorMs?: number;
  cantidadBuses?: number;
  rutaDatos?: string;
}

class AdaptadorDifusionWs implements AdaptadorTransporte {
  public readonly nombre = 'difusion-ws-falsa';
  private readonly difundir: (tipo: string, data: unknown) => void;

  constructor(difundir: (tipo: string, data: unknown) => void) {
    this.difundir = difundir;
  }

  async conectar(): Promise<void> {
    // Sin conexión saliente.
  }

  async enviarPosicion(evento: EventoPosicion): Promise<void> {
    this.difundir('bus.posicion', evento);
  }

  async desconectar(): Promise<void> {
    // Sin conexión saliente.
  }
}

/**
 * Servidor WebSocket falso exclusivamente para pruebas locales de carga y desarrollo sin backend.
 */
export class ServidorWsFalso {
  private readonly puertoSolicitado: number;
  private readonly host: string;
  private readonly ruta: string;
  private readonly tokenRequerido: string;
  private readonly activarSimuladorInterno: boolean;
  private readonly intervaloSimuladorMs: number;
  private readonly cantidadBuses: number;
  private readonly rutaDatos: string;

  private servidorHttp: http.Server | null = null;
  private wss: WebSocketServer | null = null;
  private simulador: SimuladorBuses | null = null;
  private temporizadorSimulador: NodeJS.Timeout | null = null;
  private puertoReal: number | null = null;

  public mensajesRecibidosExternos = 0;

  constructor(opciones: OpcionesServidorWsFalso = {}) {
    this.puertoSolicitado = opciones.puerto ?? 3000;
    this.host = opciones.host ?? '127.0.0.1';
    const rutaCruda = opciones.ruta ?? '/ws';
    this.ruta = rutaCruda.startsWith('/') ? rutaCruda : `/${rutaCruda}`;
    this.tokenRequerido = opciones.tokenRequerido ?? '';
    this.activarSimuladorInterno = opciones.activarSimuladorInterno ?? true;
    this.intervaloSimuladorMs = opciones.intervaloSimuladorMs ?? 3000;
    this.cantidadBuses = opciones.cantidadBuses ?? 3;
    this.rutaDatos =
      opciones.rutaDatos ?? path.resolve(__dirname, '../../datos');
  }

  public obtenerUrl(): string {
    if (this.puertoReal === null) {
      throw new Error('El servidor WebSocket falso aún no ha sido iniciado.');
    }
    return `ws://${this.host}:${this.puertoReal}${this.ruta}`;
  }

  public obtenerClientesConectados(): number {
    return this.wss ? this.wss.clients.size : 0;
  }

  public difundirJson(tipo: string, data: unknown, excluir?: WebSocket): void {
    if (!this.wss) {
      return;
    }
    const carga = JSON.stringify({ type: tipo, data });
    for (const cliente of this.wss.clients) {
      if (cliente !== excluir && cliente.readyState === WebSocket.OPEN) {
        cliente.send(carga);
      }
    }
  }

  private manejarMensajeEntrante(emisor: WebSocket, raw: WebSocket.RawData): void {
    const texto = typeof raw === 'string' ? raw : raw.toString();
    try {
      const parseado = JSON.parse(texto) as { type?: unknown; data?: unknown };
      if (parseado.type === 'bus.posicion') {
        this.mensajesRecibidosExternos += 1;
        this.difundirJson('bus.posicion', parseado.data, emisor);
        return;
      }

      if (emisor.readyState === WebSocket.OPEN) {
        emisor.send(
          JSON.stringify({
            type: 'suscripcion.ok',
            data: {
              recibido: parseado.type ?? 'desconocido',
              timestamp: new Date().toISOString(),
            },
          }),
        );
      }
    } catch {
      // Ignora tramas que no sean JSON válido en el servidor de pruebas.
    }
  }

  public async iniciar(): Promise<string> {
    if (this.servidorHttp) {
      return this.obtenerUrl();
    }

    const wss = new WebSocketServer({ noServer: true });
    this.wss = wss;

    wss.on('connection', (ws) => {
      ws.on('message', (raw) => {
        this.manejarMensajeEntrante(ws, raw);
      });
    });

    const servidorHttp = http.createServer((_req, res) => {
      res.writeHead(426, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Solo conexiones WebSocket.');
    });
    this.servidorHttp = servidorHttp;

    servidorHttp.on('upgrade', (req, socket, head) => {
      const rutaPeticion = (req.url ?? '/').split('?')[0];
      if (rutaPeticion !== this.ruta) {
        socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }

      if (this.tokenRequerido) {
        const auth = req.headers.authorization;
        if (auth !== `Bearer ${this.tokenRequerido}`) {
          socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
          socket.destroy();
          return;
        }
      }

      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    });

    await new Promise<void>((resolve, reject) => {
      servidorHttp.once('error', reject);
      servidorHttp.listen(this.puertoSolicitado, this.host, () => {
        servidorHttp.removeListener('error', reject);
        resolve();
      });
    });

    const direccion = servidorHttp.address();
    if (!direccion || typeof direccion === 'string') {
      throw new Error('No se pudo determinar el puerto asignado al servidor falso.');
    }
    this.puertoReal = direccion.port;

    if (this.activarSimuladorInterno) {
      const { rutas, buses } = cargarDatosDesdeCarpeta(this.rutaDatos, this.cantidadBuses);
      const simulador = new SimuladorBuses({
        buses,
        rutas,
        adaptador: new AdaptadorDifusionWs((tipo, data) => this.difundirJson(tipo, data)),
        intervaloMs: this.intervaloSimuladorMs,
      });
      this.simulador = simulador;

      this.temporizadorSimulador = setInterval(() => {
        if (this.obtenerClientesConectados() > 0) {
          void simulador.avanzar(this.intervaloSimuladorMs);
        }
      }, this.intervaloSimuladorMs);
    }

    return this.obtenerUrl();
  }

  public async detener(): Promise<void> {
    if (this.temporizadorSimulador) {
      clearInterval(this.temporizadorSimulador);
      this.temporizadorSimulador = null;
    }
    this.simulador = null;

    if (this.wss) {
      for (const cliente of this.wss.clients) {
        try {
          cliente.terminate();
        } catch {
          // Ignora errores al cerrar clientes de prueba.
        }
      }
      await new Promise<void>((resolve) => {
        this.wss?.close(() => resolve());
      });
      this.wss = null;
    }

    if (this.servidorHttp) {
      await new Promise<void>((resolve) => {
        this.servidorHttp?.close(() => resolve());
      });
      this.servidorHttp = null;
    }

    this.puertoReal = null;
  }
}
