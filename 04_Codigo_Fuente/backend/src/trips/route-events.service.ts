import { Injectable } from '@nestjs/common';
import { WebSocket } from 'ws';
import { AppWsGateway } from '../ws/ws.gateway';

@Injectable()
export class RouteEvents {
  private readonly rooms = new Map<string, Set<WebSocket>>();
  private readonly subscriptions = new Map<WebSocket, Set<string>>();

  constructor(private readonly gateway: AppWsGateway) {}

  subscribe(client: WebSocket, routeId: string): boolean {
    let routes = this.subscriptions.get(client);
    if (!routes) {
      routes = new Set();
      this.subscriptions.set(client, routes);
    }
    if (routes.has(routeId)) return true;
    if (routes.size >= 10) return false;
    routes.add(routeId);
    let room = this.rooms.get(routeId);
    if (!room) {
      room = new Set();
      this.rooms.set(routeId, room);
    }
    room.add(client);
    return true;
  }

  unsubscribe(client: WebSocket, routeId: string): void {
    const routes = this.subscriptions.get(client);
    routes?.delete(routeId);
    if (routes?.size === 0) this.subscriptions.delete(client);
    const room = this.rooms.get(routeId);
    room?.delete(client);
    if (room?.size === 0) this.rooms.delete(routeId);
  }

  disconnect(client: WebSocket): void {
    for (const routeId of this.subscriptions.get(client) ?? []) {
      this.unsubscribe(client, routeId);
    }
  }

  publish(
    routeId: string,
    type: 'trip.started' | 'trip.ended' | 'bus.position.updated',
    data: object,
  ): void {
    const frame = JSON.stringify({ type, data });
    for (const client of this.rooms.get(routeId) ?? []) {
      if (
        client.readyState !== WebSocket.OPEN ||
        !this.gateway.getClientContext(client)
      )
        continue;
      if (client.bufferedAmount > 64 * 1024) {
        this.disconnect(client);
        client.terminate();
        continue;
      }
      client.send(frame, (error) => {
        if (error) client.terminate();
      });
    }
  }
}
