import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { SecurityAuditService } from '../audit/security-audit.service';
import type { AuthenticatedUser } from '../auth/auth.types';
import type { DrizzleDb } from '../db/database.module';
import type { Transaction } from '../fleet/fleet-db';
import { AdminTripsService } from '../trips/admin-trips.service';
import { TripsPrivacyContributor } from '../trips/trips-privacy.contributor';
import { AdminBoardingsService } from './admin-boardings.service';

const admin: AuthenticatedUser = {
  userId: '11111111-1111-4111-8111-111111111111',
  role: 'ADMIN',
  email: 'administrador@ejemplo.invalid',
  name: 'Administrador ficticio',
};

describe('Consultas operativas', () => {
  function fixture() {
    const offset = jest.fn().mockResolvedValue([{ id: 'registro-ficticio' }]);
    const limit = jest.fn().mockReturnValue({ offset });
    const builder = {
      innerJoin: () => builder,
      leftJoin: () => builder,
      where: () => ({ orderBy: () => ({ limit }) }),
    };
    const select = jest
      .fn<unknown, [Record<string, unknown>]>()
      .mockReturnValue({ from: () => builder });
    const tx = {
      select,
      $count: () => Promise.resolve(8),
    } as unknown as Transaction;
    const transaction = jest.fn(
      (callback: (tx: Transaction) => Promise<unknown>) => callback(tx),
    );
    const db = { transaction } as unknown as DrizzleDb;
    const record = jest.fn().mockResolvedValue(undefined);
    const audit = { record } as unknown as SecurityAuditService;
    const config = new ConfigService({
      RETENTION_BOARDINGS_DAYS: 30,
      RETENTION_TRIP_OPERATOR_DAYS: 30,
    });
    return {
      transaction,
      record,
      select,
      limit,
      offset,
      boardings: new AdminBoardingsService(db, config, audit),
      trips: new AdminTripsService(
        db,
        audit,
        new TripsPrivacyContributor(db, config),
      ),
    };
  }

  it.each([
    ['boardings', 'ADMIN_BOARDINGS_READ'],
    ['trips', 'ADMIN_TRIPS_READ'],
  ] as const)(
    'pagina y audita %s con el DTO mínimo',
    async (name, eventType) => {
      const f = fixture();
      await expect(f[name].list({ page: 2, limit: 3 }, admin)).resolves.toEqual(
        {
          items: [{ id: 'registro-ficticio' }],
          total: 8,
          page: 2,
          limit: 3,
        },
      );
      expect(f.limit).toHaveBeenCalledWith(3);
      expect(f.offset).toHaveBeenCalledWith(3);
      const [projection] = f.select.mock.calls[0];
      for (const field of ['qrToken', 'qrJti', 'email', 'name']) {
        expect(projection).not.toHaveProperty(field);
      }
      expect(f.record).toHaveBeenCalledWith(
        expect.objectContaining({
          eventType,
          actorUserId: admin.userId,
          outcome: 'SUCCESS',
        }),
      );
    },
  );

  it.each(['boardings', 'trips'] as const)(
    'rechaza el rango invertido en %s antes de consultar',
    async (name) => {
      const f = fixture();
      await expect(
        f[name].list(
          {
            page: 1,
            limit: 20,
            from: '2026-11-28T00:00:00.000Z',
            to: '2026-11-27T00:00:00.000Z',
          },
          admin,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(f.transaction).not.toHaveBeenCalled();
      expect(f.record).not.toHaveBeenCalled();
    },
  );
});
