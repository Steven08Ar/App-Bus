import * as crypto from 'node:crypto';
import { Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { ConflictException, INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import request from 'supertest';
import { App } from 'supertest/types';
import WebSocket from 'ws';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { hashPassword } from '../src/auth/password.util';
import type { DrizzleDb } from '../src/db/database.module';
import { DRIZZLE_DB } from '../src/db/database.tokens';
import {
  privacyRequests,
  refreshTokens,
  securityAuditLogs,
  userConsents,
  users,
} from '../src/db/schema';
import type { PrivacyContributor } from '../src/privacy-registry/privacy-contributor';
import { PrivacyRegistry } from '../src/privacy-registry/privacy-registry.service';
import { RetentionService } from '../src/privacy/retention.service';

type Role = 'USUARIO' | 'ADMIN' | 'BUS';

interface TestUser {
  id: string;
  email: string;
  token: string;
}

const DAY = 24 * 60 * 60 * 1000;

describe('Privacidad: exportar, eliminar y retención (e2e)', () => {
  let app: INestApplication<App>;
  let db: DrizzleDb;
  let wsUrl: string;
  const run = crypto.randomBytes(4).toString('hex');
  const password = 'ClaveDePruebaPrivacidad123!';

  // Contribuyente de prueba que imita a otro módulo (viajes/abordajes).
  let failAnonymize = false;
  const anonymized: string[] = [];
  const testContributor: PrivacyContributor = {
    key: `prueba-${run}`,
    exportUserData: (userId) =>
      Promise.resolve({
        seccionDePrueba: [{ code: `PRUEBA-${userId.slice(0, 4)}` }],
      }),
    anonymizeUser: (userId) => {
      if (failAnonymize) {
        return Promise.reject(
          new ConflictException('El conductor tiene un viaje en curso'),
        );
      }
      anonymized.push(userId);
      return Promise.resolve();
    },
    purgeExpired: () => Promise.resolve(0),
  };

  async function createUser(label: string, role: Role): Promise<TestUser> {
    const email = `priv-${label}-${run}@ejemplo.invalid`;
    const [row] = await db
      .insert(users)
      .values({
        name: `Prueba ${label}`,
        email,
        passwordHash: await hashPassword(password),
        role,
        isActive: true,
      })
      .returning({ id: users.id });
    await db.insert(userConsents).values({
      userId: row.id,
      consentType: 'PRIVACY_POLICY',
      version: '0.1.0-borrador',
    });
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(200);
    return {
      id: row.id,
      email,
      token: (res.body as { accessToken: string }).accessToken,
    };
  }

  const auth = (u: TestUser) => ({ Authorization: `Bearer ${u.token}` });

  function hmac(email: string): string {
    return crypto
      .createHmac('sha256', process.env.PRIVACY_HMAC_SECRET ?? '')
      .update(email)
      .digest('hex');
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app, app.get(ConfigService));
    await app.listen(0, '127.0.0.1');
    const address = (app.getHttpServer() as unknown as Server).address();
    wsUrl = `ws://127.0.0.1:${(address as AddressInfo).port}/ws`;
    db = app.get<DrizzleDb>(DRIZZLE_DB);
    app.get(PrivacyRegistry).register(testContributor);
  });

  afterAll(async () => {
    await app.close();
  });

  describe('GET /me/privacy/export', () => {
    it('entrega los datos propios, las secciones de los módulos y deja evidencia', async () => {
      const titular = await createUser('export', 'USUARIO');
      const otro = await createUser('otro', 'USUARIO');

      const res = await request(app.getHttpServer())
        .get('/api/v1/me/privacy/export')
        .set(auth(titular))
        .expect(200);
      const body = res.body as Record<string, unknown> & {
        account: { id: string; email: string };
        consents: unknown[];
        activeSessionsCount: number;
        privacyRequests: Array<{ requestType: string; status: string }>;
      };

      expect(body.account.id).toBe(titular.id);
      expect(body.account.email).toBe(titular.email);
      expect(body.account).not.toHaveProperty('passwordHash');
      expect(body.consents).toHaveLength(1);
      expect(body.activeSessionsCount).toBeGreaterThanOrEqual(1);
      expect(body.privacyRequests).toEqual([
        expect.objectContaining({
          requestType: 'EXPORT',
          status: 'COMPLETADA',
        }),
      ]);
      // Sección de un módulo genérico, repartida en el nivel superior.
      expect(body.seccionDePrueba).toEqual([
        { code: `PRUEBA-${titular.id.slice(0, 4)}` },
      ]);
      // Secciones de los módulos reales de viajes y abordajes (vacías para esta persona).
      expect(body.assignedBuses).toEqual([]);
      expect(body.operatedTrips).toEqual([]);
      expect(body.boardings).toEqual([]);
      // Nunca aparecen datos de otra persona.
      const text = JSON.stringify(body);
      expect(text).not.toContain(otro.email);
      expect(text).not.toContain(otro.id);
      expect(text).not.toMatch(/password|token_?hash/i);

      const [audit] = await db
        .select()
        .from(securityAuditLogs)
        .where(
          and(
            eq(securityAuditLogs.eventType, 'PRIVACY_EXPORTED'),
            eq(securityAuditLogs.actorUserId, titular.id),
          ),
        );
      expect(audit).toBeDefined();
    });

    it('sin sesión responde 401', async () => {
      await request(app.getHttpServer())
        .get('/api/v1/me/privacy/export')
        .expect(401);
    });
  });

  describe('POST /me/privacy/delete', () => {
    it('rechaza contraseña incorrecta (401) y motivo de más de 300 caracteres (400)', async () => {
      const titular = await createUser('validacion', 'USUARIO');
      await request(app.getHttpServer())
        .post('/api/v1/me/privacy/delete')
        .set(auth(titular))
        .send({ currentPassword: 'ClaveIncorrecta123!' })
        .expect(401);
      await request(app.getHttpServer())
        .post('/api/v1/me/privacy/delete')
        .set(auth(titular))
        .send({ currentPassword: password, reason: 'x'.repeat(301) })
        .expect(400);
    });

    it('si un módulo no puede anonimizar, responde 409 y no cambia nada', async () => {
      const titular = await createUser('revertir', 'BUS');
      failAnonymize = true;
      try {
        await request(app.getHttpServer())
          .post('/api/v1/me/privacy/delete')
          .set(auth(titular))
          .send({ currentPassword: password })
          .expect(409);
      } finally {
        failAnonymize = false;
      }

      const [row] = await db
        .select()
        .from(users)
        .where(eq(users.id, titular.id));
      expect(row?.email).toBe(titular.email);
      expect(row?.isActive).toBe(true);
      const tokens = await db
        .select()
        .from(refreshTokens)
        .where(eq(refreshTokens.userId, titular.id));
      expect(tokens.some((t) => t.revokedAt === null)).toBe(true);
      const requests = await db
        .select()
        .from(privacyRequests)
        .where(eq(privacyRequests.subjectRefHash, hmac(titular.email)));
      expect(requests.filter((r) => r.requestType === 'DELETE')).toHaveLength(
        0,
      );
    });

    it('anonimiza la cuenta, desvincula todo, cierra sus sockets y deja evidencia sin el correo', async () => {
      const titular = await createUser('suprimir', 'USUARIO');
      // Un poco de historia previa vinculada a la persona.
      await request(app.getHttpServer())
        .get('/api/v1/me/privacy/export')
        .set(auth(titular))
        .expect(200);

      const ws = new WebSocket(wsUrl, { headers: auth(titular) });
      await new Promise<void>((resolve, reject) => {
        ws.once('message', () => resolve());
        ws.once('error', reject);
      });
      const closed = new Promise<number>((resolve) =>
        ws.once('close', (code) => resolve(code)),
      );

      const res = await request(app.getHttpServer())
        .post('/api/v1/me/privacy/delete')
        .set(auth(titular))
        .send({
          currentPassword: password,
          reason: 'Ya no uso el servicio (motivo que no debe guardarse)',
        })
        .expect(200);
      const body = res.body as { requestId: string; status: string };
      expect(body.status).toBe('COMPLETADA');
      expect(await closed).toBe(4001);
      expect(anonymized).toContain(titular.id);

      const [row] = await db
        .select()
        .from(users)
        .where(eq(users.id, titular.id));
      expect(row?.name).toBe('Cuenta eliminada');
      expect(row?.email).toBe(`deleted+${titular.id}@redacted.invalid`);
      expect(row?.isActive).toBe(false);

      const activeTokens = await db
        .select()
        .from(refreshTokens)
        .where(
          and(
            eq(refreshTokens.userId, titular.id),
            sql`${refreshTokens.revokedAt} IS NULL`,
          ),
        );
      expect(activeTokens).toHaveLength(0);
      const activeConsents = await db
        .select()
        .from(userConsents)
        .where(
          and(
            eq(userConsents.userId, titular.id),
            sql`${userConsents.revokedAt} IS NULL`,
          ),
        );
      expect(activeConsents).toHaveLength(0);

      // Ni la auditoría ni las solicitudes quedan vinculadas a la persona.
      const linkedAudit = await db
        .select()
        .from(securityAuditLogs)
        .where(eq(securityAuditLogs.actorUserId, titular.id));
      expect(linkedAudit).toHaveLength(0);
      const linkedRequests = await db
        .select()
        .from(privacyRequests)
        .where(eq(privacyRequests.userId, titular.id));
      expect(linkedRequests).toHaveLength(0);

      const [evidence] = await db
        .select()
        .from(privacyRequests)
        .where(eq(privacyRequests.id, body.requestId));
      expect(evidence).toMatchObject({
        userId: null,
        requestType: 'DELETE',
        status: 'COMPLETADA',
        reason: null,
        subjectRefHash: hmac(titular.email),
      });

      // El correo no queda en ninguna de estas tablas.
      const [found] = await db
        .execute<{ n: number }>(
          sql`
        SELECT (
          (SELECT count(*) FROM users WHERE email = ${titular.email}) +
          (SELECT count(*) FROM security_audit_logs WHERE metadata_json::text LIKE ${'%' + titular.email + '%'}) +
          (SELECT count(*) FROM privacy_requests WHERE coalesce(summary, '') LIKE ${'%' + titular.email + '%'})
        )::int AS n
      `,
        )
        .then((r) => r.rows);
      expect(found?.n).toBe(0);

      // Ya no puede iniciar sesión.
      await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: titular.email, password })
        .expect(401);

      const [deletedAudit] = await db
        .select()
        .from(securityAuditLogs)
        .where(
          and(
            eq(securityAuditLogs.eventType, 'PRIVACY_DELETED'),
            eq(securityAuditLogs.targetId, body.requestId),
          ),
        );
      expect(deletedAudit?.actorUserId).toBeNull();
    });

    it('impide eliminar al último administrador activo (409)', async () => {
      const admin = await createUser('ultimo-admin', 'ADMIN');
      // Se desactivan temporalmente los demás administradores activos.
      const others = await db
        .select({ id: users.id })
        .from(users)
        .where(
          and(
            eq(users.role, 'ADMIN'),
            eq(users.isActive, true),
            ne(users.id, admin.id),
          ),
        );
      const otherIds = others.map((o) => o.id);
      if (otherIds.length > 0) {
        await db
          .update(users)
          .set({ isActive: false })
          .where(inArray(users.id, otherIds));
      }
      try {
        await request(app.getHttpServer())
          .post('/api/v1/me/privacy/delete')
          .set(auth(admin))
          .send({ currentPassword: password })
          .expect(409);
        const [row] = await db
          .select()
          .from(users)
          .where(eq(users.id, admin.id));
        expect(row?.isActive).toBe(true);
      } finally {
        if (otherIds.length > 0) {
          await db
            .update(users)
            .set({ isActive: true })
            .where(inArray(users.id, otherIds));
        }
      }
    });
  });

  describe('GET /admin/privacy-requests', () => {
    it('solo para Administrador, sin correos ni motivos y con auditoría', async () => {
      const admin = await createUser('admin-lista', 'ADMIN');
      const usuario = await createUser('no-admin', 'USUARIO');

      await request(app.getHttpServer())
        .get('/api/v1/admin/privacy-requests')
        .set(auth(usuario))
        .expect(403);

      const res = await request(app.getHttpServer())
        .get('/api/v1/admin/privacy-requests?requestType=DELETE&limit=50')
        .set(auth(admin))
        .expect(200);
      const body = res.body as {
        items: Array<Record<string, unknown>>;
        total: number;
      };
      expect(body.total).toBeGreaterThanOrEqual(1);
      for (const item of body.items) {
        expect(item).not.toHaveProperty('reason');
        expect(item.requestType).toBe('DELETE');
      }
      expect(JSON.stringify(body)).not.toMatch(/@ejemplo\.invalid/);

      const [audit] = await db
        .select()
        .from(securityAuditLogs)
        .where(
          and(
            eq(securityAuditLogs.eventType, 'ADMIN_PRIVACY_READ'),
            eq(securityAuditLogs.actorUserId, admin.id),
          ),
        );
      expect(audit).toBeDefined();
    });
  });

  describe('Retención', () => {
    it('purga solo lo que superó su plazo', async () => {
      const titular = await createUser('retencion', 'USUARIO');
      const now = new Date();
      const ago = (days: number) => new Date(now.getTime() - days * DAY);
      const marker = `retencion-${run}`;

      const [oldToken] = await db
        .insert(refreshTokens)
        .values({
          userId: titular.id,
          tokenHash: crypto.randomBytes(32).toString('hex'),
          expiresAt: ago(20),
          revokedAt: ago(20),
        })
        .returning({ id: refreshTokens.id });
      const [freshToken] = await db
        .insert(refreshTokens)
        .values({
          userId: titular.id,
          tokenHash: crypto.randomBytes(32).toString('hex'),
          expiresAt: new Date(now.getTime() + DAY),
        })
        .returning({ id: refreshTokens.id });
      const [oldAudit] = await db
        .insert(securityAuditLogs)
        .values({
          eventType: 'PRUEBA_RETENCION',
          outcome: 'SUCCESS',
          metadataJson: { marker },
          createdAt: ago(200),
        })
        .returning({ id: securityAuditLogs.id });
      const [freshAudit] = await db
        .insert(securityAuditLogs)
        .values({
          eventType: 'PRUEBA_RETENCION',
          outcome: 'SUCCESS',
          metadataJson: { marker },
        })
        .returning({ id: securityAuditLogs.id });
      const [oldRequest] = await db
        .insert(privacyRequests)
        .values({
          subjectRefHash: hmac(`viejo-${marker}`),
          requestType: 'EXPORT',
          status: 'COMPLETADA',
          requestedAt: ago(400),
          completedAt: ago(400),
        })
        .returning({ id: privacyRequests.id });

      const result = await app.get(RetentionService).runOnce(now);
      expect(result.failed).toEqual([]);
      expect(result.byContributor.account).toBeGreaterThanOrEqual(3);

      const exists = async (table: 'rt' | 'audit' | 'pr', id: string) => {
        const rows =
          table === 'rt'
            ? await db
                .select()
                .from(refreshTokens)
                .where(eq(refreshTokens.id, id))
            : table === 'audit'
              ? await db
                  .select()
                  .from(securityAuditLogs)
                  .where(eq(securityAuditLogs.id, id))
              : await db
                  .select()
                  .from(privacyRequests)
                  .where(eq(privacyRequests.id, id));
        return rows.length === 1;
      };
      expect(await exists('rt', oldToken.id)).toBe(false);
      expect(await exists('rt', freshToken.id)).toBe(true);
      expect(await exists('audit', oldAudit.id)).toBe(false);
      expect(await exists('audit', freshAudit.id)).toBe(true);
      expect(await exists('pr', oldRequest.id)).toBe(false);
    });
  });
});
