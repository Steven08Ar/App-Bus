import { IncomingMessage } from 'node:http';
import { Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
} from '@nestjs/websockets';
import { WebSocket } from 'ws';
import { AccessTokenService } from '../auth/access-token.service';
import { AuthenticatedUser, Role } from '../auth/auth.types';
import { parseCorsOrigins } from '../config/env.validation';
import { WsSessionRegistry } from './ws-session.registry';

export const WS_AUTH_TIMEOUT_MS = 5000;
export const WS_CLOSE_UNAUTHORIZED = 4001;

/** Parámetros de consulta con los que NUNCA se acepta un token (quedarían en registros). */
export const FORBIDDEN_QUERY_TOKEN_PARAMS = [
  'token',
  'accesstoken',
  'access_token',
] as const;

export interface WsClientContext {
  userId: string;
  role: Role;
  /** Caducidad del token de acceso usado (ms desde época Unix), si se conoce. */
  expiresAtMs?: number;
}

export interface WsMessage<T = unknown> {
  type: string;
  data: T;
}

export interface WsAuthPayload {
  accessToken?: unknown;
}

export interface WsPingPayload {
  ts?: unknown;
}

export interface WsAuthOkData {
  userId: string;
  role: Role;
  serverTime: string;
}

export interface WsPongData {
  ts: number;
  serverTime: string;
}

@WebSocketGateway({ path: '/ws' })
export class AppWsGateway implements OnGatewayConnection, OnGatewayDisconnect {
  private readonly logger = new Logger(AppWsGateway.name);
  private readonly clients = new Map<WebSocket, WsClientContext>();
  private readonly authTimers = new Map<
    WebSocket,
    ReturnType<typeof setTimeout>
  >();
  /** Cierra el socket cuando caduca su token de acceso si no lo renovó con auth.refresh. */
  private readonly expiryTimers = new Map<
    WebSocket,
    ReturnType<typeof setTimeout>
  >();
  /** Sockets con una autenticación en curso (evita autenticaciones simultáneas). */
  private readonly authenticating = new Set<WebSocket>();

  constructor(
    private readonly accessTokenService: AccessTokenService,
    private readonly sessionRegistry: WsSessionRegistry,
    @Optional() private readonly configService?: ConfigService,
  ) {}

  async handleConnection(
    client: WebSocket,
    request: IncomingMessage,
  ): Promise<void> {
    if (!this.isOriginAllowed(request)) {
      this.logger.warn('Conexión WebSocket rechazada por origen no permitido');
      this.rejectUnauthorized(client, 'Origen no permitido', 'FORBIDDEN');
      return;
    }

    if (this.hasQueryToken(request)) {
      this.logger.warn(
        'Conexión WebSocket rechazada por enviar token en la URL',
      );
      this.rejectUnauthorized(
        client,
        'No se permite enviar el token en la URL',
      );
      return;
    }

    const headerToken = this.extractBearerHeader(request);
    if (headerToken === '') {
      this.rejectUnauthorized(client, 'Cabecera Authorization inválida');
      return;
    }
    if (headerToken !== null) {
      await this.authenticateSocket(client, headerToken, true);
      return;
    }

    const timer = setTimeout(() => {
      this.authTimers.delete(client);
      if (!this.clients.has(client)) {
        this.logger.warn(
          'Conexión WebSocket cerrada por expiración del tiempo de autenticación',
        );
        this.rejectUnauthorized(client, 'Tiempo de autenticación agotado');
      }
    }, WS_AUTH_TIMEOUT_MS);
    timer.unref?.();
    this.authTimers.set(client, timer);
  }

  handleDisconnect(client: WebSocket): void {
    this.clearAuthTimer(client);
    this.clearExpiryTimer(client);
    this.authenticating.delete(client);
    const context = this.clients.get(client);
    if (context) {
      this.clients.delete(client);
      this.sessionRegistry.unregister(context.userId, client);
    }
  }

