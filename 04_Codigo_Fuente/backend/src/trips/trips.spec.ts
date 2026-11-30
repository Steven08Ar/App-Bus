import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { DrizzleDb } from '../db/database.module';
import { RouteEvents } from './route-events.service';
import { TripsService } from './trips.service';

describe('TripsService (Unit Tests)', () => {
  let tripsService: TripsService;
  let publishMock: jest.Mock;
  let transactionMock: jest.Mock;

  beforeEach(() => {
    publishMock = jest.fn();
    transactionMock = jest.fn();

    const mockDb = {
      select: jest.fn(),
      transaction: transactionMock,
    } as unknown as DrizzleDb;

    const mockConfig = {
      get: jest.fn((key: string) => {
        if (key === 'BUS_LOCATION_CONSENT_VERSION') return '0.1.0-borrador';
        return undefined;
      }),
      getOrThrow: jest.fn((key: string) => {
        if (key === 'PRIVACY_POLICY_VERSION') return '0.1.0-borrador';
        throw new Error(`Config ${key} no definida`);
      }),
    } as unknown as ConfigService;

    const mockEvents = {
      publish: publishMock,
    } as unknown as RouteEvents;

    tripsService = new TripsService(mockDb, mockConfig, mockEvents);
  });

  const setTx = (tx: unknown) => {
    transactionMock.mockImplementation(
      async (cb: (txArg: unknown) => unknown) => {
        return await Promise.resolve(cb(tx));
      },
    );
  };

  describe('start (Inicio de viaje y validación de consentimiento)', () => {
    it('rechaza con ForbiddenException si el operador no tiene rol BUS activo', async () => {
      const tx = {
        select: jest.fn().mockReturnValue({
          from: jest.fn().mockReturnValue({
            where: jest.fn().mockReturnValue({
              for: jest.fn().mockResolvedValue([]),
            }),
          }),
        }),
      };
      setTx(tx);

      await expect(
        tripsService.start('00000000-0000-4000-8000-000000000001', {
          busId: '00000000-0000-4000-8000-000000000002',
          routeId: '00000000-0000-4000-8000-000000000003',
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('rechaza con ForbiddenException si el operador no tiene consentimiento BUS_LOCATION vigente', async () => {
      const tx = {
        select: jest
          .fn()
          .mockReturnValueOnce({
            from: jest.fn().mockReturnValue({
              where: jest.fn().mockReturnValue({
                for: jest.fn().mockResolvedValue([{ id: 'op-1' }]),
              }),
            }),
          })
          .mockReturnValueOnce({
            from: jest.fn().mockReturnValue({
              where: jest.fn().mockReturnValue({
                for: jest.fn().mockResolvedValue([]), // Sin consentimiento
              }),
            }),
          }),
      };
      setTx(tx);

      await expect(
        tripsService.start('00000000-0000-4000-8000-000000000001', {
          busId: '00000000-0000-4000-8000-000000000002',
          routeId: '00000000-0000-4000-8000-000000000003',
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('inicia el viaje y publica evento trip.started cuando tiene consentimiento y bus disponible', async () => {
      const mockTrip = {
        id: 'trip-1',
        busId: 'bus-1',
        routeId: 'route-1',
        operatorUserId: 'op-1',
        status: 'EN_CURSO',
        startedAt: new Date(),
        endedAt: null,
      };

      const tx = {
        select: jest
          .fn()
          .mockReturnValueOnce({
            from: jest.fn().mockReturnValue({
              where: jest.fn().mockReturnValue({
                for: jest.fn().mockResolvedValue([{ id: 'op-1' }]),
              }),
            }),
          })
          .mockReturnValueOnce({
            from: jest.fn().mockReturnValue({
              where: jest.fn().mockReturnValue({
                for: jest.fn().mockResolvedValue([{ id: 'consent-1' }]),
              }),
            }),
          })
          .mockReturnValueOnce({
            from: jest.fn().mockReturnValue({
              where: jest.fn().mockReturnValue({
                for: jest.fn().mockResolvedValue([
                  {
                    id: 'bus-1',
                    code: 'BUS-01',
                    isActive: true,
                    assignedOperatorUserId: null,
                  },
                ]),
              }),
            }),
          })
          .mockReturnValueOnce({
            from: jest.fn().mockReturnValue({
              where: jest.fn().mockReturnValue({
                for: jest
                  .fn()
                  .mockResolvedValue([{ id: 'route-1', isActive: true }]),
              }),
            }),
          }),
        insert: jest.fn().mockReturnValue({
          values: jest.fn().mockReturnValue({
            returning: jest.fn().mockResolvedValue([mockTrip]),
          }),
        }),
      };
      setTx(tx);

      const res = await tripsService.start('op-1', {
        busId: 'bus-1',
        routeId: 'route-1',
      });

      expect(res.id).toBe('trip-1');
      expect(publishMock).toHaveBeenCalledWith(
        'route-1',
        'trip.started',
        expect.objectContaining({
          tripId: 'trip-1',
          busId: 'bus-1',
          busCode: 'BUS-01',
          routeId: 'route-1',
        }),
      );
    });
  });

  describe('end (Finalización de viaje)', () => {
    it('rechaza con NotFoundException si el viaje no existe', async () => {
      const tx = {
        select: jest.fn().mockReturnValue({
          from: jest.fn().mockReturnValue({
            where: jest.fn().mockReturnValue({
              for: jest.fn().mockResolvedValue([]),
            }),
          }),
        }),
      };
      setTx(tx);

      await expect(
        tripsService.end(
          'trip-inexistente',
          { userId: 'op-1', role: 'BUS' },
          'FINALIZADO',
        ),
      ).rejects.toThrow(NotFoundException);
    });

    it('rechaza con ForbiddenException si un operador BUS intenta cerrar el viaje de otro conductor', async () => {
      const tx = {
        select: jest.fn().mockReturnValue({
          from: jest.fn().mockReturnValue({
            where: jest.fn().mockReturnValue({
              for: jest
                .fn()
                .mockResolvedValue([
                  { operatorUserId: 'otro-operador', status: 'EN_CURSO' },
                ]),
            }),
          }),
        }),
      };
      setTx(tx);

      await expect(
        tripsService.end(
          'trip-1',
          { userId: 'op-1', role: 'BUS' },
          'FINALIZADO',
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('rechaza con ConflictException si el viaje ya no está EN_CURSO', async () => {
      const tx = {
        select: jest.fn().mockReturnValue({
          from: jest.fn().mockReturnValue({
            where: jest.fn().mockReturnValue({
              for: jest
                .fn()
                .mockResolvedValue([
                  { operatorUserId: 'op-1', status: 'FINALIZADO' },
                ]),
            }),
          }),
        }),
      };
      setTx(tx);

      await expect(
        tripsService.end(
          'trip-1',
          { userId: 'op-1', role: 'BUS' },
          'FINALIZADO',
        ),
      ).rejects.toThrow(ConflictException);
    });
  });
});
