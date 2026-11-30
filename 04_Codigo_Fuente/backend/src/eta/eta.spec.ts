import { NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { DrizzleDb } from '../db/database.module';
import { EtaService } from './eta.service';

describe('EtaService (Unit Tests)', () => {
  let etaService: EtaService;
  let transactionMock: jest.Mock;

  beforeEach(() => {
    const mockConfig = {
      get: jest.fn((key: string, defaultValue?: number) => {
        if (key === 'TELEMETRY_STALE_SECONDS') return 120;
        return defaultValue;
      }),
    } as unknown as ConfigService;

    transactionMock = jest.fn();
    const mockDb = {
      transaction: transactionMock,
    } as unknown as DrizzleDb;

    etaService = new EtaService(mockDb, mockConfig);
  });

  const setTx = (tx: unknown) => {
    transactionMock.mockImplementation(
      async (cb: (txArg: unknown) => unknown) => {
        return await Promise.resolve(cb(tx));
      },
    );
  };

  describe('forStop (Estimación de tiempo de llegada)', () => {
    it('rechaza con NotFoundException si la parada no existe o no está activa', async () => {
      const tx = {
        select: jest.fn().mockReturnValue({
          from: jest.fn().mockReturnValue({
            where: jest.fn().mockResolvedValue([]),
          }),
        }),
      };
      setTx(tx);

      await expect(
        etaService.forStop('00000000-0000-4000-8000-000000000001'),
      ).rejects.toThrow(NotFoundException);
    });

    it('calcula ETA con velocidad suavizada (POSTGIS_EMA) cuando la telemetría es fresca y el bus va en ruta', async () => {
      const now = new Date();
      const mockStop = {
        id: 'stop-1',
        code: 'P-01',
        name: 'Parada Uno',
        location: { lat: 7.119, lng: -73.122 },
      };

      const mockRow = {
        tripId: 'trip-1',
        busId: 'bus-1',
        busCode: 'BUS-01',
        routeId: 'route-1',
        routeCode: 'R-01',
        routeName: 'Ruta Uno',
        distanceMeters: 500, // 500 metros
        lastPositionAt: new Date(now.getTime() - 5000), // Hace 5 segundos (fresco)
        speeds: [10, 10, 10], // Velocidad constante 10 m/s
        startedAt: new Date(now.getTime() - 600000),
        schedule: 300,
        offRoute: false,
      };

      const tx = {
        select: jest
          .fn()
          .mockReturnValueOnce({
            from: jest.fn().mockReturnValue({
              where: jest.fn().mockResolvedValue([mockStop]),
            }),
          })
          .mockReturnValueOnce({
            from: jest.fn().mockReturnValue({
              innerJoin: jest.fn().mockReturnValue({
                innerJoin: jest.fn().mockReturnValue({
                  innerJoin: jest.fn().mockReturnValue({
                    where: jest.fn().mockResolvedValue([mockRow]),
                  }),
                }),
              }),
            }),
          }),
      };
      setTx(tx);

      const res = await etaService.forStop('stop-1');
      expect(res.stop.id).toBe('stop-1');
      expect(res.arrivals).toHaveLength(1);
      const arrival = res.arrivals[0];
      expect(arrival.calculationMethod).toBe('POSTGIS_EMA');
      // 500 metros a 10 m/s = 50 segundos
      expect(arrival.etaSeconds).toBe(50);
      expect(arrival.estimatedArrivalAt).toBeInstanceOf(Date);
    });

    it('utiliza respaldo por horario (SCHEDULE_FALLBACK) cuando no hay telemetría de velocidad reciente', async () => {
      const now = new Date();
      const mockStop = {
        id: 'stop-1',
        code: 'P-01',
        name: 'Parada Uno',
        location: { lat: 7.119, lng: -73.122 },
      };

      const mockRow = {
        tripId: 'trip-2',
        busId: 'bus-2',
        busCode: 'BUS-02',
        routeId: 'route-1',
        routeCode: 'R-01',
        routeName: 'Ruta Uno',
        distanceMeters: 800,
        lastPositionAt: null, // Sin telemetría aún
        speeds: null,
        startedAt: new Date(now.getTime() - 60000), // Inició hace 60 segundos
        schedule: 180, // Horario previsto: a los 180 s del viaje
        offRoute: false,
      };

      const tx = {
        select: jest
          .fn()
          .mockReturnValueOnce({
            from: jest.fn().mockReturnValue({
              where: jest.fn().mockResolvedValue([mockStop]),
            }),
          })
          .mockReturnValueOnce({
            from: jest.fn().mockReturnValue({
              innerJoin: jest.fn().mockReturnValue({
                innerJoin: jest.fn().mockReturnValue({
                  innerJoin: jest.fn().mockReturnValue({
                    where: jest.fn().mockResolvedValue([mockRow]),
                  }),
                }),
              }),
            }),
          }),
      };
      setTx(tx);

      const res = await etaService.forStop('stop-1');
      expect(res.arrivals).toHaveLength(1);
      const arrival = res.arrivals[0];
      expect(arrival.calculationMethod).toBe('SCHEDULE_FALLBACK');
      // scheduledSeconds = (-60000 / 1000) + 180 = 120 segundos
      expect(arrival.etaSeconds).toBe(120);
    });

    it('utiliza método DEGRADED_OFF_ROUTE cuando el bus tiene posición fresca pero está desviado de la ruta', async () => {
      const now = new Date();
      const mockStop = {
        id: 'stop-1',
        code: 'P-01',
        name: 'Parada Uno',
        location: { lat: 7.119, lng: -73.122 },
      };

      const mockRow = {
        tripId: 'trip-3',
        busId: 'bus-3',
        busCode: 'BUS-03',
        routeId: 'route-1',
        routeCode: 'R-01',
        routeName: 'Ruta Uno',
        distanceMeters: 600,
        lastPositionAt: new Date(now.getTime() - 10000), // Hace 10 s
        speeds: [12, 12],
        startedAt: new Date(now.getTime() - 30000),
        schedule: 120,
        offRoute: true, // Desviado de ruta
      };

      const tx = {
        select: jest
          .fn()
          .mockReturnValueOnce({
            from: jest.fn().mockReturnValue({
              where: jest.fn().mockResolvedValue([mockStop]),
            }),
          })
          .mockReturnValueOnce({
            from: jest.fn().mockReturnValue({
              innerJoin: jest.fn().mockReturnValue({
                innerJoin: jest.fn().mockReturnValue({
                  innerJoin: jest.fn().mockReturnValue({
                    where: jest.fn().mockResolvedValue([mockRow]),
                  }),
                }),
              }),
            }),
          }),
      };
      setTx(tx);

      const res = await etaService.forStop('stop-1');
      expect(res.arrivals).toHaveLength(1);
      const arrival = res.arrivals[0];
      expect(arrival.calculationMethod).toBe('DEGRADED_OFF_ROUTE');
    });
  });
});
