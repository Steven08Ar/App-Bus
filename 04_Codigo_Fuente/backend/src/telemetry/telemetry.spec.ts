import { UnprocessableEntityException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { DrizzleDb } from '../db/database.module';
import { OperatingArea } from '../fleet/spatial';
import { RouteEvents } from '../trips/route-events.service';
import { TelemetryService } from './telemetry.service';

describe('TelemetryService (Unit Tests)', () => {
  let telemetryService: TelemetryService;
  let publishMock: jest.Mock;
  let transactionMock: jest.Mock;

  beforeEach(() => {
    const mockConfig = {
      get: jest.fn((key: string, defaultValue?: number) => {
        const env: Record<string, number> = {
          GEO_MIN_LAT: 6.85,
          GEO_MAX_LAT: 7.35,
          GEO_MIN_LNG: -73.35,
          GEO_MAX_LNG: -72.95,
          TELEMETRY_STALE_SECONDS: 120,
        };
        return env[key] ?? defaultValue;
      }),
    } as unknown as ConfigService;

    const operatingArea = new OperatingArea(mockConfig);
    publishMock = jest.fn();
    transactionMock = jest.fn();

    const mockDb = {
      select: jest.fn(),
      transaction: transactionMock,
    } as unknown as DrizzleDb;

    const mockEvents = {
      publish: publishMock,
    } as unknown as RouteEvents;

    telemetryService = new TelemetryService(
      mockDb,
      mockConfig,
      operatingArea,
      mockEvents,
    );
  });

  const setTx = (tx: unknown) => {
    transactionMock.mockImplementation(
      async (cb: (txArg: unknown) => unknown) => {
        return await Promise.resolve(cb(tx));
      },
    );
  };

  const createMockTripChains = (existingPoint?: unknown) => ({
    operatorSelect: {
      from: jest.fn().mockReturnValue({
        where: jest.fn().mockReturnValue({
          for: jest.fn().mockResolvedValue([{ id: 'op-1' }]),
        }),
      }),
    },
    routeJoin: {
      from: jest.fn().mockReturnValue({
        innerJoin: jest.fn().mockReturnValue({
          where: jest.fn().mockReturnValue({
            for: jest.fn().mockResolvedValue([{ routeId: 'route-1' }]),
          }),
        }),
      }),
    },
    tripSelect: {
      from: jest.fn().mockReturnValue({
        where: jest.fn().mockReturnValue({
          for: jest.fn().mockResolvedValue([
            {
              id: 'trip-1',
              busId: 'bus-1',
              routeId: 'route-1',
              operatorUserId: 'op-1',
              status: 'EN_CURSO',
              startedAt: new Date(Date.now() - 3600000),
            },
          ]),
        }),
      }),
    },
    busSelect: {
      from: jest.fn().mockReturnValue({
        where: jest.fn().mockResolvedValue([{ code: 'BUS-01' }]),
      }),
    },
    existingSelect: {
      from: jest.fn().mockReturnValue({
        where: jest.fn().mockReturnValue({
          orderBy: jest.fn().mockReturnValue({
            limit: jest
              .fn()
              .mockResolvedValue(existingPoint ? [existingPoint] : []),
          }),
        }),
      }),
    },
  });

  describe('Validación de envolvente geográfica y precisión', () => {
    it('rechaza posición fuera de la envolvente geográfica de Bucaramanga', async () => {
      const chains = createMockTripChains();
      const tx = {
        select: jest
          .fn()
          .mockReturnValueOnce(chains.operatorSelect)
          .mockReturnValueOnce(chains.routeJoin)
          .mockReturnValueOnce(chains.tripSelect)
          .mockReturnValueOnce(chains.busSelect)
          .mockReturnValueOnce(chains.existingSelect),
      };
      setTx(tx);

      await expect(
        telemetryService.addOne('trip-1', 'op-1', {
          lat: 4.6097, // Bogotá, fuera de Bucaramanga
          lng: -74.0817,
          recordedAt: new Date().toISOString(),
        }),
      ).rejects.toThrow(UnprocessableEntityException);
    });

    it('rechaza posición con precisión mayor a 150 metros', async () => {
      const chains = createMockTripChains();
      const tx = {
        select: jest
          .fn()
          .mockReturnValueOnce(chains.operatorSelect)
          .mockReturnValueOnce(chains.routeJoin)
          .mockReturnValueOnce(chains.tripSelect)
          .mockReturnValueOnce(chains.busSelect)
          .mockReturnValueOnce(chains.existingSelect),
      };
      setTx(tx);

      await expect(
        telemetryService.addOne('trip-1', 'op-1', {
          lat: 7.1193,
          lng: -73.1227,
          accuracyMeters: 180, // > 150m
          recordedAt: new Date().toISOString(),
        }),
      ).rejects.toThrow(UnprocessableEntityException);
    });
  });

  describe('Control cinemático (Saltos imposibles > 40 m/s)', () => {
    it('rechaza punto si la velocidad implícita respecto al punto anterior supera 40 m/s (144 km/h)', async () => {
      const chains = createMockTripChains();
      const tx = {
        select: jest
          .fn()
          .mockReturnValueOnce(chains.operatorSelect)
          .mockReturnValueOnce(chains.routeJoin)
          .mockReturnValueOnce(chains.tripSelect)
          .mockReturnValueOnce(chains.busSelect)
          .mockReturnValueOnce(chains.existingSelect),
        execute: jest.fn().mockResolvedValue({
          rows: [{ preceding: true, speed: 45 }], // 45 m/s > 40 m/s
        }),
      };
      setTx(tx);

      await expect(
        telemetryService.addOne('trip-1', 'op-1', {
          lat: 7.125,
          lng: -73.1227,
          recordedAt: new Date().toISOString(),
        }),
      ).rejects.toThrow(UnprocessableEntityException);
    });
  });

  describe('Idempotencia por clientPointId', () => {
    it('ignora inserción duplicada y retorna el punto existente sin insertar de nuevo', async () => {
      const existingPoint = {
        id: 'point-uuid-1',
        tripId: 'trip-1',
        clientPointId: 'punto-repetido-123',
        lat: 7.119,
        lng: -73.122,
        recordedAt: new Date(),
      };

      const insertMock = jest.fn();
      const chains = createMockTripChains(existingPoint);

      const tx = {
        select: jest
          .fn()
          .mockReturnValueOnce(chains.operatorSelect)
          .mockReturnValueOnce(chains.routeJoin)
          .mockReturnValueOnce(chains.tripSelect)
          .mockReturnValueOnce(chains.busSelect)
          .mockReturnValueOnce(chains.existingSelect),
        insert: insertMock,
      };
      setTx(tx);

      const res = await telemetryService.addOne('trip-1', 'op-1', {
        lat: 7.119,
        lng: -73.122,
        clientPointId: 'punto-repetido-123',
        recordedAt: new Date().toISOString(),
      });

      expect(res.accepted).toBe(true);
      expect(res.duplicate).toBe(true);
      expect(insertMock).not.toHaveBeenCalled();
      expect(publishMock).not.toHaveBeenCalled();
    });
  });

  describe('Privacidad en la difusión del evento WebSocket (bus.position.updated)', () => {
    it('no incluye datos personales del conductor (operatorUserId, email, nombre) en el evento emitido', async () => {
      const stored = {
        id: 'point-new',
        tripId: 'trip-1',
        lat: 7.119,
        lng: -73.122,
        speedKmh: 25,
        headingDegrees: 90,
        accuracyMeters: 5,
        recordedAt: new Date(),
        createdAt: new Date(),
        clientPointId: 'c-unique',
        snappedPosition: { lat: 7.119, lng: -73.122 },
        routeProgress: 0.1,
        offRoute: false,
      };

      const chains = createMockTripChains();

      const tx = {
        select: jest
          .fn()
          .mockReturnValueOnce(chains.operatorSelect)
          .mockReturnValueOnce(chains.routeJoin)
          .mockReturnValueOnce(chains.tripSelect)
          .mockReturnValueOnce(chains.busSelect)
          .mockReturnValueOnce(chains.existingSelect),
        execute: jest.fn().mockResolvedValue({
          rows: [{ preceding: true, speed: 10 }], // 10 m/s < 40 m/s
        }),
        insert: jest.fn().mockReturnValue({
          values: jest.fn().mockReturnValue({
            returning: jest.fn().mockResolvedValue([stored]),
          }),
        }),
        update: jest.fn().mockReturnValue({
          set: jest.fn().mockReturnValue({
            where: jest.fn().mockResolvedValue([]),
          }),
        }),
      };
      setTx(tx);

      await telemetryService.addOne('trip-1', 'op-1', {
        lat: 7.119,
        lng: -73.122,
        recordedAt: new Date().toISOString(),
      });

      expect(publishMock).toHaveBeenCalledWith(
        'route-1',
        'bus.position.updated',
        expect.objectContaining({
          tripId: 'trip-1',
          busId: 'bus-1',
          busCode: 'BUS-01',
        }),
      );

      const publishedCalls = publishMock.mock.calls as unknown[][];
      const publishedPayload = (publishedCalls[0] ?? [])[2] as Record<
        string,
        unknown
      >;
      expect(publishedPayload).not.toHaveProperty('operatorUserId');
      expect(publishedPayload).not.toHaveProperty('operatorEmail');
      expect(publishedPayload).not.toHaveProperty('operatorName');
    });
  });
});
