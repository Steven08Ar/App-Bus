import { IncomingMessage } from 'node:http';
import { ConfigService } from '@nestjs/config';
import { WebSocket } from 'ws';
import { AccessTokenService } from '../auth/access-token.service';
import { AuthenticatedUser } from '../auth/auth.types';
import { AppWsGateway, WS_CLOSE_UNAUTHORIZED } from './ws.gateway';
import { WsSessionRegistry } from './ws-session.registry';

const USER_ID = '00000000-0000-4000-8000-000000000030';

function createSocket() {
  const send = jest.fn();
  const close = jest.fn();
  const socket = {
    readyState: WebSocket.OPEN,
    send,
    close,
  } as unknown as WebSocket;
  return { socket, send, close };
}

function sentMessages(
  send: jest.Mock,
): Array<{ type: string; data: { code?: string } }> {
  return send.mock.calls.map(
    ([raw]) =>
      JSON.parse(raw as string) as { type: string; data: { code?: string } },
  );
}

function user(overrides: Partial<AuthenticatedUser> = {}): AuthenticatedUser {
  return {
    userId: USER_ID,
    role: 'USUARIO',
    email: 'usuario@ejemplo.invalid',
    name: 'Usuario',
    ...overrides,
  };
}

function createGateway(
  verifyActiveUser: jest.Mock,
  corsOrigins = 'https://app.ejemplo.invalid',
) {
  const config = {
    get: jest.fn(() => corsOrigins),
  } as unknown as ConfigService;
  const registry = new WsSessionRegistry();
  const gateway = new AppWsGateway(
    { verifyActiveUser } as unknown as AccessTokenService,
    registry,
    config,
  );
  return { gateway, registry };
}

const req = (url: string, headers: Record<string, string> = {}) =>
  ({ url, headers }) as unknown as IncomingMessage;

