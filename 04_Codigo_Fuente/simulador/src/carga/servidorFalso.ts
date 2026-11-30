import { randomUUID } from 'node:crypto';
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
  emailEsperado?: string;
  passwordEsperada?: string;
  exigirAuth?: boolean;
  ttlTokenSegundos?: number;
  invalidarAccessAnteriorAlRefrescar?: boolean;
  permitirViajeImplicitoEnWs?: boolean;
  activarSimuladorInterno?: boolean;
  intervaloSimuladorMs?: number;
  cantidadBuses?: number;
  rutaDatos?: string;
}

interface RegistroViajeFalso {
  id: string;
  busId: string;
  routeId: string;
  status: 'EN_CURSO' | 'FINALIZADO' | 'CANCELADO';
  startedAt: string;
  endedAt?: string;
  clientPointIds: Set<string>;
}

interface EstadoClienteWs {
  autenticado: boolean;
  rutasSuscritas: Set<string>;
  temporizadorAuth: NodeJS.Timeout | null;
}

interface ParadaAdminFalsa {
  id: string;
  code: string;
  name: string;
  addressHint: string | null;
  location: { lat: number; lng: number };
  isActive: boolean;
}

interface RutaAdminFalsa {
  id: string;
  code: string;
  name: string;
  description: string | null;
  colorHex: string;
  geometry: { type: string; coordinates: unknown[] };
  isActive: boolean;
  stops: Array<{ stopId: string; sequence: number; estimatedOffsetSeconds: number }>;
}

interface UsuarioAdminFalso {
  id: string;
  name: string;
  email: string;
  password: string;
  role: 'USUARIO' | 'BUS' | 'ADMIN';
  isActive: boolean;
}

interface BusAdminFalso {
  id: string;
  code: string;
  plate: string;
  capacity: number;
  assignedOperatorUserId: string | null;
  isActive: boolean;
}

class AdaptadorDifusionWs implements AdaptadorTransporte {
  public readonly nombre = 'difusion-ws-falsa';
  private readonly alEmitir: (evento: EventoPosicion) => void;

  constructor(alEmitir: (evento: EventoPosicion) => void) {
    this.alEmitir = alEmitir;
  }

  async conectar(): Promise<void> {
    // Sin conexión saliente.
  }

  async enviarPosicion(evento: EventoPosicion): Promise<void> {
    this.alEmitir(evento);
  }

  async desconectar(): Promise<void> {
    // Sin conexión saliente.
  }
}

function leerCuerpoJson(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const fragmentos: Buffer[] = [];
    req.on('data', (chunk: Buffer) => fragmentos.push(chunk));
    req.on('end', () => {
      const texto = Buffer.concat(fragmentos).toString('utf8').trim();
      if (!texto) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(texto) as Record<string, unknown>);
      } catch {
        reject(new Error('JSON inválido en cuerpo HTTP.'));
      }
    });
    req.on('error', reject);
  });
}

function responderJson(res: http.ServerResponse, statusCode: number, cuerpo: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(cuerpo));
}

function extraerBearer(cabecera?: string): string | null {
  if (!cabecera) {
    return null;
  }
  const match = /^Bearer\s+(.+)$/i.exec(cabecera.trim());
  return match ? match[1] : null;
}

/**
 * Servidor HTTP + WebSocket falso exclusivamente para pruebas locales del simulador
 * y cliente de carga conforme al contrato de 02_Documentacion/API.md.
 */
export class ServidorWsFalso {
  private readonly puertoSolicitado: number;
  private readonly host: string;
  private readonly ruta: string;
  private readonly tokenRequerido: string;
  private readonly emailEsperado?: string;
  private readonly passwordEsperada?: string;
  private readonly exigirAuth: boolean;
  private readonly ttlTokenSegundos: number;
  private readonly invalidarAccessAnteriorAlRefrescar: boolean;
  private readonly permitirViajeImplicitoEnWs: boolean;
  private readonly activarSimuladorInterno: boolean;
  private readonly intervaloSimuladorMs: number;
  private readonly cantidadBuses: number;
  private readonly rutaDatos: string;

  private servidorHttp: http.Server | null = null;
  private wss: WebSocketServer | null = null;
  private temporizadorSimulador: NodeJS.Timeout | null = null;
  private puertoReal: number | null = null;
  private secuenciaToken = 0;

  private readonly accessTokensActivos = new Map<string, number>();
  private readonly refreshTokensValidos = new Set<string>();
  private readonly viajes = new Map<string, RegistroViajeFalso>();
  /** Cuántas veces se aceptó un consentimiento (para comprobarlo en pruebas). */
  public consentimientosAceptados = 0;
  private readonly viajesInternosPorBus = new Map<string, string>();
  private readonly estadosWs = new Map<WebSocket, EstadoClienteWs>();
  public readonly paradasAdmin = new Map<string, ParadaAdminFalsa>();
  public readonly rutasAdmin = new Map<string, RutaAdminFalsa>();
  public readonly usuariosAdmin = new Map<string, UsuarioAdminFalso>();
  public readonly busesAdmin = new Map<string, BusAdminFalso>();

