import { IncomingMessage } from 'node:http';
import { Logger } from '@nestjs/common';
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
import { Role } from '../auth/auth.types';
import { WsSessionRegistry } from './ws-session.registry';

export const WS_AUTH_TIMEOUT_MS = 5000;
export const WS_CLOSE_UNAUTHORIZED = 4001;

export interface WsClientContext {
  userId: string;
  role: Role;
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

  constructor(
    private readonly accessTokenService: AccessTokenService,
    private readonly sessionRegistry: WsSessionRegistry,
  ) {}

  async handleConnection(
    client: WebSocket,
    request: IncomingMessage,
  ): Promise<void> {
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

      const updated: WsClientContext = {
        userId: user.userId,
        role: user.role,
      };
      this.clients.set(client, updated);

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
    const context = this.clients.get(client);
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

  getClientContext(client: WebSocket): WsClientContext | undefined {
    return this.clients.get(client);
  }

  private async authenticateSocket(
    client: WebSocket,
    token: string,
    sendImmediately: boolean,
  ): Promise<WsMessage<WsAuthOkData> | null> {
    try {
      const user = await this.accessTokenService.verifyActiveUser(token);
      if (client.readyState !== WebSocket.OPEN) {
        return null;
      }

      const previous = this.clients.get(client);
      if (previous && previous.userId !== user.userId) {
        this.sessionRegistry.unregister(previous.userId, client);
      }

      const context: WsClientContext = {
        userId: user.userId,
        role: user.role,
      };
      this.clients.set(client, context);
      this.sessionRegistry.register(user.userId, client);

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
    }
  }

  private rejectUnauthorized(client: WebSocket, message: string): void {
    this.clearAuthTimer(client);
    const existing = this.clients.get(client);
    if (existing) {
      this.clients.delete(client);
      this.sessionRegistry.unregister(existing.userId, client);
    }

    if (client.readyState === WebSocket.OPEN) {
      client.send(
        JSON.stringify({
          type: 'error',
          data: {
            code: 'UNAUTHORIZED',
            message,
          },
        }),
      );
    }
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
      return parsedUrl.searchParams.has('token');
    } catch {
      return false;
    }
  }
}
