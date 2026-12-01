import { HttpException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AuthenticatedUser } from '../auth/auth.types';
import {
  decryptPrivateKey,
  encryptPrivateKey,
  generateKid,
  generateQrKeyPair,
} from './qr-crypto';
import { QrKeysService } from './qr-keys.service';
import { QrService } from './qr.service';

const SECRET = 'secreto-de-cifrado-qr-de-prueba-con-32+caracteres';

const user: AuthenticatedUser = {
  userId: '33333333-3333-4333-8333-333333333333',
  role: 'USUARIO',
  email: 'estudiante@ejemplo.invalid',
  name: 'Estudiante',
};

function setup(env: Record<string, unknown> = {}) {
  const kid = generateKid();
  const pair = generateQrKeyPair();
  const privateKey = decryptPrivateKey(
    encryptPrivateKey(pair.privateKeyPkcs8Der, SECRET, kid),
    SECRET,
    kid,
  );
  const featureOn = env.FEATURE_QR_BOARDING_ENABLED !== false;
  const keysService = {
    assertFeatureEnabled: jest.fn(() => {
      if (!featureOn) throw new ServiceUnavailableException('deshabilitado');
    }),
    getActiveSigningKey: jest.fn().mockResolvedValue({ kid, privateKey }),
  } as unknown as QrKeysService;
  const config = {
    get: (key: string) =>
      ({ QR_TTL_SECONDS: 60, QR_TOKEN_RATE_LIMIT_PER_MINUTE: 3, ...env })[key],
  } as unknown as ConfigService;
  return { service: new QrService(keysService, config), kid };
}

describe('QrService', () => {
  it('emite un código ab1 con la forma de respuesta del contrato', async () => {
    const { service, kid } = setup();
    const now = Date.UTC(2026, 10, 30, 12, 0, 0);
    const result = await service.issueToken(user, now);

    expect(result.qrToken).toMatch(/^ab1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    expect(result.kid).toBe(kid);
    expect(result.ttlSeconds).toBe(60);
    expect(result.issuedAt).toBe('2026-11-30T12:00:00.000Z');
    expect(result.expiresAt).toBe('2026-11-30T12:01:00.000Z');

    const payload = JSON.parse(
      Buffer.from(result.qrToken.split('.')[1] ?? '', 'base64url').toString(
        'utf8',
      ),
    ) as Record<string, unknown>;
    expect(payload).toEqual({
      v: 1,
      kid,
      sub: user.userId,
      jti: result.jti,
      iat: now / 1000,
      exp: now / 1000 + 60,
    });
  });

  it('cada código tiene un jti distinto', async () => {
    const { service } = setup();
    const a = await service.issueToken(user);
    const b = await service.issueToken(user);
    expect(a.jti).not.toBe(b.jti);
  });

  it('limita los códigos por usuario y minuto (429) y libera la ventana', async () => {
    const { service } = setup();
    const t0 = 1_800_000_000_000;
    await service.issueToken(user, t0);
    await service.issueToken(user, t0 + 1000);
    await service.issueToken(user, t0 + 2000);

    await expect(service.issueToken(user, t0 + 3100)).rejects.toMatchObject({
      status: 429,
      retryAfterSeconds: 57,
    });
    await expect(service.issueToken(user, t0 + 59_999)).rejects.toMatchObject({
      retryAfterSeconds: 1,
    });
    // Otro usuario no se ve afectado.
    await expect(
      service.issueToken(
        { ...user, userId: '44444444-4444-4444-8444-444444444444' },
        t0 + 3000,
      ),
    ).resolves.toBeDefined();
    // Pasado el minuto, vuelve a poder.
    await expect(service.issueToken(user, t0 + 60_001)).resolves.toBeDefined();
  });

  it('responde 503 si el módulo QR está deshabilitado', async () => {
    const { service } = setup({ FEATURE_QR_BOARDING_ENABLED: false });
    await expect(service.issueToken(user)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });

  it('un 429 es una HttpException con el mensaje del límite', async () => {
    const { service } = setup({ QR_TOKEN_RATE_LIMIT_PER_MINUTE: 1 });
    await service.issueToken(user, 1000);
    const error = await service.issueToken(user, 2000).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(429);
  });
});