  @SubscribeMessage('auth')
  async handleAuth(
    @ConnectedSocket() client: WebSocket,
    @MessageBody() body: WsAuthPayload | undefined,
  ): Promise<WsMessage<WsAuthOkData> | undefined> {
    if (this.clients.has(client) || this.authenticating.has(client)) {
      // Un socket se autentica una sola vez; para renovar el token existe auth.refresh.
      this.sendError(
        client,
        'CONFLICT',
        'El socket ya está autenticado o autenticándose; usa auth.refresh',
      );
      return undefined;
    }

    this.clearAuthTimer(client);

    const token =
      typeof body?.accessToken === 'string' &&
      body.accessToken.trim().length > 0
        ? body.accessToken.trim()
        : null;

    if (!token) {
      this.rejectUnauthorized(client, 'Token de acceso requerido');
      return undefined;
    }

    const authOk = await this.authenticateSocket(client, token, false);
    return authOk ?? undefined;
  }

  @SubscribeMessage('auth.refresh')
  async handleAuthRefresh(
    @ConnectedSocket() client: WebSocket,
    @MessageBody() body: WsAuthPayload | undefined,
  ): Promise<WsMessage<WsAuthOkData> | undefined> {
    const existing = this.clients.get(client);
    if (!existing) {
      this.rejectUnauthorized(client, 'Socket no autenticado');
      return undefined;
    }

    const token =
      typeof body?.accessToken === 'string' &&
      body.accessToken.trim().length > 0
        ? body.accessToken.trim()
        : null;

    if (!token) {
      this.rejectUnauthorized(client, 'Token de acceso requerido');
      return undefined;
    }

    try {
      const user = await this.accessTokenService.verifyActiveUser(token);
      if (user.userId !== existing.userId) {
        this.rejectUnauthorized(
          client,
          'El token no corresponde al usuario de la sesión',
        );
        return undefined;
      }

      const updated = this.toContext(user);
      this.clients.set(client, updated);
      this.scheduleExpiry(client, updated);

      return {
        type: 'auth.ok',
        data: {
          userId: updated.userId,
          role: updated.role,
          serverTime: new Date().toISOString(),
        },
      };
    } catch {
      this.rejectUnauthorized(client, 'Token inválido o usuario inactivo');
      return undefined;
    }
  }

  @SubscribeMessage('ping')
  handlePing(
    @ConnectedSocket() client: WebSocket,
    @MessageBody() body: WsPingPayload | undefined,
  ): WsMessage<WsPongData> | undefined {
    const context = this.getClientContext(client);
    if (!context) {
      this.rejectUnauthorized(client, 'Socket no autenticado');
      return undefined;
    }

    const ts =
      typeof body?.ts === 'number' && Number.isFinite(body.ts)
        ? body.ts
        : Date.now();
    return {
      type: 'pong',
      data: {
        ts,
        serverTime: new Date().toISOString(),
      },
    };
  }

  /**
   * Contexto del socket solo si sigue autenticado y su token no ha caducado.
   * Los demás módulos deben usarlo antes de atender cualquier mensaje.
   */
  getClientContext(client: WebSocket): WsClientContext | undefined {
    const context = this.clients.get(client);
    if (!context) {
      return undefined;
    }
    if (
      context.expiresAtMs !== undefined &&
      Date.now() >= context.expiresAtMs
    ) {
      this.rejectUnauthorized(client, 'Token de acceso expirado');
      return undefined;
    }
    return context;
  }

  private async authenticateSocket(
    client: WebSocket,
    token: string,
    sendImmediately: boolean,
  ): Promise<WsMessage<WsAuthOkData> | null> {
    this.authenticating.add(client);
    try {
      const user = await this.accessTokenService.verifyActiveUser(token);
      if (client.readyState !== WebSocket.OPEN) {
        return null;
      }

      const previous = this.clients.get(client);
      if (previous && previous.userId !== user.userId) {
        // Un socket no puede cambiar de usuario.
        this.rejectUnauthorized(
          client,
          'El token no corresponde al usuario de la sesión',
        );
        return null;
      }

      const context = this.toContext(user);
      this.clients.set(client, context);
      this.sessionRegistry.register(user.userId, client);
      this.scheduleExpiry(client, context);

      const authOk: WsMessage<WsAuthOkData> = {
        type: 'auth.ok',
        data: {
          userId: context.userId,
          role: context.role,
          serverTime: new Date().toISOString(),
        },
      };

      if (sendImmediately) {
        client.send(JSON.stringify(authOk));
      }

      return authOk;
    } catch {
      this.logger.warn(
        'Conexión WebSocket rechazada por token inválido o usuario inactivo',
      );
      this.rejectUnauthorized(client, 'Token inválido o usuario inactivo');
      return null;
    } finally {
      this.authenticating.delete(client);
    }
  }

