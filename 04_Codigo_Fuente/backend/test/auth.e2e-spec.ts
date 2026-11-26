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
import { hashPassword } from '../src/auth/password.util';
import { seedAdminFromEnv } from '../src/auth/seed-admin';
import type { DrizzleDb } from '../src/db/database.module';
import { DRIZZLE_DB } from '../src/db/database.tokens';
import { refreshTokens, users } from '../src/db/schema';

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
  tokenType: string;
  expiresIn: string;
  user: {
    id: string;
    name: string;
    email: string;
    role: 'USUARIO' | 'ADMIN' | 'BUS';
    active: boolean;
  };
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

function connectWs(url: string): Promise<{
  closeCode?: number;
  firstMessage?: { type: string; data: Record<string, unknown> };
  ws: WebSocket;
}> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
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

describe('Autenticación, roles y WebSocket (e2e)', () => {
  let app: INestApplication<App>;
  let db: DrizzleDb;
  let wsBaseUrl: string;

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
    await db.delete(refreshTokens);
    await db.delete(users);
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it('registra un usuario como USUARIO, rechaza correo duplicado y expone /me', async () => {
    const registerRes = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        name: 'Laura Gómez',
        email: 'LAURA@Ejemplo.edu.co',
        password: 'ClaveSegura2026!',
      })
      .expect(201);

    const body = registerRes.body as AuthResponseBody;
    expect(body.user.email).toBe('laura@ejemplo.edu.co');
    expect(body.user.role).toBe('USUARIO');
    expect((body.user as Record<string, unknown>).passwordHash).toBeUndefined();

    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        name: 'Otra Persona',
        email: 'laura@ejemplo.edu.co',
        password: 'ClaveSegura2026!',
      })
      .expect(409);

    const meRes = await request(app.getHttpServer())
      .get('/api/v1/me')
      .set('Authorization', `Bearer ${body.accessToken}`)
      .expect(200);

    expect(meRes.body).toMatchObject({
      email: 'laura@ejemplo.edu.co',
      name: 'Laura Gómez',
      role: 'USUARIO',
    });

    await request(app.getHttpServer()).get('/api/v1/me').expect(401);
  });

  it('rechaza campos no permitidos en DTO y actualiza perfil y contraseña en PATCH /me', async () => {
    const registerRes = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        name: 'Carlos Ruiz',
        email: 'carlos@ejemplo.edu.co',
        password: 'ClaveInicial2026!',
      })
      .expect(201);

    const { accessToken } = registerRes.body as AuthResponseBody;

    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        name: 'Intruso',
        email: 'intruso@ejemplo.edu.co',
        password: 'ClaveInicial2026!',
        role: 'ADMIN',
      })
      .expect(400);

    await request(app.getHttpServer())
      .patch('/api/v1/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        currentPassword: 'ClaveEquivocada',
        newPassword: 'ClaveNueva2026!',
      })
      .expect(401);

    const updatedRes = await request(app.getHttpServer())
      .patch('/api/v1/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        name: 'Carlos A. Ruiz',
        currentPassword: 'ClaveInicial2026!',
        newPassword: 'ClaveNueva2026!',
      })
      .expect(200);

    expect(updatedRes.body).toMatchObject({
      name: 'Carlos A. Ruiz',
      email: 'carlos@ejemplo.edu.co',
    });

    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        email: 'carlos@ejemplo.edu.co',
        password: 'ClaveInicial2026!',
      })
      .expect(401);

    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        email: 'carlos@ejemplo.edu.co',
        password: 'ClaveNueva2026!',
      })
      .expect(200);
  });

  it('rota el token de refresco, detecta reutilización y revoca en logout', async () => {
    const reg = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        name: 'Sofía Díaz',
        email: 'sofia@ejemplo.edu.co',
        password: 'ClaveSegura2026!',
      })
      .expect(201);

    const initial = reg.body as AuthResponseBody;

    const refreshedRes = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: initial.refreshToken })
      .expect(200);

    const rotated = refreshedRes.body as AuthResponseBody;
    expect(rotated.refreshToken).not.toBe(initial.refreshToken);

    // Reutilizar el token viejo revocado debe fallar y revocar la familia del usuario
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: initial.refreshToken })
      .expect(401);

    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: rotated.refreshToken })
      .expect(401);

    // Nueva sesión y cierre explícito con logout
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
      .send({ refreshToken: session.refreshToken })
      .expect(204);

    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: session.refreshToken })
      .expect(401);
  });

  it('aplica permisos por rol (USUARIO, ADMIN sembrado y BUS)', async () => {
    await seedAdminFromEnv(db, {
      ADMIN_EMAIL: 'admin.test@ejemplo.edu.co',
      ADMIN_PASSWORD: 'AdminClaveSegura123!',
      ADMIN_NAME: 'Admin Prueba',
    });

    await db.insert(users).values({
      name: 'Bus Ruta 1',
      email: 'bus1@ejemplo.edu.co',
      passwordHash: await hashPassword('BusClaveSegura123!'),
      role: 'BUS',
      active: true,
    });

    const userReg = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        name: 'Estudiante',
        email: 'estudiante@ejemplo.edu.co',
        password: 'ClaveSegura2026!',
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

  it('bloquea usuarios inactivos en login, guard JWT y WebSocket /ws', async () => {
    const reg = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        name: 'Usuario Activo',
        email: 'inactivo@ejemplo.edu.co',
        password: 'ClaveSegura2026!',
      })
      .expect(201);

    const { accessToken, user } = reg.body as AuthResponseBody;

    // WebSocket válido antes de desactivar
    const wsValid = await connectWs(
      `${wsBaseUrl}?token=${encodeURIComponent(accessToken)}`,
    );
    expect(wsValid.firstMessage).toEqual({
      type: 'hello',
      data: { userId: user.id, role: 'USUARIO' },
    });

    const pong = await new Promise<{
      type: string;
      data: { timestamp: string };
    }>((resolve) => {
      wsValid.ws.once('message', (raw) => {
        resolve(
          JSON.parse(rawDataToText(raw)) as {
            type: string;
            data: { timestamp: string };
          },
        );
      });
      wsValid.ws.send(JSON.stringify({ type: 'ping', data: {} }));
    });
    expect(pong.type).toBe('pong');
    expect(typeof pong.data.timestamp).toBe('string');
    wsValid.ws.close();

    // WebSocket sin token debe cerrar con 4401
    const wsNoToken = await connectWs(wsBaseUrl);
    expect(wsNoToken.closeCode).toBe(4401);

    // Desactivar usuario en base de datos
    await db.update(users).set({ active: false }).where(eq(users.id, user.id));

    await request(app.getHttpServer())
      .get('/api/v1/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(401);

    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        email: 'inactivo@ejemplo.edu.co',
        password: 'ClaveSegura2026!',
      })
      .expect(403);

    const wsInactive = await connectWs(
      `${wsBaseUrl}?token=${encodeURIComponent(accessToken)}`,
    );
    expect(wsInactive.closeCode).toBe(4401);
  });
});
