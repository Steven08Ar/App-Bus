import { Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { Controller, Get, INestApplication, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { App } from 'supertest/types';
import WebSocket from 'ws';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import type { AuthenticatedUser } from '../src/auth/auth.types';
import { CurrentUser } from '../src/auth/decorators/current-user.decorator';
import { Roles } from '../src/auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../src/auth/guards/jwt-auth.guard';
import { RolesGuard } from '../src/auth/guards/roles.guard';
import { hashOpaqueToken, hashPassword } from '../src/auth/password.util';
import { seedAdminFromEnv } from '../src/auth/seed-admin';
import type { DrizzleDb } from '../src/db/database.module';
import { DRIZZLE_DB } from '../src/db/database.tokens';
import {
  refreshTokens,
  securityAuditLogs,
  userConsents,
  users,
} from '../src/db/schema';

@Controller('test-roles')
@UseGuards(JwtAuthGuard, RolesGuard)
class RoleProbeController {
  @Get('admin')
  @Roles('ADMIN')
  onlyAdmin(@CurrentUser() user: AuthenticatedUser) {
    return { ok: true, role: user.role };
  }

  @Get('bus')
  @Roles('BUS')
  onlyBus(@CurrentUser() user: AuthenticatedUser) {
    return { ok: true, role: user.role };
  }

  @Get('staff')
  @Roles('ADMIN', 'BUS')
  staff(@CurrentUser() user: AuthenticatedUser) {
    return { ok: true, role: user.role };
  }
}

interface AuthResponseBody {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  user: {
    id: string;
    name: string;
    email: string;
    role: 'USUARIO' | 'ADMIN' | 'BUS';
    isActive: boolean;
  };
}

interface RefreshResponseBody {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

function rawDataToText(raw: WebSocket.RawData): string {
  if (typeof raw === 'string') {
    return raw;
  }
  if (Buffer.isBuffer(raw)) {
    return raw.toString('utf8');
  }
  if (raw instanceof ArrayBuffer) {
    return Buffer.from(raw).toString('utf8');
  }
  return Buffer.concat(raw).toString('utf8');
}

function openWsWithHeader(
  url: string,
  accessToken?: string,
): Promise<{
  closeCode?: number;
  firstMessage?: { type: string; data: Record<string, unknown> };
  ws: WebSocket;
}> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(
      url,
      accessToken
        ? { headers: { Authorization: `Bearer ${accessToken}` } }
        : undefined,
    );
    let settled = false;

    ws.once('message', (raw) => {
      if (settled) return;
      settled = true;
      const parsed = JSON.parse(rawDataToText(raw)) as {
        type: string;
        data: Record<string, unknown>;
      };
      resolve({ firstMessage: parsed, ws });
    });

    ws.once('close', (code) => {
      if (settled) return;
      settled = true;
      resolve({ closeCode: code, ws });
    });

    ws.once('error', (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

describe('Autenticación, consentimientos, roles y WebSocket (e2e)', () => {
  let app: INestApplication<App>;
  let db: DrizzleDb;
  let wsBaseUrl: string;
  const privacyVersion = process.env.PRIVACY_POLICY_VERSION ?? '0.1.0-borrador';

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [RoleProbeController],
    }).compile();

    app = moduleFixture.createNestApplication();
    configureApp(app, app.get(ConfigService));
    await app.listen(0, '127.0.0.1');

    const server = app.getHttpServer() as unknown as Server;
    const address = server.address() as AddressInfo;
    wsBaseUrl = `ws://127.0.0.1:${address.port}/ws`;
    db = app.get<DrizzleDb>(DRIZZLE_DB);
  });

  beforeEach(async () => {
    await db.delete(securityAuditLogs);
    await db.delete(userConsents);
    await db.delete(refreshTokens);
    await db.delete(users);
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it('informa la versión pública sin sesión y limita las consultas por IP', async () => {
    const client = request(app.getHttpServer());
    const path = '/api/v1/privacy/policy-version';
    const limit = app
      .get(ConfigService)
      .getOrThrow<number>('THROTTLE_POLICY_VERSION_LIMIT');
    const first = await client
      .get(path)
      .expect(200)
      .expect('Cache-Control', 'no-store');
    expect(first.body).toEqual({ currentPrivacyPolicyVersion: privacyVersion });
    for (let index = 1; index < limit; index++) {
      await client.get(path).expect(200);
    }
    await client.get(path).expect(429);
    await client.get('/api/v1/me/consents').expect(401);
  });

  it('exige acceptedPrivacyVersion vigente, registra consentimiento y expone /me/consents', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        name: 'Laura Ejemplo',
        email: 'laura@ejemplo.edu.co',
        password: 'ClaveSegura2026!',
        acceptedPrivacyVersion: '0.0.0-invalida',
      })
      .expect(400);

    const registerRes = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        name: 'Laura Ejemplo',
        email: 'LAURA@Ejemplo.edu.co',
        password: 'ClaveSegura2026!',
        acceptedPrivacyVersion: privacyVersion,
      })
      .expect(201);

    const body = registerRes.body as AuthResponseBody;
    expect(body.expiresIn).toBe(900);
    expect(body.user.email).toBe('laura@ejemplo.edu.co');
    expect(body.user.role).toBe('USUARIO');
    expect(body.user.isActive).toBe(true);
    expect((body.user as Record<string, unknown>).passwordHash).toBeUndefined();

    // Verifica claims mínimos del JWT (sub, role, jti, iat, exp) sin PII
    const jwtPayload = JSON.parse(
      Buffer.from(body.accessToken.split('.')[1] ?? '', 'base64url').toString(
        'utf8',
      ),
    ) as Record<string, unknown>;
    expect(jwtPayload.sub).toBe(body.user.id);
    expect(jwtPayload.role).toBe('USUARIO');
    expect(typeof jwtPayload.jti).toBe('string');
    expect(typeof jwtPayload.iat).toBe('number');
    expect(typeof jwtPayload.exp).toBe('number');
    expect(jwtPayload.email).toBeUndefined();

    // Correo duplicado -> 409
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        name: 'Otra Persona',
        email: 'laura@ejemplo.edu.co',
        password: 'ClaveSegura2026!',
        acceptedPrivacyVersion: privacyVersion,
      })
      .expect(409);

    // GET /me/consents contiene PRIVACY_POLICY
    const consentsRes = await request(app.getHttpServer())
      .get('/api/v1/me/consents')
      .set('Authorization', `Bearer ${body.accessToken}`)
      .expect(200);
    expect(consentsRes.body).toMatchObject({
      currentPrivacyPolicyVersion: privacyVersion,
      items: [
        {
          consentType: 'PRIVACY_POLICY',
          version: privacyVersion,
          revokedAt: null,
        },
      ],
    });

    // POST /me/consents registra BUS_LOCATION
    const busConsentRes = await request(app.getHttpServer())
      .post('/api/v1/me/consents')
      .set('Authorization', `Bearer ${body.accessToken}`)
      .send({ consentType: 'BUS_LOCATION', version: '1.0' })
      .expect(201);
    expect(busConsentRes.body).toMatchObject({
      consentType: 'BUS_LOCATION',
      version: '1.0',
      revokedAt: null,
    });
  });

  it('rota el refresh token con replaced_by_token_id, audita reutilización y cierra en logout', async () => {
    const reg = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        name: 'Sofía Díaz',
        email: 'sofia@ejemplo.edu.co',
        password: 'ClaveSegura2026!',
        acceptedPrivacyVersion: privacyVersion,
      })
      .expect(201);

    const initial = reg.body as AuthResponseBody;

    const refreshedRes = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: initial.refreshToken })
      .expect(200);

    const rotated = refreshedRes.body as RefreshResponseBody;
    expect(rotated.expiresIn).toBe(900);
    expect(
      (rotated as unknown as Record<string, unknown>).user,
    ).toBeUndefined();
    expect(rotated.refreshToken).not.toBe(initial.refreshToken);

    const [oldTokenRow] = await db
      .select()
      .from(refreshTokens)
      .where(eq(refreshTokens.tokenHash, hashOpaqueToken(initial.refreshToken)))
      .limit(1);
    const [newTokenRow] = await db
      .select()
      .from(refreshTokens)
      .where(eq(refreshTokens.tokenHash, hashOpaqueToken(rotated.refreshToken)))
      .limit(1);
    expect(oldTokenRow?.replacedByTokenId).toBe(newTokenRow?.id);

    // Reutilizar el token viejo revocado debe fallar 401, revocar sesiones y auditar
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: initial.refreshToken })
      .expect(401);

    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: rotated.refreshToken })
      .expect(401);

    const auditRows = await db
      .select()
      .from(securityAuditLogs)
      .where(eq(securityAuditLogs.eventType, 'REFRESH_REUSE_DETECTED'));
    expect(auditRows.length).toBeGreaterThanOrEqual(1);

    // Logout autenticado con refreshToken específico -> 200 { revoked: true }
    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        email: 'sofia@ejemplo.edu.co',
        password: 'ClaveSegura2026!',
      })
      .expect(200);

    const session = loginRes.body as AuthResponseBody;
    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .send({ refreshToken: session.refreshToken })
      .expect(200)
      .expect({ revoked: true });

    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: session.refreshToken })
      .expect(401);
  });

  it('aplica permisos por rol (USUARIO, ADMIN sembrado y BUS)', async () => {
    await seedAdminFromEnv(db, {
      SEED_ADMIN_EMAIL: 'admin.test@ejemplo.edu.co',
      SEED_ADMIN_PASSWORD: 'AdminClaveSegura123!',
      SEED_ADMIN_NAME: 'Admin Prueba',
    });

    await db.insert(users).values({
      name: 'Bus Ruta 1',
      email: 'bus1@ejemplo.edu.co',
      passwordHash: await hashPassword('BusClaveSegura123!'),
      role: 'BUS',
      isActive: true,
    });

    const userReg = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        name: 'Estudiante',
        email: 'estudiante@ejemplo.edu.co',
        password: 'ClaveSegura2026!',
        acceptedPrivacyVersion: privacyVersion,
      })
      .expect(201);
    const userToken = (userReg.body as AuthResponseBody).accessToken;

    const adminLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        email: 'admin.test@ejemplo.edu.co',
        password: 'AdminClaveSegura123!',
      })
      .expect(200);
    const adminToken = (adminLogin.body as AuthResponseBody).accessToken;

    const busLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        email: 'bus1@ejemplo.edu.co',
        password: 'BusClaveSegura123!',
      })
      .expect(200);
    const busToken = (busLogin.body as AuthResponseBody).accessToken;

    await request(app.getHttpServer())
      .get('/api/v1/test-roles/admin')
      .set('Authorization', `Bearer ${userToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .get('/api/v1/test-roles/admin')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .get('/api/v1/test-roles/bus')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .get('/api/v1/test-roles/bus')
      .set('Authorization', `Bearer ${busToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .get('/api/v1/test-roles/staff')
      .set('Authorization', `Bearer ${busToken}`)
      .expect(200);
  });

  it('autentica WebSocket por cabecera o mensaje auth, rechaza ?token= y cierra sockets al revocar o desactivar', async () => {
    const reg = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        name: 'Usuario WS',
        email: 'ws@ejemplo.edu.co',
        password: 'ClaveSegura2026!',
        acceptedPrivacyVersion: privacyVersion,
      })
      .expect(201);

    const { accessToken, user } = reg.body as AuthResponseBody;

    // 1. Prohibido ?token= en URL -> cierre inmediato 4001
    const wsQuery = await openWsWithHeader(
      `${wsBaseUrl}?token=${encodeURIComponent(accessToken)}`,
    );
    expect(wsQuery.firstMessage?.type).toBe('error');
    const queryCloseCode = await new Promise<number>((resolve) => {
      if (wsQuery.ws.readyState === WebSocket.CLOSED) {
        resolve(4001);
        return;
      }
      wsQuery.ws.once('close', (code) => resolve(code));
    });
    expect(queryCloseCode).toBe(4001);

    // 2. Autenticación nativa con cabecera Authorization: Bearer
    const wsHeader = await openWsWithHeader(wsBaseUrl, accessToken);
    expect(wsHeader.firstMessage?.type).toBe('auth.ok');
    expect(wsHeader.firstMessage?.data).toMatchObject({
      userId: user.id,
      role: 'USUARIO',
    });

    const pong = await new Promise<{
      type: string;
      data: { ts: number; serverTime: string };
    }>((resolve) => {
      wsHeader.ws.once('message', (raw) => {
        resolve(
          JSON.parse(rawDataToText(raw)) as {
            type: string;
            data: { ts: number; serverTime: string };
          },
        );
      });
      wsHeader.ws.send(JSON.stringify({ type: 'ping', data: { ts: 999 } }));
    });
    expect(pong.type).toBe('pong');
    expect(pong.data.ts).toBe(999);

    // 3. Autenticación navegador mediante mensaje auth tras conectar sin cabecera
    const wsBrowser = new WebSocket(wsBaseUrl);
    await new Promise<void>((resolve) =>
      wsBrowser.once('open', () => resolve()),
    );
    const browserAuthOk = await new Promise<{
      type: string;
      data: Record<string, unknown>;
    }>((resolve) => {
      wsBrowser.once('message', (raw) => {
        resolve(
          JSON.parse(rawDataToText(raw)) as {
            type: string;
            data: Record<string, unknown>;
          },
        );
      });
      wsBrowser.send(JSON.stringify({ type: 'auth', data: { accessToken } }));
    });
    expect(browserAuthOk.type).toBe('auth.ok');

    // 4. logout con allSessions=true cierra inmediatamente los sockets abiertos con 4001
    const closedHeaderPromise = new Promise<number>((resolve) => {
      wsHeader.ws.once('close', (code) => resolve(code));
    });
    const closedBrowserPromise = new Promise<number>((resolve) => {
      wsBrowser.once('close', (code) => resolve(code));
    });

    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ allSessions: true })
      .expect(200)
      .expect({ revoked: true });

    await expect(closedHeaderPromise).resolves.toBe(4001);
    await expect(closedBrowserPromise).resolves.toBe(4001);

    // 5. Desactivar usuario en BD -> 403 en GET /me y login, y WS rechaza con 4001
    await db
      .update(users)
      .set({ isActive: false })
      .where(eq(users.id, user.id));

    await request(app.getHttpServer())
      .get('/api/v1/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        email: 'ws@ejemplo.edu.co',
        password: 'ClaveSegura2026!',
      })
      .expect(403);

    const wsInactive = await openWsWithHeader(wsBaseUrl, accessToken);
    expect(wsInactive.firstMessage?.type).toBe('error');
  });
});