  public loginsRecibidos = 0;
  public refrescosRecibidos = 0;
  public authWsExitosos = 0;
  public authRefreshWsRecibidos = 0;
  public posicionesHttpRecibidas: Array<Record<string, unknown>> = [];
  public lotesRecibidos: Array<{ tripId: string; cantidad: number }> = [];
  public posicionesWsRecibidas: Array<Record<string, unknown>> = [];
  public mensajesRecibidosExternos = 0;

  constructor(opciones: OpcionesServidorWsFalso = {}) {
    this.puertoSolicitado = opciones.puerto ?? 3000;
    this.host = opciones.host ?? '127.0.0.1';
    const rutaCruda = opciones.ruta ?? '/ws';
    this.ruta = rutaCruda.startsWith('/') ? rutaCruda : `/${rutaCruda}`;
    this.tokenRequerido = opciones.tokenRequerido ?? '';
    this.emailEsperado = opciones.emailEsperado;
    this.passwordEsperada = opciones.passwordEsperada;
    this.exigirAuth =
      opciones.exigirAuth ??
      Boolean(this.tokenRequerido || this.emailEsperado || this.passwordEsperada);
    this.ttlTokenSegundos = opciones.ttlTokenSegundos ?? 900;
    this.invalidarAccessAnteriorAlRefrescar =
      opciones.invalidarAccessAnteriorAlRefrescar ?? false;
    this.permitirViajeImplicitoEnWs = opciones.permitirViajeImplicitoEnWs ?? false;
    this.activarSimuladorInterno = opciones.activarSimuladorInterno ?? true;
    this.intervaloSimuladorMs = opciones.intervaloSimuladorMs ?? 3000;
    this.cantidadBuses = opciones.cantidadBuses ?? 3;
    this.rutaDatos = opciones.rutaDatos ?? path.resolve(__dirname, '../../datos');
  }

  public obtenerUrl(): string {
    if (this.puertoReal === null) {
      throw new Error('El servidor WebSocket falso aún no ha sido iniciado.');
    }
    return `ws://${this.host}:${this.puertoReal}${this.ruta}`;
  }

  public obtenerUrlHttp(): string {
    if (this.puertoReal === null) {
      throw new Error('El servidor falso aún no ha sido iniciado.');
    }
    return `http://${this.host}:${this.puertoReal}`;
  }

  public obtenerClientesConectados(): number {
    return this.wss ? this.wss.clients.size : 0;
  }

  public obtenerViajes(): RegistroViajeFalso[] {
    return Array.from(this.viajes.values());
  }

  private emitirParTokens(): {
    accessToken: string;
    refreshToken: string;
    expiresIn: number;
  } {
    this.secuenciaToken += 1;
    const accessToken = `jwt-falso-${this.secuenciaToken}`;
    const refreshToken = `refresh-falso-${this.secuenciaToken}`;
    const expiraMs = Date.now() + this.ttlTokenSegundos * 1000;
    this.accessTokensActivos.set(accessToken, expiraMs);
    this.refreshTokensValidos.add(refreshToken);
    return {
      accessToken,
      refreshToken,
      expiresIn: this.ttlTokenSegundos,
    };
  }

  private esTokenValido(token: string | null): boolean {
    if (!this.exigirAuth) {
      return true;
    }
    if (!token) {
      return false;
    }
    if (this.tokenRequerido && token === this.tokenRequerido) {
      return true;
    }
    const expiraMs = this.accessTokensActivos.get(token);
    return expiraMs !== undefined && Date.now() < expiraMs;
  }

  public invalidarAccessTokensActivos(): void {
    this.accessTokensActivos.clear();
  }

  public difundirJsonARuta(routeId: string, tipo: string, data: unknown, excluir?: WebSocket): void {
    if (!this.wss) {
      return;
    }
    const carga = JSON.stringify({ type: tipo, data });
    for (const cliente of this.wss.clients) {
      if (cliente === excluir || cliente.readyState !== WebSocket.OPEN) {
        continue;
      }
      const estado = this.estadosWs.get(cliente);
      if (!estado || !estado.autenticado) {
        continue;
      }
      if (estado.rutasSuscritas.size === 0 || estado.rutasSuscritas.has(routeId)) {
        cliente.send(carga);
      }
    }
  }