  private toContext(user: AuthenticatedUser): WsClientContext {
    return {
      userId: user.userId,
      role: user.role,
      expiresAtMs: user.tokenExpiresAt,
    };
  }

  private scheduleExpiry(client: WebSocket, context: WsClientContext): void {
    this.clearExpiryTimer(client);
    if (context.expiresAtMs === undefined) {
      return;
    }
    const delay = Math.max(0, context.expiresAtMs - Date.now());
    const timer = setTimeout(() => {
      this.expiryTimers.delete(client);
      this.logger.warn('Conexión WebSocket cerrada por token expirado');
      this.rejectUnauthorized(client, 'Token de acceso expirado');
    }, delay);
    timer.unref?.();
    this.expiryTimers.set(client, timer);
  }

  private sendError(client: WebSocket, code: string, message: string): void {
    if (client.readyState === WebSocket.OPEN) {
      client.send(JSON.stringify({ type: 'error', data: { code, message } }));
    }
  }

  private rejectUnauthorized(
    client: WebSocket,
    message: string,
    code: 'UNAUTHORIZED' | 'FORBIDDEN' = 'UNAUTHORIZED',
  ): void {
    this.clearAuthTimer(client);
    this.clearExpiryTimer(client);
    const existing = this.clients.get(client);
    if (existing) {
      this.clients.delete(client);
      this.sessionRegistry.unregister(existing.userId, client);
    }

    this.sendError(client, code, message);
    if (
      client.readyState === WebSocket.OPEN ||
      client.readyState === WebSocket.CONNECTING
    ) {
      client.close(WS_CLOSE_UNAUTHORIZED, 'Unauthorized');
    }
  }

  private clearAuthTimer(client: WebSocket): void {
    const timer = this.authTimers.get(client);
    if (timer) {
      clearTimeout(timer);
      this.authTimers.delete(client);
    }
  }

  private clearExpiryTimer(client: WebSocket): void {
    const timer = this.expiryTimers.get(client);
    if (timer) {
      clearTimeout(timer);
      this.expiryTimers.delete(client);
    }
  }

  /**
   * Protección contra secuestro de WebSocket entre sitios: si el navegador envía
   * Origin, debe estar en CORS_ORIGINS. Los clientes nativos no envían Origin.
   */
  private isOriginAllowed(request: IncomingMessage): boolean {
    const origin = request.headers?.origin;
    if (typeof origin !== 'string' || origin.length === 0) {
      return true;
    }
    const allowed = parseCorsOrigins(
      this.configService?.get<string>('CORS_ORIGINS'),
    );
    return allowed.includes('*') || allowed.includes(origin);
  }

  /** null: sin cabecera; '': cabecera presente pero mal formada; string: token. */
  private extractBearerHeader(request: IncomingMessage): string | null {
    const authHeader = request.headers.authorization;
    if (typeof authHeader !== 'string') {
      return null;
    }
    const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    return match?.[1] ? match[1].trim() : '';
  }

  private hasQueryToken(request: IncomingMessage): boolean {
    if (!request.url) {
      return false;
    }
    try {
      const parsedUrl = new URL(request.url, 'http://localhost');
      for (const key of parsedUrl.searchParams.keys()) {
        if (
          (FORBIDDEN_QUERY_TOKEN_PARAMS as readonly string[]).includes(
            key.toLowerCase(),
          )
        ) {
          return true;
        }
      }
      return false;
    } catch {
      // Ante una URL que no se puede interpretar, se rechaza por prudencia.
      return true;
    }
  }
}
