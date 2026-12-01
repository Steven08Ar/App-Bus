import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import WebSocket from 'ws';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { hashPassword } from '../src/auth/password.util';
import type { Role } from '../src/auth/auth.types';
import type { DrizzleDb } from '../src/db/database.module';
import { DRIZZLE_DB } from '../src/db/database.tokens';
import {
  buses,
  busPositions,
  routes,
  stops,
  trips,
  users,
} from '../src/db/schema';

interface Frame {
  type: string;
  data: Record<string, unknown>;
}

function waitForFrame(socket: WebSocket, type: string): Promise<Frame> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      socket.off('message', onMessage);
      reject(new Error(`No se recibió ${type}`));
    }, 3000);
    function onMessage(raw: WebSocket.RawData) {
      const text = Array.isArray(raw)
        ? Buffer.concat(raw).toString()
        : raw instanceof ArrayBuffer
          ? Buffer.from(new Uint8Array(raw)).toString()
          : raw.toString();
      const frame = JSON.parse(text) as Frame;
      if (frame.type !== type) return;
      clearTimeout(timeout);
      socket.off('message', onMessage);
      resolve(frame);
    }
    socket.on('message', onMessage);
  });
}

describe('Flota, viajes y telemetría con PostGIS', () => {
  let app: INestApplication;
  let server: Server;
  let db: DrizzleDb;
  const sockets: WebSocket[] = [];
  const tag = randomUUID().slice(0, 8);
  const routeCode = `R-${tag}`;
  const stopCode = `P-${tag}`;
  const busCode = `B-${tag}`;
  let routeId: string | undefined;
  let stopId: string | undefined;
  let busId: string | undefined;
  let spareBusId: string | undefined;
  const userIds: string[] = [];
  let privacyVersion: string;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication({ logger: false });
    const config = app.get(ConfigService);
    configureApp(app, config, { enableSwagger: false });
    await app.listen(0, '127.0.0.1');
    server = app.getHttpServer() as Server;
    db = app.get<DrizzleDb>(DRIZZLE_DB);
    privacyVersion = config.getOrThrow<string>('PRIVACY_POLICY_VERSION');
  });

  afterAll(async () => {
    for (const socket of sockets) socket.terminate();
    if (routeId) {
      await db.delete(trips).where(eq(trips.routeId, routeId));
      await db.delete(routes).where(eq(routes.id, routeId));
    }
    if (stopId) await db.delete(stops).where(eq(stops.id, stopId));
    if (busId) await db.delete(buses).where(eq(buses.id, busId));
    if (spareBusId) await db.delete(buses).where(eq(buses.id, spareBusId));
    for (const id of userIds) await db.delete(users).where(eq(users.id, id));
    await app?.close();
  });

  async function account(role: Role, suffix: string = role) {
    const email = `${suffix.toLowerCase()}-${tag}@ejemplo.invalid`;
    const password = randomUUID();
    const [user] = await db
      .insert(users)
      .values({
        name: 'Cuenta ficticia',
        email,
        passwordHash: await hashPassword(password),
        role,
        isActive: true,
      })
      .returning({ id: users.id });
    userIds.push(user.id);
    const response = await request(server)
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(200);
    return {
      id: user.id,
      token: (response.body as { accessToken: string }).accessToken,
    };
  }

  async function connect(token: string) {
    const { port } = server.address() as AddressInfo;
    const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    sockets.push(socket);
    await waitForFrame(socket, 'auth.ok');
    return socket;
  }

  it('administra flota, conserva cambios atómicos, publica GPS y estima llegadas', async () => {
    const [admin, operator, otherOperator, passenger] = await Promise.all([
      account('ADMIN'),
      account('BUS'),
      account('BUS', 'Otro'),
      account('USUARIO'),
    ]);
    const api = request(server);
    const auth = ({ token }: { token: string }) => `Bearer ${token}`;
    const authorize = (test: request.Test, user = admin) =>
      test.set('Authorization', auth(user));
    const geometry = {
      type: 'LineString',
      coordinates: [
        [-73.12, 7.1],
        [-73.11, 7.1],
      ],
    };
    const stopLocation = { lat: 7.1, lng: -73.112 };

    await authorize(api.post('/api/v1/admin/routes'), passenger)
      .send({ code: routeCode, name: 'Ruta ficticia', geometry })
      .expect(403);
    await authorize(api.post('/api/v1/admin/routes'))
      .send({
        code: routeCode,
        name: 'Ruta ficticia',
        geometry: {
          ...geometry,
          coordinates: [
            [-73.12, 7.1],
            [-73.12, 7.1],
          ],
        },
      })
      .expect(422);
    const newRoute = await authorize(api.post('/api/v1/admin/routes'))
      .send({ code: routeCode, name: 'Ruta ficticia', geometry })
      .expect(201);
    const route = newRoute.body as { id: string; lengthMeters: number };
    routeId = route.id;
    expect(route.lengthMeters).toBeGreaterThan(1000);
    const newStop = await authorize(api.post('/api/v1/admin/stops'))
      .send({ code: stopCode, name: 'Parada ficticia', location: stopLocation })
      .expect(201);
    const stop = newStop.body as { id: string };
    stopId = stop.id;

    const sequence = `/api/v1/admin/routes/${route.id}/stops`;
    const routeStop = {
      stopId: stop.id,
      sequence: 1,
      estimatedOffsetSeconds: 600,
    };
    const saved = await authorize(api.put(sequence))
      .send({ stops: [routeStop] })
      .expect(200);
    expect(saved.body).toEqual([
      expect.objectContaining({
        ...routeStop,
        lineFraction: expect.closeTo(0.8) as unknown,
      }),
    ]);
    await authorize(api.put(sequence))
      .send({ stops: [{ ...routeStop, stopId: randomUUID() }] })
      .expect(404);
    await authorize(api.put(sequence))
      .send({ stops: [{ ...routeStop, sequence: 2 }] })
      .expect(400);
    const routeStops = await authorize(
      api.get(`/api/v1/routes/${route.id}/stops`),
      passenger,
    ).expect(200);
    expect(routeStops.body).toEqual({
      routeId: route.id,
      items: saved.body as unknown,
    });
    for (const audience of [
      { path: '/api/v1/routes', user: passenger },
      { path: '/api/v1/admin/routes', user: admin },
    ]) {
      const catalog = await authorize(api.get(audience.path), audience.user)
        .query({ page: 1, limit: 100 })
        .expect(200);
      const { items } = catalog.body as {
        items: { id: string; stopsCount: number }[];
      };
      expect(items.find(({ id }) => id === route.id)?.stopsCount).toBe(1);
    }
    await authorize(api.patch(`/api/v1/admin/stops/${stop.id}`))
      .send({ location: { lat: 7.1, lng: -73.113 } })
      .expect(200);
    const detail = await authorize(
      api.get(`/api/v1/routes/${route.id}`),
      passenger,
    ).expect(200);
    expect(detail.body).toEqual(
      expect.objectContaining({
        stops: [
          expect.objectContaining({
            lineFraction: expect.closeTo(0.7) as unknown,
          }),
        ],
      }),
    );
    const nearby = await authorize(api.get('/api/v1/stops'), passenger)
      .query({ q: stopCode, ...stopLocation, radiusMeters: 150 })
      .expect(200);
    expect(nearby.body).toEqual(
      expect.objectContaining({
        total: 1,
        items: [
          expect.objectContaining({
            id: stop.id,
            distanceMeters: expect.any(Number) as unknown,
          }),
        ],
      }),
    );
    await authorize(api.get('/api/v1/stops'), passenger)
      .query({ lat: 7.1 })
      .expect(400);

    const busPayload = {
      code: busCode,
      plate: busCode.toLowerCase(),
      capacity: 40,
    };
    await authorize(api.post('/api/v1/admin/buses'))
      .send({ ...busPayload, assignedOperatorUserId: passenger.id })
      .expect(422);
    const newBus = await authorize(api.post('/api/v1/admin/buses'))
      .send({ ...busPayload, assignedOperatorUserId: operator.id })
      .expect(201);
    const bus = newBus.body as { id: string; plate: string };
    busId = bus.id;
    expect(bus.plate).toBe(busCode.toUpperCase());
    await authorize(api.post('/api/v1/admin/buses'))
      .send(busPayload)
      .expect(409);
    const spare = await authorize(api.post('/api/v1/admin/buses'))
      .send({ ...busPayload, code: `${busCode}-2`, plate: `${busCode}-2` })
      .expect(201);
    spareBusId = (spare.body as { id: string }).id;

    const start = (user = operator, id = bus.id) =>
      authorize(api.post('/api/v1/trips/start'), user).send({
        busId: id,
        routeId: route.id,
      });
    await start(passenger).expect(403);
    await start().expect(403);
    for (const user of [operator, otherOperator]) {
      await authorize(api.post('/api/v1/me/consents'), user)
        .send({ consentType: 'BUS_LOCATION', version: privacyVersion })
        .expect(201);
    }
    await start(otherOperator).expect(403);
    const reader = await connect(passenger.token);
    const routeSubscribed = waitForFrame(reader, 'route.subscribed');
    reader.send(
      JSON.stringify({ type: 'route.subscribe', data: { routeId: route.id } }),
    );
    expect((await routeSubscribed).data).toEqual({
      routeId: route.id,
      activeTripsCount: 0,
    });
    const startedEvent = waitForFrame(reader, 'trip.started');
    const competing = await Promise.all([start(), start()]);
    expect(competing.map(({ status }) => status).sort()).toEqual([201, 409]);
    const trip = competing.find(({ status }) => status === 201)!.body as {
      id: string;
    };
    expect((await startedEvent).data.tripId).toBe(trip.id);
    const active = await authorize(
      api.get('/api/v1/trips/active'),
      operator,
    ).expect(200);
    expect(active.body).toMatchObject({ activeTrip: { id: trip.id } });
    const otherActive = await authorize(
      api.get('/api/v1/trips/active'),
      otherOperator,
    ).expect(200);
    expect(otherActive.body).toMatchObject({ activeTrip: null });
    await start(operator, spareBusId).expect(409);
    await authorize(api.delete(`/api/v1/admin/buses/${bus.id}`)).expect(409);
    await authorize(api.patch(`/api/v1/admin/buses/${bus.id}`))
      .send({ isActive: false })
      .expect(409);
    const fallback = await authorize(
      api.get(`/api/v1/stops/${stop.id}/eta`),
      passenger,
    ).expect(200);
    expect(fallback.body).toEqual(
      expect.objectContaining({
        arrivals: [
          expect.objectContaining({ calculationMethod: 'SCHEDULE_FALLBACK' }),
        ],
      }),
    );

    const recordedAt = new Date(Date.now() - 3000);
    const position = {
      clientPointId: randomUUID(),
      lat: 7.1,
      lng: -73.12,
      speedMps: 10,
      recordedAt: recordedAt.toISOString(),
    };
    const positionsPath = `/api/v1/trips/${trip.id}/positions`;
    await authorize(api.post(positionsPath), otherOperator)
      .send(position)
      .expect(403);
    await authorize(api.post(positionsPath), operator)
      .send({ ...position, accuracyMeters: 151 })
      .expect(422);
    await authorize(api.post(positionsPath), operator)
      .send({ ...position, lat: 0 })
      .expect(422);

    const { port } = server.address() as AddressInfo;
    const sender = new WebSocket(`ws://127.0.0.1:${port}/ws`, {
      headers: { Authorization: auth(operator) },
    });
    sockets.push(sender);
    const update = waitForFrame(reader, 'bus.position.updated');
    const ack = waitForFrame(sender, 'bus.position.ack');
    sender.once('open', () => {
      sender.send(
        JSON.stringify({
          type: 'bus.position',
          data: { ...position, tripId: trip.id },
        }),
      );
    });
    expect((await ack).data).toEqual(
      expect.objectContaining({
        accepted: true,
        duplicate: false,
        tripId: trip.id,
      }),
    );
    const updateData = (await update).data;
    expect(updateData).toEqual(
      expect.objectContaining({ tripId: trip.id, offRoute: false, busCode }),
    );
    for (const key of ['operatorUserId', 'name', 'email'])
      expect(updateData).not.toHaveProperty(key);
    await authorize(api.post(positionsPath), operator)
      .send(position)
      .expect(201)
      .expect(({ body }) => expect(body).toHaveProperty('duplicate', true));

    const second = {
      ...position,
      lng: -73.1199,
      recordedAt: new Date(+recordedAt + 1000).toISOString(),
      clientPointId: randomUUID(),
    };
    const impossible = {
      ...second,
      lng: -73.11,
      recordedAt: new Date(+recordedAt + 2000).toISOString(),
      clientPointId: randomUUID(),
    };
    const nextUpdate = waitForFrame(reader, 'bus.position.updated');
    const batch = await authorize(api.post(`${positionsPath}/batch`), operator)
      .send({ positions: [impossible, second, position] })
      .expect(200);
    expect(batch.body).toEqual(
      expect.objectContaining({
        acceptedCount: 1,
        duplicateCount: 1,
        rejectedCount: 1,
      }),
    );
    expect((await nextUpdate).data.lastPositionAt).toBe(second.recordedAt);
    expect(
      await db.$count(busPositions, eq(busPositions.tripId, trip.id)),
    ).toBe(2);
    const live = await authorize(api.get('/api/v1/buses/live'), passenger)
      .query({ routeId: route.id })
      .expect(200);
    expect(live.body).toEqual(
      expect.objectContaining({
        items: [expect.objectContaining({ tripId: trip.id, stale: false })],
      }),
    );
    expect(JSON.stringify(live.body)).not.toMatch(/operatorUserId|email/);
    const eta = await authorize(
      api.get(`/api/v1/stops/${stop.id}/eta`),
      passenger,
    ).expect(200);
    expect(eta.body).toEqual(
      expect.objectContaining({
        arrivals: [
          expect.objectContaining({
            calculationMethod: 'POSTGIS_EMA',
            etaSeconds: expect.any(Number) as unknown,
          }),
        ],
      }),
    );
    await db
      .update(trips)
      .set({ lastPositionAt: new Date(Date.now() - 180000) })
      .where(eq(trips.id, trip.id));
    const stale = await authorize(api.get('/api/v1/buses/live'), passenger)
      .query({ routeId: route.id })
      .expect(200);
    expect(stale.body).toEqual(
      expect.objectContaining({
        items: [expect.objectContaining({ stale: true })],
      }),
    );

    const ended = waitForFrame(reader, 'trip.ended');
    await authorize(api.post(`/api/v1/trips/${trip.id}/end`))
      .send({})
      .expect(200);
    expect((await ended).data).toEqual(
      expect.objectContaining({ tripId: trip.id, status: 'FINALIZADO' }),
    );
    await authorize(api.post(positionsPath), operator).send(second).expect(409);
    await authorize(api.delete(`/api/v1/admin/buses/${bus.id}`)).expect(204);
    await authorize(api.get(`/api/v1/admin/buses/${bus.id}`))
      .expect(200)
      .expect(({ body }) => expect(body).toHaveProperty('isActive', false));
  }, 20000);
});