  private registrarPuntoYDifundir(
    trip: RegistroViajeFalso,
    punto: Record<string, unknown>,
    excluir?: WebSocket,
  ): boolean {
    const clientPointId =
      typeof punto.clientPointId === 'string' && punto.clientPointId
        ? punto.clientPointId
        : randomUUID();
    const duplicado = trip.clientPointIds.has(clientPointId);
    trip.clientPointIds.add(clientPointId);

    const lat = Number(punto.lat);
    const lng = Number(punto.lng);
    const speedMps = typeof punto.speedMps === 'number' ? punto.speedMps : 0;
    const headingDeg = typeof punto.headingDeg === 'number' ? punto.headingDeg : 0;
    const recordedAt =
      typeof punto.recordedAt === 'string' ? punto.recordedAt : new Date().toISOString();

    this.difundirJsonARuta(
      trip.routeId,
      'bus.position.updated',
      {
        tripId: trip.id,
        busId: trip.busId,
        busCode: 'BUS-TEST',
        routeId: trip.routeId,
        position: { lat, lng },
        snappedPosition: { lat, lng },
        routeProgress: 0.25,
        speedMps,
        headingDeg,
        offRoute: false,
        lastPositionAt: recordedAt,
      },
      excluir,
    );

    return duplicado;
  }

