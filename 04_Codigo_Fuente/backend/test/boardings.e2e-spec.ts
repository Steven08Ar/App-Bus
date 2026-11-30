import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { ConflictException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { and, eq, inArray, sql } from 'drizzle-orm';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import type { Role } from '../src/auth/auth.types';
import { hashPassword } from '../src/auth/password.util';
import type {
  BoardingBatchResponse,
  BoardingEventDto,
} from '../src/boardings/boardings.dto';
import { BoardingsPrivacyContributor } from '../src/boardings/boardings-privacy.contributor';
import type { DrizzleDb } from '../src/db/database.module';
import { DRIZZLE_DB } from '../src/db/database.tokens';
import {
  boardings,
  busPositions,
  buses,
  routes,
  securityAuditLogs,
  stops,
  trips,
  users,
} from '../src/db/schema';
import { PrivacyRegistry } from '../src/privacy-registry/privacy-registry.service';
import { signQrToken } from '../src/qr/qr-crypto';
import { QrKeysService } from '../src/qr/qr-keys.service';
import { TripsPrivacyContributor } from '../src/trips/trips-privacy.contributor';

describe('Abordajes QR, consultas administrativas y privacidad', () => {
  let app: INestApplication<App>;
  let db: DrizzleDb;
  let config: ConfigService;
  let keys: QrKeysService;
  const ids: string[] = [];
  const routeIds: string[] = [];
  const busIds: string[] = [];
  const stopIds: string[] = [];
  const tag = randomUUID().slice(0, 8);
  const minute = 60000;
  const day = 86400000;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication({ logger: false });
    config = app.get(ConfigService);
    configureApp(app, config, { enableSwagger: false });
    await app.init();
    db = app.get<DrizzleDb>(DRIZZLE_DB);
    keys = app.get(QrKeysService);
  });

  afterAll(async () => {
    if (db) {
      if (routeIds.length) {
        await db.delete(boardings).where(inArray(boardings.routeId, routeIds));
        await db.delete(trips).where(inArray(trips.routeId, routeIds));
        await db.delete(routes).where(inArray(routes.id, routeIds));
      }
      if (busIds.length)
        await db.delete(buses).where(inArray(buses.id, busIds));
      if (stopIds.length)
        await db.delete(stops).where(inArray(stops.id, stopIds));
      if (ids.length) {
        await db
          .delete(securityAuditLogs)
          .where(inArray(securityAuditLogs.actorUserId, ids));
        await db.delete(users).where(inArray(users.id, ids));
      }
    }
    await app?.close();
  });

  async function user(role: Role, suffix: string, isActive = true) {
    const password = randomUUID();
    const email = `${suffix}-${tag}@ejemplo.invalid`;
    const [account] = await db
      .insert(users)
      .values({
        name: 'Cuenta ficticia',
        email,
        role,
        isActive,
        passwordHash: await hashPassword(password),
      })
      .returning({ id: users.id });
    ids.push(account.id);
    if (!isActive) return { id: account.id, token: '' };
    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(200);
    return {
      id: account.id,
      token: (login.body as { accessToken: string }).accessToken,
    };
  }

  it('valida cada resultado, controla la concurrencia y aplica los dos contribuyentes', async () => {
    const operator = await user('BUS', 'operador');
    const other = await user('BUS', 'otro-operador');
    const admin = await user('ADMIN', 'administrador');
    const passenger = await user('USUARIO', 'pasajero');
    const concurrent = await user('USUARIO', 'concurrente');
    const inactive = await user('USUARIO', 'inactivo', false);
    const api = request(app.getHttpServer());
    const auth = (test: request.Test, token = operator.token) =>
      test.set('Authorization', `Bearer ${token}`);
    const batch = (items: BoardingEventDto[], token = operator.token) =>
      auth(api.post('/api/v1/boardings/batch'), token).send({ items });
    const scan = new Date(Date.now() - 2000);
    const geometry = sql`ST_GeomFromText('LINESTRING(-73.12 7.1,-73.11 7.1)', 4326)`;
    const point = sql`ST_SetSRID(ST_MakePoint(-73.12, 7.1), 4326)`;

    const [route] = await db
      .insert(routes)
      .values({
        code: `R-${tag}`,
        name: 'Ruta ficticia',
        lengthMeters: 1100,
        pathGeom: geometry,
      })
      .returning({ id: routes.id });
    routeIds.push(route.id);
    const [bus] = await db
      .insert(buses)
      .values({
        code: `BUS-${tag}`,
        plate: `TST-${tag}`,
        assignedOperatorUserId: operator.id,
      })
      .returning({ id: buses.id });
    busIds.push(bus.id);
    const [stop] = await db
      .insert(stops)
      .values({
        code: `P-${tag}`,
        name: 'Parada ficticia',
        locationGeom: point,
      })
      .returning({ id: stops.id });
    stopIds.push(stop.id);
    const oldDate = new Date(+scan - 45 * day);
    const [active, closed, ancient] = await db
      .insert(trips)
      .values([
        {
          routeId: route.id,
          busId: bus.id,
          operatorUserId: operator.id,
          startedAt: new Date(+scan - 2 * minute),
        },
        {
          routeId: route.id,
          busId: bus.id,
          operatorUserId: operator.id,
          status: 'FINALIZADO',
          startedAt: new Date(+scan - 8 * minute),
          endedAt: new Date(+scan - minute),
        },
        {
          routeId: route.id,
          busId: bus.id,
          operatorUserId: operator.id,
          status: 'FINALIZADO',
          startedAt: oldDate,
          endedAt: new Date(+oldDate + minute),
          lastPositionGeom: point,
          lastSnappedGeom: point,
        },
      ])
      .returning({ id: trips.id });
    const key = await keys.getActiveSigningKey();
    function event(
      options: {
        tripId?: string;
        userId?: string;
        at?: Date;
        issued?: Date;
      } = {},
    ): BoardingEventDto {
      const {
        tripId = active.id,
        userId = passenger.id,
        at = scan,
        issued = at,
      } = options;
      const iat = Math.floor(+issued / 1000);
      return {
        clientEventId: randomUUID(),
        tripId,
        stopId: stop.id,
        wasOffline: true,
        scannedAt: at.toISOString(),
        qrToken: signQrToken(
          {
            v: 1,
            kid: key.kid,
            sub: userId,
            jti: randomUUID(),
            iat,
            exp: iat + 60,
          },
          key.privateKey,
        ),
      };
    }
    const accepted = event();
    await api
      .post('/api/v1/boardings/batch')
      .send({ items: [accepted] })
      .expect(401);
    await batch([accepted], passenger.token).expect(403);
    await batch([accepted], admin.token).expect(403);
    await batch([]).expect(400);
    await auth(api.post('/api/v1/boardings/batch'))
      .send({ items: [[]] })
      .expect(400);
    await batch(Array.from({ length: 201 }, () => accepted)).expect(400);
    config.set('FEATURE_QR_BOARDING_ENABLED', false);
    try {
      await batch([accepted]).expect(503);
    } finally {
      config.set('FEATURE_QR_BOARDING_ENABLED', true);
    }

    const unauthorizedTrip = await batch([accepted], other.token).expect(200);
    expect(
      (unauthorizedTrip.body as BoardingBatchResponse).results[0].status,
    ).toBe('REJECTED_INVALID_TRIP');
    const outcomes = await batch([
      accepted,
      { ...accepted, qrToken: 'qr-ficticio' },
      { ...accepted, clientEventId: randomUUID(), tripId: closed.id },
      event(),
      { ...event(), qrToken: 'qr-ficticio' },
      event({ issued: new Date(+scan - 3 * minute) }),
      event({ tripId: ancient.id, at: oldDate }),
      event({ at: new Date(+scan + minute) }),
      event({ userId: inactive.id }),
      event({ userId: operator.id }),
      event({ userId: randomUUID() }),
      event({ tripId: randomUUID() }),
      event({ at: new Date(+scan - 12 * minute) }),
    ]).expect(200);
    const answer = outcomes.body as BoardingBatchResponse;
    expect(answer).toMatchObject({
      processed: 13,
      accepted: 1,
      duplicates: 1,
      rejected: 11,
    });
    expect(answer.results.map(({ status }) => status)).toEqual([
      'ACCEPTED',
      'DUPLICATE_EVENT',
      'REJECTED_REPLAY',
      'REJECTED_DUPLICATE_IN_TRIP',
      'REJECTED_SIGNATURE',
      'REJECTED_EXPIRED',
      'REJECTED_EXPIRED',
      'REJECTED_EXPIRED',
      'REJECTED_INACTIVE_USER',
      'REJECTED_INACTIVE_USER',
      'REJECTED_INACTIVE_USER',
      'REJECTED_INVALID_TRIP',
      'REJECTED_INVALID_TRIP',
    ]);
    for (const result of answer.results) {
      expect(Object.keys(result).sort()).toEqual([
        'boardingId',
        'clientEventId',
        'reason',
        'status',
      ]);
    }
    const fullBatch = await batch(
      Array.from({ length: 200 }, () => accepted),
    ).expect(200);
    expect(fullBatch.body).toMatchObject({
      processed: 200,
      accepted: 0,
      duplicates: 200,
      rejected: 0,
    });
    const concurrentEvent = {
      ...event({ tripId: closed.id, userId: concurrent.id }),
      stopId: randomUUID(),
    };
    const racing = await Promise.all([
      batch([concurrentEvent]),
      batch([concurrentEvent]),
    ]);
    expect(
      racing
        .map(({ body }) => (body as BoardingBatchResponse).results[0].status)
        .sort(),
    ).toEqual(['ACCEPTED', 'DUPLICATE_EVENT']);
    expect(await db.$count(boardings, eq(boardings.routeId, route.id))).toBe(2);
    await keys.rotate(
      { graceHours: 0, emergencyRevokePrevious: true },
      { userId: admin.id, role: 'ADMIN' },
    );
    const revoked = await batch([event()]).expect(200);
    expect((revoked.body as BoardingBatchResponse).results[0].status).toBe(
      'REJECTED_SIGNATURE',
    );

    for (const path of ['/api/v1/admin/boardings', '/api/v1/admin/trips']) {
      await auth(api.get(path)).expect(403);
      await auth(api.get(path), passenger.token).expect(403);
      await auth(api.get(path), admin.token).query({ limit: 101 }).expect(400);
      await auth(api.get(path), admin.token)
        .query({ from: scan.toISOString(), to: oldDate.toISOString() })
        .expect(400);
    }
    const boardingList = await auth(
      api.get('/api/v1/admin/boardings'),
      admin.token,
    )
      .query({
        tripId: active.id,
        routeId: route.id,
        busId: bus.id,
        from: new Date(+scan - minute).toISOString(),
        to: scan.toISOString(),
        page: 1,
        limit: 1,
      })
      .expect(200);
    const listed = boardingList.body as { items: object[]; total: number };
    expect(listed.total).toBe(1);
    expect(listed.items[0]).toEqual({
      id: answer.results[0].boardingId,
      tripId: active.id,
      busCode: `BUS-${tag}`,
      routeCode: `R-${tag}`,
      passengerUserId: passenger.id,
      operatorUserId: operator.id,
      stopCode: `P-${tag}`,
      wasOffline: true,
      scannedAt: scan.toISOString(),
      syncedAt: expect.any(String) as unknown,
    });
    const tripList = await auth(api.get('/api/v1/admin/trips'), admin.token)
      .query({
        status: 'FINALIZADO',
        routeId: route.id,
        busId: bus.id,
        to: oldDate.toISOString(),
      })
      .expect(200);
    const listedTrips = tripList.body as { items: object[]; total: number };
    expect(listedTrips.total).toBe(1);
    expect(listedTrips.items[0]).toEqual({
      id: ancient.id,
      busId: bus.id,
      busCode: `BUS-${tag}`,
      plate: `TST-${tag}`,
      routeId: route.id,
      routeCode: `R-${tag}`,
      routeName: 'Ruta ficticia',
      operatorUserId: null,
      status: 'FINALIZADO',
      startedAt: oldDate.toISOString(),
      endedAt: new Date(+oldDate + minute).toISOString(),
      lastRouteFraction: null,
      lastPositionAt: null,
    });
    for (const [eventType, actor] of [
      ['ADMIN_BOARDINGS_READ', admin],
      ['ADMIN_TRIPS_READ', admin],
      ['QR_REPLAY_DETECTED', operator],
    ] as const) {
      expect(
        await db.$count(
          securityAuditLogs,
          and(
            eq(securityAuditLogs.eventType, eventType),
            eq(securityAuditLogs.actorUserId, actor.id),
          ),
        ),
      ).toBe(1);
    }

    const registry = app.get(PrivacyRegistry);
    const boardingPrivacy = app.get(BoardingsPrivacyContributor);
    const tripPrivacy = app.get(TripsPrivacyContributor);
    expect(registry.list()).toEqual(
      expect.arrayContaining([boardingPrivacy, tripPrivacy]),
    );
    const boardingExport = await boardingPrivacy.exportUserData(passenger.id);
    expect(boardingExport).toEqual([
      {
        boardingId: answer.results[0].boardingId,
        routeCode: `R-${tag}`,
        routeName: 'Ruta ficticia',
        busCode: `BUS-${tag}`,
        stopCode: `P-${tag}`,
        stopName: 'Parada ficticia',
        wasOffline: true,
        scannedAt: scan,
        syncedAt: expect.any(Date) as unknown,
      },
    ]);
    await expect(boardingPrivacy.exportUserData(operator.id)).resolves.toEqual(
      [],
    );
    const tripExport = await tripPrivacy.exportUserData(operator.id);
    expect(tripExport.operatedTrips.map(({ tripId }) => tripId)).toEqual([
      active.id,
      closed.id,
    ]);
    expect(tripExport.assignedBuses.map(({ busId }) => busId)).toEqual([
      bus.id,
    ]);
    expect(JSON.stringify(tripExport)).not.toContain(passenger.id);

    await expect(
      db.transaction(async (tx) => {
        await boardingPrivacy.anonymizeUser(operator.id, tx);
        await tripPrivacy.anonymizeUser(operator.id, tx);
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(
      await db.$count(
        boardings,
        and(
          eq(boardings.routeId, route.id),
          eq(boardings.operatorUserId, operator.id),
        ),
      ),
    ).toBe(2);
    await db
      .update(trips)
      .set({ status: 'FINALIZADO', endedAt: new Date() })
      .where(eq(trips.id, active.id));
    await db.transaction(async (tx) => {
      await boardingPrivacy.anonymizeUser(passenger.id, tx);
      await boardingPrivacy.anonymizeUser(operator.id, tx);
      await tripPrivacy.anonymizeUser(operator.id, tx);
    });
    await expect(boardingPrivacy.exportUserData(passenger.id)).resolves.toEqual(
      [],
    );
    await expect(tripPrivacy.exportUserData(operator.id)).resolves.toEqual({
      assignedBuses: [],
      operatedTrips: [],
    });
    expect(
      await db.$count(
        boardings,
        and(
          eq(boardings.routeId, route.id),
          eq(boardings.operatorUserId, operator.id),
        ),
      ),
    ).toBe(0);

    const [archived] = await db
      .insert(boardings)
      .values({
        clientEventId: randomUUID(),
        tripId: ancient.id,
        busId: bus.id,
        routeId: route.id,
        passengerUserId: passenger.id,
        operatorUserId: other.id,
        qrJti: randomUUID(),
        qrKid: key.kid,
        scannedAt: oldDate,
        syncedAt: oldDate,
      })
      .returning({ id: boardings.id });
    const [expiredPosition] = await db
      .insert(busPositions)
      .values({
        tripId: ancient.id,
        busId: bus.id,
        routeId: route.id,
        locationGeom: point,
        snappedGeom: point,
        routeFraction: 0,
        offRoute: false,
        recordedAt: oldDate,
        receivedAt: oldDate,
      })
      .returning({ id: busPositions.id });
    const hidden = await auth(api.get('/api/v1/admin/boardings'), admin.token)
      .query({ tripId: ancient.id })
      .expect(200);
    expect(hidden.body).toMatchObject({ total: 0, items: [] });
    expect(await boardingPrivacy.purgeExpired(new Date())).toBe(1);
    expect(await boardingPrivacy.purgeExpired(new Date())).toBe(0);
    const [anonymous] = await db
      .select()
      .from(boardings)
      .where(eq(boardings.id, archived.id));
    expect(anonymous).toMatchObject({
      passengerUserId: null,
      operatorUserId: null,
    });
    expect(await tripPrivacy.purgeExpired(new Date())).toBe(2);
    expect(await tripPrivacy.purgeExpired(new Date())).toBe(0);
    expect(
      await db.$count(busPositions, eq(busPositions.id, expiredPosition.id)),
    ).toBe(0);
    const [anonymizedTrip] = await db
      .select({
        operatorUserId: trips.operatorUserId,
        raw: trips.lastPositionGeom,
        snapped: trips.lastSnappedGeom,
      })
      .from(trips)
      .where(eq(trips.id, ancient.id));
    expect(anonymizedTrip).toEqual({
      operatorUserId: null,
      raw: null,
      snapped: null,
    });
  }, 30000);
});
