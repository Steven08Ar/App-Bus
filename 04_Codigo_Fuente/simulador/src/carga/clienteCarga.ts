import WebSocket from 'ws';
import { ClienteSesionBackend } from '../adaptadores/sesionBackend';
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
      routeIds: config.routeIds,
      tipoEvento: config.tipoEvento,
    });
  }

  public detener(): void {
    this.cierreIniciado = true;
    this.resolverEsperaDuracion?.();
  }

  private async obtenerTokenParaCarga(): Promise<string> {
    if (this.config.token || this.config.sinAuth) {
      return this.config.token;
    }
    if (this.config.email && this.config.password) {
      const sesion = new ClienteSesionBackend({
        urlBase: this.config.urlBase,
        email: this.config.email,
        password: this.config.password,
      });
      return sesion.login();
    }
    return '';
  }

  private enviarSuscripciones(
    ws: WebSocket,
    indiceCliente: number,
    metricas: RecolectorMetricas,
  ): void {
    const mensajes = this.protocolo.construirMensajesSuscripcion(indiceCliente);
    for (const msg of mensajes) {
      ws.send(msg, (err) => {
        if (err && !this.cierreIniciado) {
          metricas.registrarDesconexionInesperada(
            `Cliente ${indiceCliente + 1}: error al enviar suscripción (${err.message})`,
          );
        }
      });
    }
  }

  private abrirCliente(
    indiceCliente: number,
    tokenAcceso: string,
    metricas: RecolectorMetricas,
  ): Promise<void> {
    metricas.registrarIntento();

    // Conforme a API.md §7.1, el cliente web/carga autentica enviando `auth` como primer mensaje.
    const ws = new WebSocket(this.config.wsUrl, {
      handshakeTimeout: this.config.timeoutConexionMs,
    });
    this.sockets.add(ws);

    return new Promise<void>((resolveHandshake) => {
      let autenticado = false;
      let handshakeResuelto = false;

      const finalizarHandshake = (): void => {
        if (!handshakeResuelto) {
          handshakeResuelto = true;
          resolveHandshake();
        }
      };

      const registrarFalloInicial = (motivo: string): void => {
        if (!autenticado && !handshakeResuelto) {
          metricas.registrarConexionFallida(motivo);
          finalizarHandshake();
        }
      };

      const temporizador = setTimeout(() => {
        if (!autenticado) {
          registrarFalloInicial(
            `Cliente ${indiceCliente + 1}: tiempo de espera agotado (${this.config.timeoutConexionMs} ms)`,
          );
          try {
            ws.terminate();
          } catch {
            // Ignora errores al forzar el cierre tras timeout.
          }
        }
      }, this.config.timeoutConexionMs);

      ws.on('open', () => {
        if (this.cierreIniciado) {
          clearTimeout(temporizador);
          ws.close();
          finalizarHandshake();
          return;
        }

        if (this.config.sinAuth) {
          clearTimeout(temporizador);
          autenticado = true;
          metricas.registrarConexionExitosa(indiceCliente);
          this.enviarSuscripciones(ws, indiceCliente, metricas);
          finalizarHandshake();
          return;
        }

        const msgAuth = this.protocolo.construirMensajeAuth(tokenAcceso);
        ws.send(msgAuth, (err) => {
          if (err && !autenticado && !handshakeResuelto) {
            clearTimeout(temporizador);
            registrarFalloInicial(
              `Cliente ${indiceCliente + 1}: error al enviar auth (${err.message})`,
            );
          }
        });
      });

      ws.on('message', (datos) => {
        const recibidoMs = Date.now();
        const texto = convertirDatosATexto(datos);
        const resultado = this.protocolo.procesarMensaje(texto);

        if (!autenticado && !this.config.sinAuth) {
          if (resultado.tipo === 'auth.ok') {
            clearTimeout(temporizador);
            autenticado = true;
            metricas.registrarConexionExitosa(indiceCliente);
            this.enviarSuscripciones(ws, indiceCliente, metricas);
            finalizarHandshake();
            return;
          }

          if (resultado.tipo === 'error') {
            clearTimeout(temporizador);
            const detalle =
              typeof resultado.datos?.message === 'string'
                ? resultado.datos.message
                : 'autenticación rechazada';
            const codigo =
              typeof resultado.datos?.code === 'string' ? resultado.datos.code : 'ERROR';
            registrarFalloInicial(`Cliente ${indiceCliente + 1}: ${codigo} (${detalle})`);
            try {
              ws.close();
            } catch {
              // Ignora errores al cerrar tras rechazo.
            }
            return;
          }
        }

        if (resultado.contabilizar && autenticado) {
          metricas.registrarMensaje(indiceCliente, resultado.enviadoMs, recibidoMs);
        }
      });

      ws.on('error', (err) => {
        clearTimeout(temporizador);
        registrarFalloInicial(`Cliente ${indiceCliente + 1}: ${err.message}`);
      });

      ws.on('close', (codigo) => {
        clearTimeout(temporizador);
        this.sockets.delete(ws);

        if (autenticado && !this.cierreIniciado) {
          metricas.registrarDesconexionInesperada(
            `Cliente ${indiceCliente + 1}: desconexión inesperada (código ${codigo})`,
          );
        } else if (!autenticado && !handshakeResuelto) {
          registrarFalloInicial(
            `Cliente ${indiceCliente + 1}: conexión cerrada antes de auth.ok (código ${codigo})`,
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

    const tokenAcceso = await this.obtenerTokenParaCarga();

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
        promesasConexion.push(this.abrirCliente(i, tokenAcceso, metricas));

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
      tokenConfigurado: Boolean(tokenAcceso),
    });
  }
}