describe('AppWsGateway · endurecimiento', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  describe('caducidad del token dentro del socket (ALTO-1)', () => {
    it('cierra con 4001 cuando vence el token de acceso', async () => {
      jest.useFakeTimers();
      const verify = jest
        .fn()
        .mockResolvedValue(user({ tokenExpiresAt: Date.now() + 1000 }));
      const { gateway, registry } = createGateway(verify);
      const { socket, close, send } = createSocket();

      await gateway.handleConnection(
        socket,
        req('/ws', { authorization: 'Bearer jwt' }),
      );
      expect(gateway.getClientContext(socket)?.userId).toBe(USER_ID);
      expect(close).not.toHaveBeenCalled();

      jest.advanceTimersByTime(1000);

      expect(close).toHaveBeenCalledWith(WS_CLOSE_UNAUTHORIZED, 'Unauthorized');
      expect(sentMessages(send).at(-1)?.data.code).toBe('UNAUTHORIZED');
      expect(registry.getActiveSocketCount(USER_ID)).toBe(0);
    });

    it('auth.refresh extiende la vida del socket', async () => {
      jest.useFakeTimers();
      const verify = jest
        .fn()
        .mockResolvedValueOnce(user({ tokenExpiresAt: Date.now() + 1000 }))
        .mockResolvedValueOnce(user({ tokenExpiresAt: Date.now() + 5000 }));
      const { gateway } = createGateway(verify);
      const { socket, close } = createSocket();

      await gateway.handleConnection(
        socket,
        req('/ws', { authorization: 'Bearer jwt-1' }),
      );
      jest.advanceTimersByTime(500);
      await gateway.handleAuthRefresh(socket, { accessToken: 'jwt-2' });
      jest.advanceTimersByTime(1000);

      expect(close).not.toHaveBeenCalled();
      expect(gateway.getClientContext(socket)).toBeDefined();

      jest.advanceTimersByTime(4000);
      expect(close).toHaveBeenCalledWith(WS_CLOSE_UNAUTHORIZED, 'Unauthorized');
    });

    it('getClientContext no devuelve un contexto caducado', async () => {
      const verify = jest
        .fn()
        .mockResolvedValue(user({ tokenExpiresAt: Date.now() + 60_000 }));
      const { gateway } = createGateway(verify);
      const { socket, close } = createSocket();
      await gateway.handleConnection(
        socket,
        req('/ws', { authorization: 'Bearer jwt' }),
      );

      const realNow = Date.now;
      Date.now = () => realNow() + 61_000;
      try {
        expect(gateway.getClientContext(socket)).toBeUndefined();
      } finally {
        Date.now = realNow;
      }
      expect(close).toHaveBeenCalledWith(WS_CLOSE_UNAUTHORIZED, 'Unauthorized');
    });
  });

  describe('auth duplicado o concurrente (MEDIO-3)', () => {
    it('rechaza un segundo auth en un socket ya autenticado sin cerrarlo', async () => {
      const verify = jest.fn().mockResolvedValue(user());
      const { gateway } = createGateway(verify);
      const { socket, close, send } = createSocket();

      await gateway.handleConnection(socket, req('/ws'));
      await gateway.handleAuth(socket, { accessToken: 'jwt-1' });
      const second = await gateway.handleAuth(socket, { accessToken: 'jwt-2' });

      expect(second).toBeUndefined();
      expect(verify).toHaveBeenCalledTimes(1);
      expect(close).not.toHaveBeenCalled();
      expect(sentMessages(send).at(-1)?.data.code).toBe('CONFLICT');
    });

    it('rechaza un auth que llega mientras otro está en curso', async () => {
      let resolveFirst: (value: AuthenticatedUser) => void = () => undefined;
      const verify = jest.fn(
        () =>
          new Promise<AuthenticatedUser>((resolve) => {
            resolveFirst = resolve;
          }),
      );
      const { gateway, registry } = createGateway(verify);
      const { socket, send } = createSocket();

      await gateway.handleConnection(socket, req('/ws'));
      const first = gateway.handleAuth(socket, { accessToken: 'jwt-1' });
      const second = await gateway.handleAuth(socket, { accessToken: 'jwt-2' });
      resolveFirst(user());
      await first;

      expect(second).toBeUndefined();
      expect(verify).toHaveBeenCalledTimes(1);
      expect(sentMessages(send).some((m) => m.data.code === 'CONFLICT')).toBe(
        true,
      );
      expect(registry.getActiveSocketCount(USER_ID)).toBe(1);
    });
  });

  describe('validación de Origin', () => {
    it('rechaza un Origin que no está en CORS_ORIGINS', async () => {
      const verify = jest.fn();
      const { gateway } = createGateway(verify);
      const { socket, close, send } = createSocket();

      await gateway.handleConnection(
        socket,
        req('/ws', {
          origin: 'https://malicioso.invalid',
          authorization: 'Bearer jwt',
        }),
      );

      expect(verify).not.toHaveBeenCalled();
      expect(close).toHaveBeenCalledWith(WS_CLOSE_UNAUTHORIZED, 'Unauthorized');
      expect(sentMessages(send)[0]?.data.code).toBe('FORBIDDEN');
    });

    it('acepta un Origin permitido y conexiones sin Origin (clientes nativos)', async () => {
      const verify = jest.fn().mockResolvedValue(user());
      const { gateway } = createGateway(verify);

      const web = createSocket();
      await gateway.handleConnection(
        web.socket,
        req('/ws', {
          origin: 'https://app.ejemplo.invalid',
          authorization: 'Bearer jwt',
        }),
      );
      const nativo = createSocket();
      await gateway.handleConnection(
        nativo.socket,
        req('/ws', { authorization: 'Bearer jwt' }),
      );

      expect(web.close).not.toHaveBeenCalled();
      expect(nativo.close).not.toHaveBeenCalled();
      expect(verify).toHaveBeenCalledTimes(2);
    });
  });

  describe('tokens fuera de la cabecera', () => {
    it.each(['token', 'accessToken', 'access_token', 'ACCESS_TOKEN'])(
      'rechaza ?%s= en la URL',
      async (param) => {
        const verify = jest.fn();
        const { gateway } = createGateway(verify);
        const { socket, close } = createSocket();

        await gateway.handleConnection(socket, req(`/ws?${param}=jwt`));

        expect(verify).not.toHaveBeenCalled();
        expect(close).toHaveBeenCalledWith(
          WS_CLOSE_UNAUTHORIZED,
          'Unauthorized',
        );
      },
    );

    it('rechaza de inmediato una cabecera Authorization que no es Bearer', async () => {
      const verify = jest.fn();
      const { gateway } = createGateway(verify);
      const { socket, close } = createSocket();

      await gateway.handleConnection(
        socket,
        req('/ws', { authorization: 'Basic dXN1YXJpbzpjbGF2ZQ==' }),
      );

      expect(verify).not.toHaveBeenCalled();
      expect(close).toHaveBeenCalledWith(WS_CLOSE_UNAUTHORIZED, 'Unauthorized');
    });
  });
});