  private async manejarPeticionHttp(
    req: http.IncomingMessage,
    res: http.ServerResponse,
  ): Promise<void> {
    const urlSinQuery = (req.url ?? '/').split('?')[0];
    const metodo = (req.method ?? 'GET').toUpperCase();

    if (metodo === 'POST' && urlSinQuery === '/api/v1/auth/login') {
      const cuerpo = await leerCuerpoJson(req);
      const email = typeof cuerpo.email === 'string' ? cuerpo.email.trim().toLowerCase() : '';
      const password = typeof cuerpo.password === 'string' ? cuerpo.password : '';

      const usuarioRegistrado = Array.from(this.usuariosAdmin.values()).find(
        (u) => u.email.toLowerCase() === email,
      );

      if (usuarioRegistrado) {
        if (!usuarioRegistrado.isActive) {
          responderJson(res, 403, {
            statusCode: 403,
            error: 'Forbidden',
            message: 'Usuario inactivo',
          });
          return;
        }
        if (usuarioRegistrado.password !== password) {
          responderJson(res, 401, {
            statusCode: 401,
            error: 'Unauthorized',
            message: 'Credenciales inválidas',
          });
          return;
        }

        this.loginsRecibidos += 1;
        const par = this.emitirParTokens();
        responderJson(res, 200, {
          ...par,
          user: {
            id: usuarioRegistrado.id,
            name: usuarioRegistrado.name,
            email: usuarioRegistrado.email,
            role: usuarioRegistrado.role,
            isActive: usuarioRegistrado.isActive,
          },
        });
        return;
      }

      if (
        (this.emailEsperado && email !== this.emailEsperado.toLowerCase()) ||
        (this.passwordEsperada && password !== this.passwordEsperada)
      ) {
        responderJson(res, 401, {
          statusCode: 401,
          error: 'Unauthorized',
          message: 'Credenciales inválidas',
        });
        return;
      }

      this.loginsRecibidos += 1;
      const par = this.emitirParTokens();
      responderJson(res, 200, {
        ...par,
        user: {
          id: '11111111-1111-4111-8111-111111111111',
          name: 'Operador Simulado',
          email: email || 'bus.prueba@universidad.invalid',
          role: 'BUS',
          isActive: true,
        },
      });
      return;
    }

    if (metodo === 'POST' && urlSinQuery === '/api/v1/auth/refresh') {
      const cuerpo = await leerCuerpoJson(req);
      const refreshToken = typeof cuerpo.refreshToken === 'string' ? cuerpo.refreshToken : '';

      if (!refreshToken || !this.refreshTokensValidos.has(refreshToken)) {
        responderJson(res, 401, {
          statusCode: 401,
          error: 'Unauthorized',
          message: 'Refresh token inválido o revocado',
        });
        return;
      }

      this.refreshTokensValidos.delete(refreshToken);
      if (this.invalidarAccessAnteriorAlRefrescar) {
        this.accessTokensActivos.clear();
      }
      this.refrescosRecibidos += 1;
      responderJson(res, 200, this.emitirParTokens());
      return;
    }

    const token = extraerBearer(req.headers.authorization);
    if (!this.esTokenValido(token)) {
      responderJson(res, 401, {
        statusCode: 401,
        error: 'Unauthorized',
        message: 'Token ausente o expirado',
      });
      return;
    }

    if (metodo === 'POST' && urlSinQuery === '/api/v1/me/consents') {
      const cuerpo = await leerCuerpoJson(req);
      if (cuerpo.consentType !== 'BUS_LOCATION' && cuerpo.consentType !== 'PRIVACY_POLICY') {
        responderJson(res, 400, {
          statusCode: 400,
          error: 'Bad Request',
          message: 'consentType inválido',
        });
        return;
      }
      this.consentimientosAceptados += 1;
      responderJson(res, 201, {
        id: randomUUID(),
        consentType: cuerpo.consentType,
        version: typeof cuerpo.version === 'string' ? cuerpo.version : '',
        acceptedAt: new Date().toISOString(),
        revokedAt: null,
      });
      return;
    }

    if (metodo === 'POST' && urlSinQuery === '/api/v1/trips/start') {
      const cuerpo = await leerCuerpoJson(req);
      const busId = typeof cuerpo.busId === 'string' ? cuerpo.busId : '';
      const routeId = typeof cuerpo.routeId === 'string' ? cuerpo.routeId : '';
      if (!busId || !routeId) {
        responderJson(res, 400, {
          statusCode: 400,
          error: 'Bad Request',
          message: 'busId y routeId son obligatorios',
        });
        return;
      }

      const trip: RegistroViajeFalso = {
        id: randomUUID(),
        busId,
        routeId,
        status: 'EN_CURSO',
        startedAt: new Date().toISOString(),
        clientPointIds: new Set(),
      };
      this.viajes.set(trip.id, trip);

      this.difundirJsonARuta(routeId, 'trip.started', {
        tripId: trip.id,
        busId: trip.busId,
        busCode: 'BUS-TEST',
        routeId: trip.routeId,
        startedAt: trip.startedAt,
      });

      responderJson(res, 201, {
        id: trip.id,
        busId: trip.busId,
        routeId: trip.routeId,
        status: trip.status,
        startedAt: trip.startedAt,
      });
      return;
    }

    const matchEnd = /^\/api\/v1\/trips\/([^/]+)\/end$/.exec(urlSinQuery);
    if (metodo === 'POST' && matchEnd) {
      const tripId = decodeURIComponent(matchEnd[1]);
      const trip = this.viajes.get(tripId);
      if (!trip) {
        responderJson(res, 404, {
          statusCode: 404,
          error: 'Not Found',
          message: 'Viaje no encontrado',
        });
        return;
      }
      if (trip.status !== 'EN_CURSO') {
        responderJson(res, 409, {
          statusCode: 409,
          error: 'Conflict',
          message: 'El viaje ya estaba cerrado',
        });
        return;
      }

      const cuerpo = await leerCuerpoJson(req);
      trip.status = cuerpo.status === 'CANCELADO' ? 'CANCELADO' : 'FINALIZADO';
      trip.endedAt = new Date().toISOString();

      this.difundirJsonARuta(trip.routeId, 'trip.ended', {
        tripId: trip.id,
        busId: trip.busId,
        routeId: trip.routeId,
        status: trip.status,
        endedAt: trip.endedAt,
      });

      responderJson(res, 200, {
        id: trip.id,
        busId: trip.busId,
        routeId: trip.routeId,
        status: trip.status,
        startedAt: trip.startedAt,
        endedAt: trip.endedAt,
      });
      return;
    }

    const matchBatch = /^\/api\/v1\/trips\/([^/]+)\/positions\/batch$/.exec(urlSinQuery);
    if (metodo === 'POST' && matchBatch) {
      const tripId = decodeURIComponent(matchBatch[1]);
      const trip = this.viajes.get(tripId);
      if (!trip || trip.status !== 'EN_CURSO') {
        responderJson(res, trip ? 409 : 404, {
          statusCode: trip ? 409 : 404,
          error: trip ? 'Conflict' : 'Not Found',
          message: 'Viaje no activo',
        });
        return;
      }

      const cuerpo = await leerCuerpoJson(req);
      const positions = Array.isArray(cuerpo.positions)
        ? (cuerpo.positions as Array<Record<string, unknown>>)
        : null;
      if (!positions || positions.length < 1 || positions.length > 200) {
        responderJson(res, 400, {
          statusCode: 400,
          error: 'Bad Request',
          message: 'positions debe contener entre 1 y 200 elementos',
        });
        return;
      }

      let acceptedCount = 0;
      let duplicateCount = 0;
      for (const punto of positions) {
        this.posicionesHttpRecibidas.push({ tripId, ...punto });
        const dup = this.registrarPuntoYDifundir(trip, punto);
        if (dup) duplicateCount += 1;
        else acceptedCount += 1;
      }
      this.lotesRecibidos.push({ tripId, cantidad: positions.length });

      responderJson(res, 200, {
        tripId,
        acceptedCount,
        duplicateCount,
        rejectedCount: 0,
        errors: [],
      });
      return;
    }

    const matchPos = /^\/api\/v1\/trips\/([^/]+)\/positions$/.exec(urlSinQuery);
    if (metodo === 'POST' && matchPos) {
      const tripId = decodeURIComponent(matchPos[1]);
      const trip = this.viajes.get(tripId);
      if (!trip || trip.status !== 'EN_CURSO') {
        responderJson(res, trip ? 409 : 404, {
          statusCode: trip ? 409 : 404,
          error: trip ? 'Conflict' : 'Not Found',
          message: 'Viaje no activo',
        });
        return;
      }

      const punto = await leerCuerpoJson(req);
      this.posicionesHttpRecibidas.push({ tripId, ...punto });
      const duplicate = this.registrarPuntoYDifundir(trip, punto);

      responderJson(res, 201, {
        accepted: true,
        duplicate,
        tripId,
        snappedPosition: { lat: Number(punto.lat), lng: Number(punto.lng) },
        routeProgress: 0.25,
        offRoute: false,
        serverReceivedAt: new Date().toISOString(),
      });
      return;
    }

    if (await this.manejarRutasAdminHttp(req, res, metodo, urlSinQuery)) {
      return;
    }

    responderJson(res, 404, {
      statusCode: 404,
      error: 'Not Found',
      message: `Ruta no encontrada: ${metodo} ${urlSinQuery}`,
    });
  }

