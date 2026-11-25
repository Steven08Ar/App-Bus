import WebSocket from 'ws';
import { ConfigCarga } from './config';
import { InformeCarga, RecolectorMetricas } from './metricas';
import { ProtocoloCargaWs } from './protocolo';

function esperarMs(ms: number): Promise<void> {
  if (ms <= 0) {
    return Promise.resolve();
  }
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function convertirDatosATexto(datos: WebSocket.RawData): string {
  if (typeof datos === 'string') {
    return datos;
  }
  if (Buffer.isBuffer(datos)) {
    return datos.toString('utf8');
  }
  if (Array.isArray(datos)) {
    return Buffer.concat(datos).toString('utf8');
  }
  return Buffer.from(datos).toString('utf8');
}

export class EjecutorCargaWs {
  private readonly config: ConfigCarga;
  private readonly protocolo: ProtocoloCargaWs;
  private readonly sockets = new Set<WebSocket>();
  private cierreIniciado = false;
  private resolverEsperaDuracion: (() => void) | null = null;

  constructor(config: ConfigCarga) {
    this.config = config;
    this.protocolo = new ProtocoloCargaWs({
      sinSuscripcion: config.sinSuscripcion,
      tipoSuscripcion: config.tipoSuscripcion,
      suscripcionPersonalizada: config.suscripcionPersonalizada,
      tipoEvento: config.tipoEvento,
    });
  }

  public detener(): void {
    this.cierreIniciado = true;
    this.resolverEsperaDuracion?.();
  }

  private abrirCliente(indiceCliente: number, metricas: RecolectorMetricas): Promise<void> {
    metricas.registrarIntento();

    const headers: Record<string, string> = {};
    if (this.config.token) {
      headers.Authorization = `Bearer ${this.config.token}`;
    }

    const ws = new WebSocket(this.config.wsUrl, {
      headers,
      handshakeTimeout: this.config.timeoutConexionMs,
    });
    this.sockets.add(ws);

    return new Promise<void>((resolveHandshake) => {
      let conectado = false;
      let handshakeResuelto = false;

      const finalizarHandshake = (): void => {
        if (!handshakeResuelto) {
          handshakeResuelto = true;
          resolveHandshake();
        }
      };

      const temporizador = setTimeout(() => {
        if (!conectado) {
          metricas.registrarConexionFallida(
            `Cliente ${indiceCliente + 1}: tiempo de espera agotado (${this.config.timeoutConexionMs} ms)`,
          );
          try {
            ws.terminate();
          } catch {
            // Ignora errores al forzar el cierre tras timeout.
          }
          finalizarHandshake();
        }
      }, this.config.timeoutConexionMs);

      ws.on('open', () => {
        clearTimeout(temporizador);
        if (this.cierreIniciado) {
          ws.close();
          finalizarHandshake();
          return;
        }

        conectado = true;
        metricas.registrarConexionExitosa(indiceCliente);

        const mensajeSuscripcion = this.protocolo.construirMensajeSuscripcion(indiceCliente);
        if (mensajeSuscripcion !== null) {
          ws.send(mensajeSuscripcion, (err) => {
            if (err && !this.cierreIniciado) {
              metricas.registrarDesconexionInesperada(
                `Cliente ${indiceCliente + 1}: error al enviar suscripción (${err.message})`,
              );
            }
          });
        }

        finalizarHandshake();
      });

      ws.on('message', (datos) => {
        const recibidoMs = Date.now();
        const texto = convertirDatosATexto(datos);
        const resultado = this.protocolo.procesarMensaje(texto);
        if (resultado.contabilizar) {
          metricas.registrarMensaje(indiceCliente, resultado.enviadoMs, recibidoMs);
        }
      });

      ws.on('error', (err) => {
        clearTimeout(temporizador);
        if (!conectado && !handshakeResuelto) {
          metricas.registrarConexionFallida(`Cliente ${indiceCliente + 1}: ${err.message}`);
          finalizarHandshake();
        }
      });

      ws.on('close', (codigo) => {
        clearTimeout(temporizador);
        this.sockets.delete(ws);

        if (conectado && !this.cierreIniciado) {
          metricas.registrarDesconexionInesperada(
            `Cliente ${indiceCliente + 1}: desconexión inesperada (código ${codigo})`,
          );
        } else if (!conectado && !handshakeResuelto) {
          metricas.registrarConexionFallida(
            `Cliente ${indiceCliente + 1}: conexión cerrada durante el enlace (código ${codigo})`,
          );
        }

        finalizarHandshake();
      });
    });
  }

  private async cerrarSocketsOrdenadamente(): Promise<void> {
    this.cierreIniciado = true;
    const pendientes = Array.from(this.sockets);
    if (pendientes.length === 0) {
      return;
    }

    await Promise.all(
      pendientes.map(
        (ws) =>
          new Promise<void>((resolve) => {
            if (ws.readyState === WebSocket.CLOSED) {
              this.sockets.delete(ws);
              resolve();
              return;
            }

            const respaldo = setTimeout(() => {
              try {
                ws.terminate();
              } catch {
                // Ignora errores si ya cerró.
              }
              this.sockets.delete(ws);
              resolve();
            }, 600);

            ws.once('close', () => {
              clearTimeout(respaldo);
              this.sockets.delete(ws);
              resolve();
            });

            try {
              ws.close();
            } catch {
              clearTimeout(respaldo);
              this.sockets.delete(ws);
              resolve();
            }
          }),
      ),
    );
  }

  public async ejecutar(): Promise<InformeCarga> {
    const metricas = new RecolectorMetricas();
    this.cierreIniciado = false;
    const fechaInicioMs = Date.now();
    const promesasConexion: Promise<void>[] = [];

    const duracionTotalMs = Math.round(this.config.duracionSegundos * 1000);
    let temporizadorDuracion: NodeJS.Timeout | null = null;
    const esperaDuracion = new Promise<void>((resolve) => {
      this.resolverEsperaDuracion = resolve;
      temporizadorDuracion = setTimeout(resolve, duracionTotalMs);
    });

    try {
      for (let i = 0; i < this.config.clientes; i += 1) {
        if (this.cierreIniciado) {
          break;
        }
        promesasConexion.push(this.abrirCliente(i, metricas));

        if (i < this.config.clientes - 1 && this.config.escalonamientoMs > 0) {
          await esperarMs(this.config.escalonamientoMs);
        }
      }

      await esperaDuracion;
      await Promise.allSettled(promesasConexion);
    } finally {
      if (temporizadorDuracion) {
        clearTimeout(temporizadorDuracion);
      }
      this.resolverEsperaDuracion = null;
      await this.cerrarSocketsOrdenadamente();
    }

    const fechaFinMs = Date.now();

    return metricas.construirInforme(fechaInicioMs, fechaFinMs, {
      clientesObjetivo: this.config.clientes,
      duracionSolicitadaSegundos: this.config.duracionSegundos,
      rampaSegundos: this.config.rampaSegundos,
      escalonamientoMs: this.config.escalonamientoMs,
      wsUrl: this.config.wsUrl,
      tipoEvento: this.config.tipoEvento,
      suscripcionActiva: this.protocolo.estaSuscripcionActiva(),
      tokenConfigurado: Boolean(this.config.token),
    });
  }
}
