import { IncomingMessage } from 'node:http';
import { UnauthorizedException } from '@nestjs/common';
import { WebSocket } from 'ws';
import { AccessTokenService } from '../auth/access-token.service';
import { parseWsIncomingMessage } from '../app.setup';
import { AppWsGateway } from './ws.gateway';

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

  it('autentica por query ?token= y envía mensaje hello', async () => {
    const verifyActiveUser = jest.fn().mockResolvedValue({
      userId: '00000000-0000-4000-8000-000000000001',
      role: 'USUARIO',
      email: 'laura@ejemplo.edu.co',
      name: 'Laura Gómez',
    });
    const gateway = new AppWsGateway({
      verifyActiveUser,
    } as unknown as AccessTokenService);
    const { socket, send, close } = createMockSocket();
    const request = {
      url: '/ws?token=jwt-valido',
      headers: {},
    } as IncomingMessage;

    await gateway.handleConnection(socket, request);

    expect(verifyActiveUser).toHaveBeenCalledWith('jwt-valido');
    expect(close).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledWith(
      JSON.stringify({
        type: 'hello',
        data: {
          userId: '00000000-0000-4000-8000-000000000001',
          role: 'USUARIO',
        },
      }),
    );

    const pong = gateway.handlePing(socket);
    expect(pong?.type).toBe('pong');
    expect(typeof pong?.data.timestamp).toBe('string');
  });

  it('cierra con código 4401 si no se envía token o es inválido', async () => {
    const verifyActiveUser = jest
      .fn()
      .mockRejectedValue(new UnauthorizedException());
    const gateway = new AppWsGateway({
      verifyActiveUser,
    } as unknown as AccessTokenService);

    const noToken = createMockSocket();
    await gateway.handleConnection(noToken.socket, {
      url: '/ws',
      headers: {},
    } as IncomingMessage);
    expect(noToken.close).toHaveBeenCalledWith(4401, 'Unauthorized');

    const invalid = createMockSocket();
    await gateway.handleConnection(invalid.socket, {
      url: '/ws',
      headers: { authorization: 'Bearer malo' },
    } as IncomingMessage);
    expect(invalid.close).toHaveBeenCalledWith(4401, 'Unauthorized');
  });

  it('parsea mensajes WebSocket con formato { type, data }', () => {
    expect(
      parseWsIncomingMessage('{"type":"ping","data":{"ok":true}}'),
    ).toEqual({
      event: 'ping',
      data: { ok: true },
    });
    expect(parseWsIncomingMessage('no-es-json')).toBeUndefined();
    expect(parseWsIncomingMessage('{"event":"sin-type"}')).toBeUndefined();
  });
});
