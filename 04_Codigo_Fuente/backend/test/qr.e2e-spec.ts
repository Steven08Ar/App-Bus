import * as crypto from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { and, eq, sql } from 'drizzle-orm';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { hashPassword } from '../src/auth/password.util';
import type { DrizzleDb } from '../src/db/database.module';
import { DRIZZLE_DB } from '../src/db/database.tokens';
import { qrSigningKeys, securityAuditLogs, users } from '../src/db/schema';
import { QrKeysService } from '../src/qr/qr-keys.service';

type Role = 'USUARIO' | 'ADMIN' | 'BUS';

interface QrTokenBody {
  qrToken: string;
  jti: string;
  kid: string;
  issuedAt: string;
  expiresAt: string;
  ttlSeconds: number;
}

interface PublicKeysBody {
  serverTime: string;
  clockSkewToleranceSeconds: number;
  offlineMaxSyncHours: number;
  keys: Array<Record<string, unknown> & { kid: string; status: string }>;
}

describe('Código QR firmado (e2e)', () => {
  let app: INestApplication<App>;
  let db: DrizzleDb;
  let keys: QrKeysService;
  const run = crypto.randomBytes(4).toString('hex');
  const password = 'ClaveDePruebaQr123!';
  const tokens: Record<string, string> = {};

  async function createUser(label: string, role: Role): Promise<string> {
    const email = `qr-${label}-${run}@ejemplo.invalid`;
    await db.insert(users).values({
      name: `Prueba ${label}`,
      email,
      passwordHash: await hashPassword(password),
      role,
      isActive: true,
    });
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(200);
    return (res.body as { accessToken: string }).accessToken;
  }

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    const config = app.get(ConfigService);
    config.set('CORS_ORIGINS', 'http://localhost:5173');
    configureApp(app, config);
    await app.init();
    db = app.get<DrizzleDb>(DRIZZLE_DB);
    keys = app.get(QrKeysService);

    tokens.usuario = await createUser('usuario', 'USUARIO');
    tokens.usuarioLimite = await createUser('limite', 'USUARIO');
    tokens.bus = await createUser('bus', 'BUS');
    tokens.admin = await createUser('admin', 'ADMIN');
  });

  afterAll(async () => {
    await app.close();
  });

  it('al arrancar existe exactamente una clave ACTIVE', async () => {
    const active = await db
      .select()
      .from(qrSigningKeys)
      .where(eq(qrSigningKeys.status, 'ACTIVE'));
    expect(active).toHaveLength(1);
    expect(active[0]?.privateKeyEncrypted).toMatch(/^v1\./);
  });

  it('POST /qr/token emite un código válido para el perfil Usuario', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/qr/token')
      .set(auth(tokens.usuario ?? ''))
      .send({})
      .expect(201);
    const body = res.body as QrTokenBody;

    expect(body.qrToken).toMatch(/^ab1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    expect(body.ttlSeconds).toBe(60);
    expect(
      new Date(body.expiresAt).getTime() - new Date(body.issuedAt).getTime(),
    ).toBe(60_000);

    const verifier = await keys.createVerifier();
    const result = verifier.verify(body.qrToken);
    expect(result.valid).toBe(true);
    if (result.valid) {
      expect(result.payload.jti).toBe(body.jti);
      expect(result.payload.kid).toBe(body.kid);
    }
  });

  it('POST /qr/token rechaza a Bus y Administrador (403) y sin sesión (401)', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/qr/token')
      .set(auth(tokens.bus ?? ''))
      .expect(403);
    await request(app.getHttpServer())
      .post('/api/v1/qr/token')
      .set(auth(tokens.admin ?? ''))
      .expect(403);
    await request(app.getHttpServer()).post('/api/v1/qr/token').expect(401);
  });

  it('GET /qr/public-keys entrega claves públicas al Bus, sin material privado', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/qr/public-keys')
      .set(auth(tokens.bus ?? ''))
      .expect(200);
    const body = res.body as PublicKeysBody;

    expect(body.clockSkewToleranceSeconds).toBe(15);
    expect(body.offlineMaxSyncHours).toBe(72);
    expect(Math.abs(Date.parse(body.serverTime) - Date.now())).toBeLessThan(
      10_000,
    );
    expect(body.keys.some((k) => k.status === 'ACTIVE')).toBe(true);
    for (const key of body.keys) {
      expect(key).not.toHaveProperty('privateKeyEncrypted');
      expect(key.publicKeyPem).toEqual(
        expect.stringContaining('BEGIN PUBLIC KEY'),
      );
      expect(['ACTIVE', 'VERIFY_ONLY']).toContain(key.status);
    }

    await request(app.getHttpServer())
      .get('/api/v1/qr/public-keys')
      .set(auth(tokens.usuario ?? ''))
      .expect(403);
  });

  it('GET /admin/qr/keys solo para Administrador y sin claves privadas', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/admin/qr/keys')
      .set(auth(tokens.admin ?? ''))
      .expect(200);
    const text = JSON.stringify(res.body);
    expect(text).not.toMatch(/privateKey|PRIVATE KEY/);

    await request(app.getHttpServer())
      .get('/api/v1/admin/qr/keys')
      .set(auth(tokens.bus ?? ''))
      .expect(403);
  });

  it('la rotación deja la clave anterior solo para verificar y borra su material privado', async () => {
    const issued = await request(app.getHttpServer())
      .post('/api/v1/qr/token')
      .set(auth(tokens.usuario ?? ''))
      .expect(201);
    const oldToken = issued.body as QrTokenBody;

    const rotated = await request(app.getHttpServer())
      .post('/api/v1/admin/qr/keys/rotate')
      .set(auth(tokens.admin ?? ''))
      .send({ graceHours: 1 })
      .expect(201);
    const newKey = rotated.body as { kid: string; status: string };
    expect(newKey.status).toBe('ACTIVE');
    expect(newKey.kid).not.toBe(oldToken.kid);

    const [previous] = await db
      .select()
      .from(qrSigningKeys)
      .where(eq(qrSigningKeys.kid, oldToken.kid));
    expect(previous?.status).toBe('VERIFY_ONLY');
    expect(previous?.privateKeyEncrypted).toBeNull();
    expect(previous?.verifyUntil).not.toBeNull();

    const verifier = await keys.createVerifier();
    expect(verifier.verify(oldToken.qrToken).valid).toBe(true);

    const fresh = await request(app.getHttpServer())
      .post('/api/v1/qr/token')
      .set(auth(tokens.usuario ?? ''))
      .expect(201);
    expect((fresh.body as QrTokenBody).kid).toBe(newKey.kid);

    const audit = await db
      .select()
      .from(securityAuditLogs)
      .where(
        and(
          eq(securityAuditLogs.eventType, 'QR_KEY_ROTATED'),
          eq(securityAuditLogs.targetId, newKey.kid),
        ),
      );
    expect(audit).toHaveLength(1);
  });

  it('la rotación de emergencia revoca la clave anterior y sus códigos dejan de valer', async () => {
    const issued = await request(app.getHttpServer())
      .post('/api/v1/qr/token')
      .set(auth(tokens.usuario ?? ''))
      .expect(201);
    const oldToken = issued.body as QrTokenBody;

    await request(app.getHttpServer())
      .post('/api/v1/admin/qr/keys/rotate')
      .set(auth(tokens.admin ?? ''))
      .send({ emergencyRevokePrevious: true })
      .expect(201);

    const [previous] = await db
      .select()
      .from(qrSigningKeys)
      .where(eq(qrSigningKeys.kid, oldToken.kid));
    expect(previous?.status).toBe('REVOKED');
    expect(previous?.privateKeyEncrypted).toBeNull();

    const verifier = await keys.createVerifier();
    expect(verifier.verify(oldToken.qrToken)).toMatchObject({
      valid: false,
      reason: 'KEY_REVOKED',
    });

    const pub = await request(app.getHttpServer())
      .get('/api/v1/qr/public-keys')
      .set(auth(tokens.bus ?? ''))
      .expect(200);
    expect((pub.body as PublicKeysBody).keys.map((k) => k.kid)).not.toContain(
      oldToken.kid,
    );
  });

  it('la base impide dos claves ACTIVE y material privado fuera de ACTIVE', async () => {
    await expect(
      db.insert(qrSigningKeys).values({
        kid: `k-dup-${run}`,
        publicKeyPem: 'x',
        publicKeyRawB64Url: 'x',
        privateKeyEncrypted: 'v1.x.x.x',
        status: 'ACTIVE',
      }),
    ).rejects.toThrow();

    await expect(
      db.insert(qrSigningKeys).values({
        kid: `k-chk-${run}`,
        publicKeyPem: 'x',
        publicKeyRawB64Url: 'x',
        privateKeyEncrypted: 'v1.x.x.x',
        status: 'VERIFY_ONLY',
      }),
    ).rejects.toThrow();

    const [count] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(qrSigningKeys)
      .where(eq(qrSigningKeys.status, 'ACTIVE'));
    expect(count?.n).toBe(1);
  });

  it('limita los códigos por usuario: el séptimo en un minuto responde 429', async () => {
    for (let i = 0; i < 6; i++) {
      await request(app.getHttpServer())
        .post('/api/v1/qr/token')
        .set(auth(tokens.usuarioLimite ?? ''))
        .expect(201);
    }
    const res = await request(app.getHttpServer())
      .post('/api/v1/qr/token')
      .set(auth(tokens.usuarioLimite ?? ''))
      .set('Origin', 'http://localhost:5173')
      .expect(429)
      .expect('Access-Control-Allow-Origin', 'http://localhost:5173')
      .expect('Access-Control-Expose-Headers', 'Retry-After')
      .expect('Retry-After', /^[1-9]\d*$/);
    expect((res.body as { statusCode: number }).statusCode).toBe(429);
    expect(Number(res.header['retry-after'])).toBeLessThanOrEqual(60);
  });
});
