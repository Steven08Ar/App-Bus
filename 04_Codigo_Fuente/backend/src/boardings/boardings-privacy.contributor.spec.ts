import { ConfigService } from '@nestjs/config';
import type { DrizzleDb } from '../db/database.module';
import { boardings } from '../db/schema';
import type { DrizzleTx } from '../privacy-registry/privacy-contributor';
import { BoardingsPrivacyContributor } from './boardings-privacy.contributor';

describe('BoardingsPrivacyContributor', () => {
  const config = new ConfigService({ RETENTION_BOARDINGS_DAYS: 30 });

  it('desvincula por separado los roles de la persona en la transacción recibida', async () => {
    const set = jest.fn().mockReturnValue({ where: () => Promise.resolve() });
    const update = jest.fn().mockReturnValue({ set });
    const lock = jest.fn().mockResolvedValue([]);
    const tx = {
      select: () => ({ from: () => ({ where: () => ({ for: lock }) }) }),
      update,
    } as unknown as DrizzleTx;
    const contributor = new BoardingsPrivacyContributor(
      {} as DrizzleDb,
      config,
    );
    await contributor.anonymizeUser('persona-ficticia', tx);
    expect(lock).toHaveBeenCalledWith('no key update');
    expect(update).toHaveBeenNthCalledWith(1, boardings);
    expect(update).toHaveBeenNthCalledWith(2, boardings);
    expect(set).toHaveBeenNthCalledWith(1, { passengerUserId: null });
    expect(set).toHaveBeenNthCalledWith(2, { operatorUserId: null });
  });

  it('cuenta únicamente los abordajes anonimizados por retención', async () => {
    const set = jest
      .fn()
      .mockReturnValue({ where: () => Promise.resolve({ rowCount: 3 }) });
    const db = { update: () => ({ set }) } as unknown as DrizzleDb;
    const contributor = new BoardingsPrivacyContributor(db, config);
    await expect(
      contributor.purgeExpired(new Date('2026-11-01T00:00:00.000Z')),
    ).resolves.toBe(3);
    expect(set).toHaveBeenCalledWith({
      passengerUserId: null,
      operatorUserId: null,
    });
  });
});