  private obtenerPaginacion(urlCompleta: string): {
    page: number;
    limit: number;
    params: URLSearchParams;
  } {
    const parsed = new URL(urlCompleta, 'http://127.0.0.1');
    const page = Math.max(1, Number(parsed.searchParams.get('page') ?? '1') || 1);
    const limit = Math.min(100, Math.max(1, Number(parsed.searchParams.get('limit') ?? '20') || 20));
    return { page, limit, params: parsed.searchParams };
  }

  private async manejarRutasAdminHttp(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    metodo: string,
    urlSinQuery: string,
  ): Promise<boolean> {
    const { page, limit, params } = this.obtenerPaginacion(req.url ?? '/');

    if (metodo === 'GET' && urlSinQuery === '/api/v1/admin/stops') {
      const todos = Array.from(this.paradasAdmin.values());
      const inicio = (page - 1) * limit;
      responderJson(res, 200, {
        items: todos.slice(inicio, inicio + limit),
        total: todos.length,
        page,
        limit,
      });
      return true;
    }

    if (metodo === 'POST' && urlSinQuery === '/api/v1/admin/stops') {
      const cuerpo = await leerCuerpoJson(req);
      const code = typeof cuerpo.code === 'string' ? cuerpo.code.trim() : '';
      const name = typeof cuerpo.name === 'string' ? cuerpo.name.trim() : '';
      const location = cuerpo.location as { lat?: number; lng?: number } | undefined;

      if (!code || !name || typeof location?.lat !== 'number' || typeof location?.lng !== 'number') {
        responderJson(res, 400, {
          statusCode: 400,
          error: 'Bad Request',
          message: 'code, name y location { lat, lng } son obligatorios',
        });
        return true;
      }

      const duplicada = Array.from(this.paradasAdmin.values()).some(
        (s) => s.code.toUpperCase() === code.toUpperCase(),
      );
      if (duplicada) {
        responderJson(res, 409, {
          statusCode: 409,
          error: 'Conflict',
          message: `La parada con código ${code} ya existe`,
        });
        return true;
      }

      const parada: ParadaAdminFalsa = {
        id: randomUUID(),
        code,
        name,
        addressHint: typeof cuerpo.addressHint === 'string' ? cuerpo.addressHint : null,
        location: { lat: location.lat, lng: location.lng },
        isActive: cuerpo.isActive !== false,
      };
      this.paradasAdmin.set(parada.id, parada);
      responderJson(res, 201, parada);
      return true;
    }

    if (metodo === 'GET' && urlSinQuery === '/api/v1/admin/routes') {
      const todas = Array.from(this.rutasAdmin.values());
      const inicio = (page - 1) * limit;
      responderJson(res, 200, {
        items: todas.slice(inicio, inicio + limit),
        total: todas.length,
        page,
        limit,
      });
      return true;
    }

    if (metodo === 'POST' && urlSinQuery === '/api/v1/admin/routes') {
      const cuerpo = await leerCuerpoJson(req);
      const code = typeof cuerpo.code === 'string' ? cuerpo.code.trim() : '';
      const name = typeof cuerpo.name === 'string' ? cuerpo.name.trim() : '';
      const geometry = cuerpo.geometry as { type?: string; coordinates?: unknown[] } | undefined;

      if (
        !code ||
        !name ||
        geometry?.type !== 'LineString' ||
        !Array.isArray(geometry.coordinates) ||
        geometry.coordinates.length < 2
      ) {
        responderJson(res, 400, {
          statusCode: 400,
          error: 'Bad Request',
          message: 'code, name y geometry LineString son obligatorios',
        });
        return true;
      }

      const duplicada = Array.from(this.rutasAdmin.values()).some(
        (r) => r.code.toUpperCase() === code.toUpperCase(),
      );
      if (duplicada) {
        responderJson(res, 409, {
          statusCode: 409,
          error: 'Conflict',
          message: `La ruta con código ${code} ya existe`,
        });
        return true;
      }

      const ruta: RutaAdminFalsa = {
        id: randomUUID(),
        code,
        name,
        description: typeof cuerpo.description === 'string' ? cuerpo.description : null,
        colorHex: typeof cuerpo.colorHex === 'string' ? cuerpo.colorHex : '#0F766E',
        geometry: { type: 'LineString', coordinates: geometry.coordinates },
        isActive: cuerpo.isActive !== false,
        stops: [],
      };
      this.rutasAdmin.set(ruta.id, ruta);
      responderJson(res, 201, ruta);
      return true;
    }

    const matchRouteStops = /^\/api\/v1\/admin\/routes\/([^/]+)\/stops$/.exec(urlSinQuery);
    if (metodo === 'PUT' && matchRouteStops) {
      const routeId = decodeURIComponent(matchRouteStops[1]);
      const ruta = this.rutasAdmin.get(routeId);
      if (!ruta) {
        responderJson(res, 404, {
          statusCode: 404,
          error: 'Not Found',
          message: 'Ruta no encontrada',
        });
        return true;
      }

      const cuerpo = await leerCuerpoJson(req);
      const stops = Array.isArray(cuerpo.stops)
        ? (cuerpo.stops as Array<{
            stopId?: unknown;
            sequence?: unknown;
            estimatedOffsetSeconds?: unknown;
          }>)
        : null;

      if (!stops) {
        responderJson(res, 400, {
          statusCode: 400,
          error: 'Bad Request',
          message: 'stops debe ser un arreglo',
        });
        return true;
      }

      const normalizadas: Array<{
        stopId: string;
        sequence: number;
        estimatedOffsetSeconds: number;
      }> = [];

      for (let i = 0; i < stops.length; i += 1) {
        const item = stops[i];
        const stopId = typeof item.stopId === 'string' ? item.stopId : '';
        const sequence = Number(item.sequence);
        const estimatedOffsetSeconds = Number(item.estimatedOffsetSeconds ?? 0);

        if (!this.paradasAdmin.has(stopId) || sequence !== i + 1) {
          responderJson(res, 400, {
            statusCode: 400,
            error: 'Bad Request',
            message: 'Secuencia o stopId inválido',
          });
          return true;
        }
        normalizadas.push({ stopId, sequence, estimatedOffsetSeconds });
      }

      ruta.stops = normalizadas;
      responderJson(res, 200, { routeId, stops: normalizadas });
      return true;
    }

    if (metodo === 'GET' && urlSinQuery === '/api/v1/admin/users') {
      const roleFiltro = params.get('role');
      const todos = Array.from(this.usuariosAdmin.values())
        .filter((u) => !roleFiltro || u.role === roleFiltro)
        .map(({ password: _password, ...sinClave }) => sinClave);
      const inicio = (page - 1) * limit;
      responderJson(res, 200, {
        items: todos.slice(inicio, inicio + limit),
        total: todos.length,
        page,
        limit,
      });
      return true;
    }

    if (metodo === 'POST' && urlSinQuery === '/api/v1/admin/users') {
      const cuerpo = await leerCuerpoJson(req);
      const name = typeof cuerpo.name === 'string' ? cuerpo.name.trim() : '';
      const email = typeof cuerpo.email === 'string' ? cuerpo.email.trim().toLowerCase() : '';
      const password = typeof cuerpo.password === 'string' ? cuerpo.password : '';
      const role = cuerpo.role as 'USUARIO' | 'BUS' | 'ADMIN';

      if (!name || !email || password.length < 8 || !['USUARIO', 'BUS', 'ADMIN'].includes(role)) {
        responderJson(res, 400, {
          statusCode: 400,
          error: 'Bad Request',
          message: 'Datos inválidos al crear usuario',
        });
        return true;
      }

      const duplicado = Array.from(this.usuariosAdmin.values()).some(
        (u) => u.email.toLowerCase() === email,
      );
      if (duplicado) {
        responderJson(res, 409, {
          statusCode: 409,
          error: 'Conflict',
          message: `El correo ${email} ya existe`,
        });
        return true;
      }

      const usuario: UsuarioAdminFalso = {
        id: randomUUID(),
        name,
        email,
        password,
        role,
        isActive: cuerpo.isActive !== false,
      };
      this.usuariosAdmin.set(usuario.id, usuario);
      const { password: _password, ...respuesta } = usuario;
      responderJson(res, 201, respuesta);
      return true;
    }

    if (metodo === 'GET' && urlSinQuery === '/api/v1/admin/buses') {
      const todos = Array.from(this.busesAdmin.values());
      const inicio = (page - 1) * limit;
      responderJson(res, 200, {
        items: todos.slice(inicio, inicio + limit),
        total: todos.length,
        page,
        limit,
      });
      return true;
    }

    if (metodo === 'POST' && urlSinQuery === '/api/v1/admin/buses') {
      const cuerpo = await leerCuerpoJson(req);
      const code = typeof cuerpo.code === 'string' ? cuerpo.code.trim() : '';
      const plate = typeof cuerpo.plate === 'string' ? cuerpo.plate.trim().toUpperCase() : '';
      const capacity = Number(cuerpo.capacity ?? 40);
      const assignedOperatorUserId =
        typeof cuerpo.assignedOperatorUserId === 'string' ? cuerpo.assignedOperatorUserId : null;

      if (!code || !plate || !Number.isInteger(capacity) || capacity <= 0) {
        responderJson(res, 400, {
          statusCode: 400,
          error: 'Bad Request',
          message: 'code, plate y capacity son obligatorios',
        });
        return true;
      }

      const duplicado = Array.from(this.busesAdmin.values()).some(
        (b) => b.code.toUpperCase() === code.toUpperCase() || b.plate.toUpperCase() === plate,
      );
      if (duplicado) {
        responderJson(res, 409, {
          statusCode: 409,
          error: 'Conflict',
          message: 'Bus duplicado por código o placa',
        });
        return true;
      }

      if (assignedOperatorUserId) {
        const operador = this.usuariosAdmin.get(assignedOperatorUserId);
        if (!operador || operador.role !== 'BUS') {
          responderJson(res, 422, {
            statusCode: 422,
            error: 'Unprocessable Entity',
            message: 'El operador asignado debe tener rol BUS',
          });
          return true;
        }
      }

      const bus: BusAdminFalso = {
        id: randomUUID(),
        code,
        plate,
        capacity,
        assignedOperatorUserId,
        isActive: cuerpo.isActive !== false,
      };
      this.busesAdmin.set(bus.id, bus);
      responderJson(res, 201, bus);
      return true;
    }

    return false;
  }

