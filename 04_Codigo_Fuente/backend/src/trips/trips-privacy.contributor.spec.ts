import { ConflictException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { DrizzleDb } from '../db/database.module';
import { buses, trips } from '../db/schema';
import type { DrizzleTx } from '../privacy-registry/privacy-contributor';
import { TripsPrivacyContributor } from './trips-privacy.contributor';

describe('TripsPrivacyContributor', () => {
  function fixture(active: number) {
    const where = jest.fn().mockResolvedValue({ rowCount: 2 });
    const set = jest.fn().mockReturnValue({ where });
    const update = jest.fn().mockReturnValue({ set });
    const tx = {
      select: () => ({
        from: () => ({ where: () => ({ for: () => Promise.resolve([]) }) }),
      }),
      $count: () => Promise.resolve(active),
      delete: () => ({ where: () => Promise.resolve({ rowCount: 3 }) }),
      update,
    } as unknown as DrizzleTx;
    const db = {
      transaction: (callback: (tx: DrizzleTx) => Promise<unknown>) =>
        callback(tx),
    } as unknown as DrizzleDb;
    const config = new ConfigService({
      RETENTION_TRIP_OPERATOR_DAYS: 30,
      RETENTION_BUS_POSITIONS_DAYS: 30,
    });
    return {
      tx,
      update,
      set,
      contributor: new TripsPrivacyContributor(db, config),
    };
  }

  it('impide suprimir un operador con viaje abierto antes de modificar filas', async () => {
    const f = fixture(1);
    await expect(
      f.contributor.anonymizeUser('operador', f.tx),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(f.update).not.toHaveBeenCalled();
  });

  it('desvincula el historial y los buses en la transacción recibida', async () => {
    const f = fixture(0);
    await f.contributor.anonymizeUser('operador', f.tx);
    expect(f.update).toHaveBeenNthCalledWith(1, trips);
    expect(f.update).toHaveBeenNthCalledWith(2, buses);
    expect(f.set).toHaveBeenNthCalledWith(1, { operatorUserId: null });
    expect(f.set).toHaveBeenNthCalledWith(2, { assignedOperatorUserId: null });
  });

  it('cuenta posiciones borradas y viajes anonimizados', async () => {
    const f = fixture(0);
    await expect(
      f.contributor.purgeExpired(new Date('2026-11-01T00:00:00.000Z')),
    ).resolves.toBe(5);
    expect(f.set).toHaveBeenCalledWith({
      operatorUserId: null,
      lastPositionGeom: null,
      lastSnappedGeom: null,
    });
  });
});
