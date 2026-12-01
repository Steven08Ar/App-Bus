import * as crypto from 'node:crypto';
import { Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { ConflictException, INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { and, eq, inArray, sql } from 'drizzle-orm';
import request from 'supertest';
import { App } from 'supertest/types';
import { Pool } from 'pg';
import WebSocket from 'ws';
import { AppModule } from '../src/app.module';
import { AdminUsersService } from '../src/admin-users/admin-users.service';
import { configureApp } from '../src/app.setup';
import { hashPassword } from '../src/auth/password.util';
import type { DrizzleDb } from '../src/db/database.module';
import { DRIZZLE_DB, PG_POOL } from '../src/db/database.tokens';
import { refreshTokens, securityAuditLogs, users } from '../src/db/schema';

describe('Admin Users (e2e)', () => {
  let app: INestApplication<App>;
  let server: Server;
  let db: DrizzleDb;
  let wsUrl: string;

  const runTag = crypto.randomBytes(4).toString('hex');
  const createdUserIds: string[] = [];

  let adminUser: { id: string; email: string; token: string };
  let standardUser: { id: string; email: string; token: string };
  let busUser: { id: string; email: string; token: string };

  const passwordPlain = 'ClaveSegura2026!';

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
        try {
          const str = rawDataToText(raw);
          const parsed = JSON.parse(str) as {
            type: string;
            data: Record<string, unknown>;
          };
          settled = true;
          resolve({ firstMessage: parsed, ws });
        } catch (err) {
          settled = true;
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      });

      ws.once('close', (code) => {
        if (!settled) {
          settled = true;
          resolve({ closeCode: code, ws });
        }
      });

      ws.once('error', (err) => {
        if (!settled) {
          settled = true;
          reject(err);
        }
      });
    });
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    configureApp(app, app.get(ConfigService));
    await app.listen(0, '127.0.0.1');

    server = app.getHttpServer() as unknown as Server;
    const addr = server.address() as AddressInfo;
    wsUrl = `ws://127.0.0.1:${addr.port}/ws`;
    db = app.get<DrizzleDb>(DRIZZLE_DB);

    const passwordHashed = await hashPassword(passwordPlain);

    // Crear usuarios de prueba con correos y nombres únicos usando runTag
    const [createdAdmin] = await db
      .insert(users)
      .values({
        name: `Admin Principal ${runTag}`,
        email: `admin.e2e.${runTag}@ejemplo.invalid`,
        passwordHash: passwordHashed,
        role: 'ADMIN',
        isActive: true,
      })
      .returning();
    createdUserIds.push(createdAdmin.id);

    const [createdStandard] = await db
      .insert(users)
      .values({
        name: `Usuario Comun ${runTag}`,
        email: `usuario.e2e.${runTag}@ejemplo.invalid`,
        passwordHash: passwordHashed,
        role: 'USUARIO',
        isActive: true,
      })
      .returning();
    createdUserIds.push(createdStandard.id);

    const [createdBus] = await db
      .insert(users)
      .values({
        name: `Operador Bus ${runTag}`,
        email: `bus.e2e.${runTag}@ejemplo.invalid`,
        passwordHash: passwordHashed,
        role: 'BUS',
        isActive: true,
      })
      .returning();
    createdUserIds.push(createdBus.id);

    // Iniciar sesión para obtener tokens
    const adminLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        email: createdAdmin.email,
        password: passwordPlain,
      });
    adminUser = {
      id: createdAdmin.id,
      email: createdAdmin.email,
      token: (adminLogin.body as { accessToken: string }).accessToken,
    };

    const standardLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        email: createdStandard.email,
        password: passwordPlain,
      });
    standardUser = {
      id: createdStandard.id,
      email: createdStandard.email,
      token: (standardLogin.body as { accessToken: string }).accessToken,
    };

    const busLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        email: createdBus.email,
        password: passwordPlain,
      });
    busUser = {
      id: createdBus.id,
      email: createdBus.email,
      token: (busLogin.body as { accessToken: string }).accessToken,
    };
  });

  afterAll(async () => {
    if (createdUserIds.length > 0) {
      await db
        .delete(securityAuditLogs)
        .where(inArray(securityAuditLogs.targetId, createdUserIds));
      await db
        .delete(refreshTokens)
        .where(inArray(refreshTokens.userId, createdUserIds));
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }
    if (app) {
      await app.close();
    }
  });

  describe('Control de acceso y RBAC (solo ADMIN)', () => {
    it('debe rechazar con 401 si no hay token', async () => {
      await request(app.getHttpServer()).get('/api/v1/admin/users').expect(401);
    });

    it('debe rechazar con 403 a usuarios con rol USUARIO', async () => {
      await request(app.getHttpServer())
        .get('/api/v1/admin/users')
        .set('Authorization', `Bearer ${standardUser.token}`)
        .expect(403);
    });

    it('debe rechazar con 403 a usuarios con rol BUS', async () => {
      await request(app.getHttpServer())
        .get('/api/v1/admin/users')
        .set('Authorization', `Bearer ${busUser.token}`)
        .expect(403);
    });

    it('debe permitir acceso 200 a usuarios con rol ADMIN', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/admin/users')
        .set('Authorization', `Bearer ${adminUser.token}`)
        .expect(200);

      const body = res.body as {
        items: Array<{ id: string; email: string; passwordHash?: string }>;
        total: number;
      };
      expect(body.total).toBeGreaterThanOrEqual(3);
      expect(body.items[0]).not.toHaveProperty('passwordHash');
    });
  });

  describe('POST /api/v1/admin/users (creación de cuentas)', () => {
    it('debe rechazar con 400 si faltan campos o formato inválido', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/admin/users')
        .set('Authorization', `Bearer ${adminUser.token}`)
        .send({
          name: 'A',
          email: 'invalido',
          password: '123',
          role: 'ROL_INEXISTENTE',
        })
        .expect(400);
    });

    it('debe rechazar con 409 si el correo ya existe', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/admin/users')
        .set('Authorization', `Bearer ${adminUser.token}`)
        .send({
          name: 'Duplicado',
          email: standardUser.email,
          password: 'ClaveSegura2026!',
          role: 'USUARIO',
        })
        .expect(409);
    });

    it('debe crear exitosamente una cuenta con rol BUS y auditar', async () => {
      const newBusEmail = `conductor.nuevo.${runTag}@ejemplo.invalid`;
      const res = await request(app.getHttpServer())
        .post('/api/v1/admin/users')
        .set('Authorization', `Bearer ${adminUser.token}`)
        .send({
          name: 'Nuevo Conductor',
          email: newBusEmail,
          password: 'ClaveSegura2026!',
          role: 'BUS',
        })
        .expect(201);

      const created = res.body as { id: string; email: string; role: string };
      createdUserIds.push(created.id);
      expect(created.role).toBe('BUS');
      expect(created.email).toBe(newBusEmail);

      // Verificar registro en auditoría
      const auditRows = await db
        .select()
        .from(securityAuditLogs)
        .where(eq(securityAuditLogs.targetId, created.id));

      expect(auditRows.length).toBeGreaterThan(0);
      expect(auditRows[0].eventType).toBe('USER_CREATED');
      expect(auditRows[0].outcome).toBe('SUCCESS');
    });
  });

  describe('GET y PATCH /api/v1/admin/users/:userId', () => {
    it('debe consultar un usuario por ID (200 o 404)', async () => {
      const res = await request(app.getHttpServer())
        .get(`/api/v1/admin/users/${standardUser.id}`)
        .set('Authorization', `Bearer ${adminUser.token}`)
        .expect(200);

      const body = res.body as { id: string; email: string };
      expect(body.id).toBe(standardUser.id);
      expect(body.email).toBe(standardUser.email);

      await request(app.getHttpServer())
        .get('/api/v1/admin/users/00000000-0000-4000-8000-000000000000')
        .set('Authorization', `Bearer ${adminUser.token}`)
        .expect(404);
    });

    it('debe rechazar con 409 al intentar degradar o desactivar al último ADMIN activo', async () => {
      // Para aislar esta prueba sin depender de otros admins preexistentes,
      // desactivamos temporalmente cualquier otro ADMIN activo en la BD
      const otherAdmins = await db
        .select({ id: users.id })
        .from(users)
        .where(
          and(
            eq(users.role, 'ADMIN'),
            eq(users.isActive, true),
            sql`${users.id} != ${adminUser.id}`,
          ),
        );

      const otherAdminIds = otherAdmins.map((a) => a.id);
      if (otherAdminIds.length > 0) {
        await db
          .update(users)
          .set({ isActive: false })
          .where(inArray(users.id, otherAdminIds));
      }

      try {
        // Ahora adminUser es garantizadamente el único ADMIN activo
        await request(app.getHttpServer())
          .patch(`/api/v1/admin/users/${adminUser.id}`)
          .set('Authorization', `Bearer ${adminUser.token}`)
          .send({ role: 'USUARIO' })
          .expect(409);

        await request(app.getHttpServer())
          .patch(`/api/v1/admin/users/${adminUser.id}`)
          .set('Authorization', `Bearer ${adminUser.token}`)
          .send({ isActive: false })
          .expect(409);
      } finally {
        // Restaurar estado activo de los otros admins
        if (otherAdminIds.length > 0) {
          await db
            .update(users)
            .set({ isActive: true })
            .where(inArray(users.id, otherAdminIds));
        }
      }
    });

    it('al cambiar rol o desactivar: revocar refresh_tokens y cerrar WebSocket (4001)', async () => {
      const toRevokeEmail = `revocar.${runTag}@ejemplo.invalid`;
      const createdRes = await request(app.getHttpServer())
        .post('/api/v1/admin/users')
        .set('Authorization', `Bearer ${adminUser.token}`)
        .send({
          name: 'Estudiante Para Revocar',
          email: toRevokeEmail,
          password: 'ClaveSegura2026!',
          role: 'USUARIO',
        })
        .expect(201);

      const targetUser = createdRes.body as { id: string; email: string };
      createdUserIds.push(targetUser.id);

      // Iniciar sesión con este usuario
      const loginRes = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({
          email: toRevokeEmail,
          password: 'ClaveSegura2026!',
        });
      const tokens = loginRes.body as {
        accessToken: string;
        refreshToken: string;
      };

      // Abrir socket WS con su accessToken
      const { ws, firstMessage } = await openWsWithHeader(
        wsUrl,
        tokens.accessToken,
      );
      expect(firstMessage?.type).toBe('auth.ok');

      let closedCode: number | undefined;
      const closePromise = new Promise<void>((resolve) => {
        ws.once('close', (code) => {
          closedCode = code;
          resolve();
        });
      });

      // Modificar rol con el admin
      await request(app.getHttpServer())
        .patch(`/api/v1/admin/users/${targetUser.id}`)
        .set('Authorization', `Bearer ${adminUser.token}`)
        .send({ role: 'BUS' })
        .expect(200);

      // Esperar cierre del socket
      await closePromise;
      expect(closedCode).toBe(4001);

      // Verificar que el refresh token fue revocado
      const rtList = await db
        .select()
        .from(refreshTokens)
        .where(eq(refreshTokens.userId, targetUser.id));

      expect(rtList.length).toBeGreaterThan(0);
      expect(rtList.every((r) => r.revokedAt !== null)).toBe(true);

      // Intentar usar el refresh token revocado debe fallar
      await request(app.getHttpServer())
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: tokens.refreshToken })
        .expect(401);

      // Verificar auditoría de ROLE_CHANGED
      const roleAudit = await db
        .select()
        .from(securityAuditLogs)
        .where(eq(securityAuditLogs.targetId, targetUser.id));

      const event = roleAudit.find((a) => a.eventType === 'ROLE_CHANGED');
      expect(event).toBeDefined();
      expect(event?.outcome).toBe('SUCCESS');
    });
  });

  describe('Integridad y privacidad', () => {
    it('la auditoría de altas no guarda el correo de la cuenta creada', async () => {
      const auditedEmail = `cuenta.auditada.${runTag}@ejemplo.invalid`;
      const res = await request(app.getHttpServer())
        .post('/api/v1/admin/users')
        .set('Authorization', `Bearer ${adminUser.token}`)
        .send({
          name: 'Cuenta Auditada',
          email: auditedEmail,
          password: 'ClaveSegura2026!',
          role: 'USUARIO',
        })
        .expect(201);
      const created = res.body as { id: string };
      createdUserIds.push(created.id);

      const [row] = await db
        .select()
        .from(securityAuditLogs)
        .where(eq(securityAuditLogs.targetId, created.id));
      expect(row?.targetType).toBe('user');
      expect(JSON.stringify(row?.metadataJson)).not.toContain('@');
    });

    it('dos degradaciones simultáneas de administradores no dejan el sistema sin ninguno', async () => {
      const service = app.get(AdminUsersService);
      const pool = app.get<Pool>(PG_POOL);
      const [segundo] = await db
        .insert(users)
        .values({
          name: `Admin Secundario ${runTag}`,
          email: `admin.secundario.${runTag}@ejemplo.invalid`,
          passwordHash: await hashPassword(passwordPlain),
          role: 'ADMIN',
          isActive: true,
        })
        .returning();
      createdUserIds.push(segundo.id);

      // Para asegurar que exactamente queden dos admins activos antes del test concurrente,
      // desactivamos temporalmente cualquier otro admin adicional que haya quedado de otras suites
      const otherAdmins = await db
        .select({ id: users.id })
        .from(users)
        .where(
          and(
            eq(users.role, 'ADMIN'),
            eq(users.isActive, true),
            sql`${users.id} NOT IN (${adminUser.id}, ${segundo.id})`,
          ),
        );
      const otherAdminIds = otherAdmins.map((a) => a.id);
      if (otherAdminIds.length > 0) {
        await db
          .update(users)
          .set({ isActive: false })
          .where(inArray(users.id, otherAdminIds));
      }

      // Una transacción concurrente degrada al segundo administrador y queda
      // abierta (sin confirmar) mientras el servicio degrada al primero.
      const concurrente = await pool.connect();
      try {
        await concurrente.query('BEGIN');
        await concurrente.query(
          "UPDATE users SET role = 'USUARIO' WHERE id = $1",
          [segundo.id],
        );

        const degradacion = service
          .updateUser(
            adminUser.id,
            { role: 'USUARIO' },
            {
              userId: segundo.id,
              role: 'ADMIN',
              email: 'actor@ejemplo.invalid',
              name: 'Actor',
            },
          )
          .then(
            () => 'ok' as const,
            (error: unknown) => error,
          );

        // Da tiempo a que el servicio llegue a su consulta de administradores.
        await new Promise((resolve) => setTimeout(resolve, 500));
        await concurrente.query('COMMIT');

        // Con el bloqueo, el servicio esperó a la otra transacción, vio que ya
        // solo quedaba un administrador y rechazó la degradación.
        expect(await degradacion).toBeInstanceOf(ConflictException);
      } finally {
        concurrente.release();
        if (otherAdminIds.length > 0) {
          await db
            .update(users)
            .set({ isActive: true })
            .where(inArray(users.id, otherAdminIds));
        }
      }

      const activos = await db
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.role, 'ADMIN'), eq(users.isActive, true)));
      expect(activos.map((a) => a.id)).toContain(adminUser.id);
    });
  });
});