  private manejarMensajeWs(emisor: WebSocket, raw: WebSocket.RawData): void {
    const estado = this.estadosWs.get(emisor);
    if (!estado) {
      return;
    }

    const texto = typeof raw === 'string' ? raw : raw.toString('utf8');
    let parseado: { type?: unknown; data?: Record<string, unknown> };
    try {
      parseado = JSON.parse(texto) as { type?: unknown; data?: Record<string, unknown> };
    } catch {
      return;
    }

    const tipo = typeof parseado.type === 'string' ? parseado.type : '';
    const data =
      typeof parseado.data === 'object' && parseado.data !== null ? parseado.data : {};

    if (!estado.autenticado) {
      if (tipo !== 'auth') {
        emisor.send(
          JSON.stringify({
            type: 'error',
            data: { code: 'UNAUTHORIZED', message: 'Se requiere autenticación auth primero.' },
          }),
        );
        emisor.close(4001);
        return;
      }

      const token = typeof data.accessToken === 'string' ? data.accessToken : null;
      if (!this.esTokenValido(token)) {
        emisor.send(
          JSON.stringify({
            type: 'error',
            data: { code: 'UNAUTHORIZED', message: 'Token inválido o expirado.' },
          }),
        );
        emisor.close(4001);
        return;
      }

      if (estado.temporizadorAuth) {
        clearTimeout(estado.temporizadorAuth);
        estado.temporizadorAuth = null;
      }
      estado.autenticado = true;
      this.authWsExitosos += 1;
      emisor.send(
        JSON.stringify({
          type: 'auth.ok',
          data: {
            userId: '11111111-1111-4111-8111-111111111111',
            role: 'USUARIO',
            serverTime: new Date().toISOString(),
          },
        }),
      );
      return;
    }

    if (tipo === 'auth.refresh') {
      const token = typeof data.accessToken === 'string' ? data.accessToken : null;
      if (!this.esTokenValido(token)) {
        emisor.send(
          JSON.stringify({
            type: 'error',
            data: { code: 'UNAUTHORIZED', message: 'Token de refresco inválido.' },
          }),
        );
        emisor.close(4001);
        return;
      }
      this.authRefreshWsRecibidos += 1;
      emisor.send(
        JSON.stringify({
          type: 'auth.ok',
          data: {
            userId: '11111111-1111-4111-8111-111111111111',
            role: 'BUS',
            serverTime: new Date().toISOString(),
          },
        }),
      );
      return;
    }

    if (tipo === 'route.subscribe') {
      const routeId = typeof data.routeId === 'string' ? data.routeId : '';
      if (!routeId) {
        emisor.send(
          JSON.stringify({
            type: 'error',
            data: { code: 'VALIDATION_ERROR', message: 'routeId es obligatorio' },
          }),
        );
        return;
      }
      if (estado.rutasSuscritas.size >= 10) {
        emisor.send(
          JSON.stringify({
            type: 'error',
            data: { code: 'FORBIDDEN', message: 'Máximo 10 salas por conexión' },
          }),
        );
        return;
      }
      estado.rutasSuscritas.add(routeId);
      emisor.send(
        JSON.stringify({
          type: 'route.subscribed',
          data: { routeId, activeTripsCount: this.viajes.size },
        }),
      );
      return;
    }

    if (tipo === 'route.unsubscribe') {
      const routeId = typeof data.routeId === 'string' ? data.routeId : '';
      estado.rutasSuscritas.delete(routeId);
      emisor.send(
        JSON.stringify({
          type: 'route.unsubscribed',
          data: { routeId },
        }),
      );
      return;
    }

    if (tipo === 'bus.position') {
      const tripId = typeof data.tripId === 'string' ? data.tripId : '';
      let trip = this.viajes.get(tripId);
      if (!trip && this.permitirViajeImplicitoEnWs && tripId) {
        trip = {
          id: tripId,
          busId: tripId,
          routeId: '00000000-0000-4000-8000-000000000101',
          status: 'EN_CURSO',
          startedAt: new Date().toISOString(),
          clientPointIds: new Set(),
        };
        this.viajes.set(tripId, trip);
      }

      if (!trip || trip.status !== 'EN_CURSO') {
        emisor.send(
          JSON.stringify({
            type: 'error',
            data: { code: 'CONFLICT', message: 'Viaje inexistente o finalizado' },
          }),
        );
        return;
      }

      this.mensajesRecibidosExternos += 1;
      this.posicionesWsRecibidas.push(data);
      const duplicate = this.registrarPuntoYDifundir(trip, data, emisor);

      emisor.send(
        JSON.stringify({
          type: 'bus.position.ack',
          data: {
            tripId,
            clientPointId: data.clientPointId ?? null,
            recordedAt: data.recordedAt ?? new Date().toISOString(),
            accepted: true,
            duplicate,
          },
        }),
      );
      return;
    }

    if (tipo === 'ping') {
      emisor.send(
        JSON.stringify({
          type: 'pong',
          data: {
            ts: typeof data.ts === 'number' ? data.ts : Date.now(),
            serverTime: new Date().toISOString(),
          },
        }),
      );
    }
  }

