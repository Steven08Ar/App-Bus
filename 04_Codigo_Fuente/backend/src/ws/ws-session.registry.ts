import { Injectable } from '@nestjs/common';
import { WebSocket } from 'ws';

@Injectable()
export class WsSessionRegistry {
  private readonly socketsByUser = new Map<string, Set<WebSocket>>();

  register(userId: string, socket: WebSocket): void {
    let set = this.socketsByUser.get(userId);
    if (!set) {
      set = new Set<WebSocket>();
      this.socketsByUser.set(userId, set);
    }
    set.add(socket);
  }

  unregister(userId: string, socket: WebSocket): void {
    const set = this.socketsByUser.get(userId);
    if (!set) {
      return;
    }
    set.delete(socket);
    if (set.size === 0) {
      this.socketsByUser.delete(userId);
    }
  }

  disconnectUser(userId: string, reason = 'Sesión finalizada'): number {
    const set = this.socketsByUser.get(userId);
    if (!set) {
      return 0;
    }

    this.socketsByUser.delete(userId);
    let closedCount = 0;

    for (const socket of set) {
      if (
        socket.readyState === WebSocket.OPEN ||
        socket.readyState === WebSocket.CONNECTING
      ) {
        if (socket.readyState === WebSocket.OPEN) {
          socket.send(
            JSON.stringify({
              type: 'error',
              data: {
                code: 'UNAUTHORIZED',
                message: reason,
              },
            }),
          );
        }
        socket.close(4001, 'Unauthorized');
        closedCount++;
      }
    }

    return closedCount;
  }

  getActiveSocketCount(userId: string): number {
    return this.socketsByUser.get(userId)?.size ?? 0;
  }
}
