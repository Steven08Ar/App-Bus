import { IncomingMessage } from 'node:http';
import { UnauthorizedException } from '@nestjs/common';
import { WebSocket } from 'ws';
import { parseWsIncomingMessage } from '../app.setup';
import { AccessTokenService } from '../auth/access-token.service';
import {
  AppWsGateway,
  WS_AUTH_TIMEOUT_MS,
  WS_CLOSE_UNAUTHORIZED,
} from './ws.gateway';
import { WsSessionRegistry } from './ws-session.registry';

describe('AppWsGateway', () => {
  const createMockSocket = () => {
    const send = jest.fn();
    const close = jest.fn();
    const socket = {
      readyState: WebSocket.OPEN,
      send,
      close,
    } as unknown as WebSocket;
    return { socket, send, close };
  };

  afterEach(() => {
    jest.useRealTimers();
  });

  it('rechaza cualquier conexión con ?token= en la URL con código 4001', async () => {
    const verifyActiveUser = jest.fn();
    const registry = new WsSessionRegistry();
    const gateway = new AppWsGateway(
      { verifyActiveUser } as unknown as AccessTokenService,
      registry,
    );
    const { socket, send, close } = createMockSocket();

    await gateway.handleConnection(socket, {
      url: '/ws?token=jwt-en-url',
      headers: {},
    } as IncomingMessage);

    expect(verifyActiveUser).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledWith(WS_CLOSE_UNAUTHORIZED, 'Unauthorized');
    expect(send).toHaveBeenCalledWith(
      JSON.stringify({
        type: 'error',
        data: {
          code: 'UNAUTHORIZED',
          message: 'No se permite enviar el token en la URL',
        },
      }),
    );
  });

  it('autentica por cabecera Authorization: Bearer y envía auth.ok', async () => {
    const verifyActiveUser = jest.fn().mockResolvedValue({
      userId: '00000000-0000-4000-8000-000000000001',
      role: 'USUARIO',
      email: 'laura@ejemplo.edu.co',
      name: 'Laura Gómez',
    });
    const registry = new WsSessionRegistry();
    const gateway = new AppWsGateway(
      { verifyActiveUser } as unknown as AccessTokenService,
      registry,
    );
    const { socket, send, close } = createMockSocket();

    await gateway.handleConnection(socket, {
      url: '/ws',
      headers: { authorization: 'Bearer jwt-valido' },
    } as IncomingMessage);

    expect(verifyActiveUser).toHaveBeenCalledWith('jwt-valido');
    expect(close).not.toHaveBeenCalled();
    expect(
      registry.getActiveSocketCount('00000000-0000-4000-8000-000000000001'),
    ).toBe(1);

    const firstSentCalls = send.mock.calls as Array<[string]>;
    const payload = JSON.parse(firstSentCalls[0]?.[0] ?? '{}') as {
      type: string;
      data: { userId: string; role: string; serverTime: string };
    };
    expect(payload.type).toBe('auth.ok');
    expect(payload.data.userId).toBe('00000000-0000-4000-8000-000000000001');
    expect(payload.data.role).toBe('USUARIO');
    expect(typeof payload.data.serverTime).toBe('string');

    const pong = gateway.handlePing(socket, { ts: 12345 });
    expect(pong?.type).toBe('pong');
    expect(pong?.data.ts).toBe(12345);
    expect(typeof pong?.data.serverTime).toBe('string');
  });

  it('autentica navegador mediante primer mensaje auth dentro de 5 segundos', async () => {
    jest.useFakeTimers();
    const verifyActiveUser = jest.fn().mockResolvedValue({
      userId: 'u-web',
      role: 'ADMIN',
      email: 'admin@ejemplo.edu.co',
      name: 'Admin',
    });
    const registry = new WsSessionRegistry();
    const gateway = new AppWsGateway(
      { verifyActiveUser } as unknown as AccessTokenService,
      registry,
    );
    const { socket, close } = createMockSocket();

    await gateway.handleConnection(socket, {
      url: '/ws',
      headers: {},
    } as IncomingMessage);
    expect(close).not.toHaveBeenCalled();

    const authOk = await gateway.handleAuth(socket, { accessToken: 'jwt-web' });
    expect(authOk?.type).toBe('auth.ok');
    expect(authOk?.data.userId).toBe('u-web');
    expect(authOk?.data.role).toBe('ADMIN');

    jest.advanceTimersByTime(WS_AUTH_TIMEOUT_MS + 100);
    expect(close).not.toHaveBeenCalled();
  });

  it('cierra con código 4001 si no llega mensaje auth dentro de 5 segundos', async () => {
    jest.useFakeTimers();
    const registry = new WsSessionRegistry();
    const gateway = new AppWsGateway(
      {} as unknown as AccessTokenService,
      registry,
    );
    const { socket, send, close } = createMockSocket();

    await gateway.handleConnection(socket, {
      url: '/ws',
      headers: {},
    } as IncomingMessage);
    expect(close).not.toHaveBeenCalled();

    jest.advanceTimersByTime(WS_AUTH_TIMEOUT_MS);

    expect(send).toHaveBeenCalledWith(
      JSON.stringify({
        type: 'error',
        data: {
          code: 'UNAUTHORIZED',
          message: 'Tiempo de autenticación agotado',
        },
      }),
    );
    expect(close).toHaveBeenCalledWith(WS_CLOSE_UNAUTHORIZED, 'Unauthorized');
  });

  it('renueva el JWT en conexión abierta mediante auth.refresh', async () => {
    const verifyActiveUser = jest
      .fn()
      .mockResolvedValueOnce({
        userId: 'u-1',
        role: 'USUARIO',
        email: 'u@ejemplo.edu.co',
        name: 'U',
      })
      .mockResolvedValueOnce({
        userId: 'u-1',
        role: 'USUARIO',
        email: 'u@ejemplo.edu.co',
        name: 'U',
      });
    const registry = new WsSessionRegistry();
    const gateway = new AppWsGateway(
      { verifyActiveUser } as unknown as AccessTokenService,
      registry,
    );
    const { socket, close } = createMockSocket();

    await gateway.handleConnection(socket, {
      url: '/ws',
      headers: { authorization: 'Bearer token-1' },
    } as IncomingMessage);

    const refreshed = await gateway.handleAuthRefresh(socket, {
      accessToken: 'token-2',
    });
    expect(refreshed?.type).toBe('auth.ok');
    expect(close).not.toHaveBeenCalled();
  });

  it('cierra inmediatamente todos los sockets de un usuario con disconnectUser', async () => {
    const verifyActiveUser = jest.fn().mockResolvedValue({
      userId: 'u-revoke',
      role: 'BUS',
      email: 'bus@ejemplo.edu.co',
      name: 'Bus 1',
    });
    const registry = new WsSessionRegistry();
    const gateway = new AppWsGateway(
      { verifyActiveUser } as unknown as AccessTokenService,
      registry,
    );
    const s1 = createMockSocket();
    const s2 = createMockSocket();

    await gateway.handleConnection(s1.socket, {
      url: '/ws',
      headers: { authorization: 'Bearer t1' },
    } as IncomingMessage);
    await gateway.handleConnection(s2.socket, {
      url: '/ws',
      headers: { authorization: 'Bearer t2' },
    } as IncomingMessage);

    expect(registry.getActiveSocketCount('u-revoke')).toBe(2);

    const closed = registry.disconnectUser('u-revoke', 'Cuenta desactivada');
    expect(closed).toBe(2);
    expect(registry.getActiveSocketCount('u-revoke')).toBe(0);
    expect(s1.close).toHaveBeenCalledWith(
      WS_CLOSE_UNAUTHORIZED,
      'Unauthorized',
    );
    expect(s2.close).toHaveBeenCalledWith(
      WS_CLOSE_UNAUTHORIZED,
      'Unauthorized',
    );
  });

  it('cierra con código 4001 si el token de cabecera es inválido', async () => {
    const verifyActiveUser = jest
      .fn()
      .mockRejectedValue(new UnauthorizedException());
    const registry = new WsSessionRegistry();
    const gateway = new AppWsGateway(
      { verifyActiveUser } as unknown as AccessTokenService,
      registry,
    );
    const invalid = createMockSocket();

    await gateway.handleConnection(invalid.socket, {
      url: '/ws',
      headers: { authorization: 'Bearer malo' },
    } as IncomingMessage);
    expect(invalid.close).toHaveBeenCalledWith(
      WS_CLOSE_UNAUTHORIZED,
      'Unauthorized',
    );
  });

  it('parsea mensajes WebSocket con formato { type, data }', () => {
    expect(parseWsIncomingMessage('{"type":"ping","data":{"ts":100}}')).toEqual(
      {
        event: 'ping',
        data: { ts: 100 },
      },
    );
    expect(parseWsIncomingMessage('no-es-json')).toBeUndefined();
    expect(parseWsIncomingMessage('{"event":"sin-type"}')).toBeUndefined();
  });
});
