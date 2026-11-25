import { IncomingMessage } from 'node:http';
import { Logger } from '@nestjs/common';
import {
  ConnectedSocket,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
} from '@nestjs/websockets';
import { WebSocket } from 'ws';
import { AccessTokenService } from '../auth/access-token.service';
import { Role } from '../auth/auth.types';

export interface WsClientContext {
  userId: string;
  role: Role;
}

export interface WsMessage<T = unknown> {
  type: string;
  data: T;
}

@WebSocketGateway({ path: '/ws' })
export class AppWsGateway implements OnGatewayConnection, OnGatewayDisconnect {
  private readonly logger = new Logger(AppWsGateway.name);
  private readonly clients = new Map<WebSocket, WsClientContext>();

  constructor(private readonly accessTokenService: AccessTokenService) {}

  async handleConnection(
    client: WebSocket,
    request: IncomingMessage,
  ): Promise<void> {
    const token = this.extractToken(request);
    if (!token) {
      client.close(4401, 'Unauthorized');
      return;
    }

    try {
      const payload = await this.accessTokenService.verifyToken(token);
      if (client.readyState !== WebSocket.OPEN) {
        return;
      }

      const context: WsClientContext = {
        userId: payload.sub,
        role: payload.role,
      };
      this.clients.set(client, context);

      const hello: WsMessage<WsClientContext> = {
        type: 'hello',
        data: context,
      };
      client.send(JSON.stringify(hello));
    } catch {
      this.logger.warn(
        'Conexión WebSocket rechazada por token inválido o usuario inactivo',
      );
      client.close(4401, 'Unauthorized');
    }
  }

  handleDisconnect(client: WebSocket): void {
    this.clients.delete(client);
  }

  @SubscribeMessage('ping')
  handlePing(
    @ConnectedSocket() client: WebSocket,
  ): WsMessage<{ timestamp: string }> | undefined {
    const context = this.clients.get(client);
    if (!context) {
      client.close(4401, 'Unauthorized');
      return undefined;
    }

    return {
      type: 'pong',
      data: {
        timestamp: new Date().toISOString(),
      },
    };
  }

  getClientContext(client: WebSocket): WsClientContext | undefined {
    return this.clients.get(client);
  }

  private extractToken(request: IncomingMessage): string | null {
    const authHeader = request.headers.authorization;
    if (typeof authHeader === 'string') {
      const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
      if (match?.[1]) {
        return match[1].trim();
      }
    }

    if (request.url) {
      try {
        const parsedUrl = new URL(request.url, 'http://localhost');
        const tokenParam = parsedUrl.searchParams.get('token');
        if (tokenParam && tokenParam.trim().length > 0) {
          return tokenParam.trim();
        }
      } catch {
        return null;
      }
    }

    return null;
  }
}