  public async iniciar(): Promise<string> {
    if (this.servidorHttp) {
      return this.obtenerUrl();
    }

    const wss = new WebSocketServer({ noServer: true });
    this.wss = wss;

    wss.on('connection', (ws, req) => {
      const tokenHeader = extraerBearer(req.headers.authorization);
      const yaAutenticado = Boolean(tokenHeader && this.esTokenValido(tokenHeader));

      const estado: EstadoClienteWs = {
        autenticado: yaAutenticado,
        rutasSuscritas: new Set(),
        temporizadorAuth: null,
      };
      this.estadosWs.set(ws, estado);

      if (yaAutenticado) {
        this.authWsExitosos += 1;
        ws.send(
          JSON.stringify({
            type: 'auth.ok',
            data: {
              userId: '11111111-1111-4111-8111-111111111111',
              role: 'BUS',
              serverTime: new Date().toISOString(),
            },
          }),
        );
      } else {
        estado.temporizadorAuth = setTimeout(() => {
          if (!estado.autenticado && ws.readyState === WebSocket.OPEN) {
            ws.send(
              JSON.stringify({
                type: 'error',
                data: { code: 'UNAUTHORIZED', message: 'Tiempo agotado esperando auth.' },
              }),
            );
            ws.close(4001);
          }
        }, 5000);
      }

      ws.on('message', (raw) => {
        this.manejarMensajeWs(ws, raw);
      });

      ws.on('close', () => {
        if (estado.temporizadorAuth) {
          clearTimeout(estado.temporizadorAuth);
          estado.temporizadorAuth = null;
        }
        this.estadosWs.delete(ws);
      });
    });

    const servidorHttp = http.createServer((req, res) => {
      void this.manejarPeticionHttp(req, res).catch((error: unknown) => {
        const msg = error instanceof Error ? error.message : String(error);
        responderJson(res, 400, {
          statusCode: 400,
          error: 'Bad Request',
          message: msg,
        });
      });
    });
    this.servidorHttp = servidorHttp;

    servidorHttp.on('upgrade', (req, socket, head) => {
      const rutaPeticion = (req.url ?? '/').split('?')[0];
      if (rutaPeticion !== this.ruta) {
        socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }

      const tokenHeader = extraerBearer(req.headers.authorization);
      if (tokenHeader !== null && !this.esTokenValido(tokenHeader)) {
        socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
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
      for (const bus of buses) {
        this.viajesInternosPorBus.set(bus.id, randomUUID());
      }

      const simulador = new SimuladorBuses({
        buses,
        rutas,
        adaptador: new AdaptadorDifusionWs((evento) => {
          const tripId = this.viajesInternosPorBus.get(evento.busId) ?? evento.busId;
          this.difundirJsonARuta(evento.rutaId, 'bus.position.updated', {
            tripId,
            busId: evento.busId,
            busCode: evento.placa,
            routeId: evento.rutaId,
            position: evento.posicion,
            snappedPosition: evento.posicion,
            routeProgress: evento.progresoRuta,
            speedMps: Number((evento.velocidadKmh / 3.6).toFixed(2)),
            headingDeg: evento.rumboGrados,
            offRoute: false,
            lastPositionAt: evento.timestamp,
          });
        }),
        intervaloMs: this.intervaloSimuladorMs,
      });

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

    for (const estado of this.estadosWs.values()) {
      if (estado.temporizadorAuth) {
        clearTimeout(estado.temporizadorAuth);
        estado.temporizadorAuth = null;
      }
    }
    this.estadosWs.clear();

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
