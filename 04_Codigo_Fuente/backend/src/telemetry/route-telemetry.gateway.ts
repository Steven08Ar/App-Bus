import type { IncomingMessage } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import {
  HttpException,
  Logger,
  ValidationPipe,
  type Type,
} from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  type OnGatewayConnection,
  type OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
} from '@nestjs/websockets';
import { WebSocket } from 'ws';
import { RouteEvents } from '../trips/route-events.service';
import { TripsService } from '../trips/trips.service';
import {
  AppWsGateway,
  WS_AUTH_TIMEOUT_MS,
  WS_CLOSE_UNAUTHORIZED,
  type WsClientContext,
} from '../ws/ws.gateway';
import { RouteRoomDto, WsPositionDto } from './telemetry.dto';
import { TelemetryService } from './telemetry.service';

function error(
  code:
    | 'UNAUTHORIZED'
    | 'FORBIDDEN'
    | 'VALIDATION_ERROR'
    | 'CONFLICT'
    | 'RATE_LIMITED',
  message: string,
) {
  return { type: 'error', data: { code, message } };
}

@WebSocketGateway({ path: '/ws' })
export class RouteTelemetryGateway
  implements OnGatewayConnection, OnGatewayDisconnect
{
  private readonly logger = new Logger(RouteTelemetryGateway.name);
  private readonly nativeConnections = new WeakSet<WebSocket>();
  private readonly pendingAuth = new WeakMap<
    WebSocket,
    Promise<WsClientContext | undefined>
  >();
  private readonly positionMessages = new WeakMap<WebSocket, number[]>();
  private readonly validation = new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  });

  constructor(
    private readonly auth: AppWsGateway,
    private readonly events: RouteEvents,
    private readonly trips: TripsService,
    private readonly telemetry: TelemetryService,
  ) {}

  handleConnection(client: WebSocket, request: IncomingMessage): void {
    if (request.headers.authorization) this.nativeConnections.add(client);
  }

  handleDisconnect(client: WebSocket): void {
    this.events.disconnect(client);
  }

  @SubscribeMessage('route.subscribe')
  async subscribe(
    @ConnectedSocket() client: WebSocket,
    @MessageBody() data: unknown,
  ) {
    if (!(await this.clientContext(client))) return this.unauthorized(client);
    try {
      const { routeId } = await this.validate(RouteRoomDto, data);
      if (client.readyState !== WebSocket.OPEN) return;
      const id = routeId.toLowerCase();
      if (!this.events.subscribe(client, id))
        return error('CONFLICT', 'Máximo 10 rutas por conexión');
      return {
        type: 'route.subscribed',
        data: {
          routeId: id,
          activeTripsCount: await this.trips.countActive(id),
        },
      };
    } catch (cause) {
      return this.failure(cause);
    }
  }

  @SubscribeMessage('route.unsubscribe')
  async unsubscribe(
    @ConnectedSocket() client: WebSocket,
    @MessageBody() data: unknown,
  ) {
    if (!(await this.clientContext(client))) return this.unauthorized(client);
    try {
      const { routeId } = await this.validate(RouteRoomDto, data);
      const id = routeId.toLowerCase();
      this.events.unsubscribe(client, id);
      return { type: 'route.unsubscribed', data: { routeId: id } };
    } catch (cause) {
      return this.failure(cause);
    }
  }

  @SubscribeMessage('bus.position')
  async sendPosition(
    @ConnectedSocket() client: WebSocket,
    @MessageBody() data: unknown,
  ) {
    const user = await this.clientContext(client);
    if (!user) return this.unauthorized(client);
    if (user.role !== 'BUS')
      return error('FORBIDDEN', 'Se requiere el rol BUS');
    const now = performance.now();
    const recent = (this.positionMessages.get(client) ?? []).filter(
      (time) => now - time < 1000,
    );
    if (recent.length >= 2)
      return error('RATE_LIMITED', 'Máximo 2 posiciones por segundo');
    this.positionMessages.set(client, [...recent, now]);
    try {
      const { tripId, ...position } = await this.validate(WsPositionDto, data);
      const ack = await this.telemetry.addOne(tripId, user.userId, position);
      return {
        type: 'bus.position.ack',
        data: {
          tripId: ack.tripId,
          clientPointId: position.clientPointId ?? null,
          recordedAt: position.recordedAt,
          accepted: ack.accepted,
          duplicate: ack.duplicate,
        },
      };
    } catch (cause) {
      return this.failure(cause);
    }
  }

  private async validate<T>(metatype: Type<T>, data: unknown): Promise<T> {
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new HttpException('Datos inválidos', 400);
    }
    return (await this.validation.transform(data, {
      type: 'body',
      metatype,
    })) as T;
  }

  private async clientContext(
    client: WebSocket,
  ): Promise<WsClientContext | undefined> {
    if (client.readyState !== WebSocket.OPEN) return undefined;
    const context = this.auth.getClientContext(client);
    if (context || !this.nativeConnections.has(client)) return context;
    let pending = this.pendingAuth.get(client);
    if (!pending) {
      pending = this.waitForNativeAuth(client);
      this.pendingAuth.set(client, pending);
    }
    return pending;
  }

  private async waitForNativeAuth(
    client: WebSocket,
  ): Promise<WsClientContext | undefined> {
    const expiresAt = performance.now() + WS_AUTH_TIMEOUT_MS;
    // El handshake ya terminó, pero la verificación del token puede seguir en curso.
    while (
      client.readyState === WebSocket.OPEN &&
      performance.now() < expiresAt
    ) {
      const context = this.auth.getClientContext(client);
      if (context) return context;
      await delay(10, undefined, { ref: false });
    }
  }

  private unauthorized(client: WebSocket): void {
    if (client.readyState === WebSocket.OPEN) {
      client.send(
        JSON.stringify(
          error('UNAUTHORIZED', 'Se requiere autenticar la conexión'),
        ),
      );
      client.close(WS_CLOSE_UNAUTHORIZED, 'Unauthorized');
    }
  }

  private failure(cause: unknown) {
    if (cause instanceof HttpException) {
      switch (cause.getStatus()) {
        case 403:
          return error('FORBIDDEN', cause.message);
        case 409:
          return error('CONFLICT', cause.message);
        default:
          return error('VALIDATION_ERROR', cause.message);
      }
    }
    this.logger.error('Falló el procesamiento de un mensaje de telemetría');
    return error('CONFLICT', 'No fue posible procesar el mensaje');
  }
}
