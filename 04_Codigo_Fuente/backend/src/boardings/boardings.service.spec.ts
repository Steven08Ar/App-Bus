import { ServiceUnavailableException } from '@nestjs/common';
import type { SecurityAuditService } from '../audit/security-audit.service';
import type { AuthenticatedUser } from '../auth/auth.types';
import type { DrizzleDb } from '../db/database.module';
import type { Transaction } from '../fleet/fleet-db';
import type { QrKeysService } from '../qr/qr-keys.service';
import type { QrVerificationResult } from '../qr/qr-crypto';
import type { BoardingEventDto, BoardingStatus } from './boardings.dto';
import { BoardingsService } from './boardings.service';

const actor: AuthenticatedUser = {
  userId: '11111111-1111-4111-8111-111111111111',
  role: 'BUS',
  email: 'operador@ejemplo.invalid',
  name: 'Operador ficticio',
};
const tripId = '22222222-2222-4222-8222-222222222222';
const passengerId = '33333333-3333-4333-8333-333333333333';

describe('BoardingsService', () => {
  const now = new Date('2026-11-01T12:00:00.000Z');
  const item: BoardingEventDto = {
    clientEventId: '44444444-4444-4444-8444-444444444444',
    tripId,
    scannedAt: now.toISOString(),
    qrToken: 'qr-ficticio',
  };

  function fixture() {
    const count = jest.fn<Promise<number>, []>().mockResolvedValue(0);
    const lock = jest
      .fn<Promise<unknown[]>, []>()
      .mockResolvedValueOnce([{ id: actor.userId }])
      .mockResolvedValueOnce([
        {
          id: tripId,
          busId: 'bus',
          routeId: 'ruta',
          startedAt: new Date(+now - 60000),
          endedAt: null,
        },
      ])
      .mockResolvedValueOnce([{ status: 'ACTIVE', verifyUntil: null }])
      .mockResolvedValueOnce([{ id: passengerId }]);
    const returning = jest
      .fn<Promise<unknown[]>, []>()
      .mockResolvedValue([{ id: 'abordaje' }]);
    const where = () => ({ for: lock });
    const tx = {
      $count: count,
      select: () => ({ from: () => ({ where }) }),
      insert: () => ({
        values: () => ({ onConflictDoNothing: () => ({ returning }) }),
      }),
    };
    const db = {
      transaction: (callback: (t: Transaction) => Promise<unknown>) =>
        callback(tx as unknown as Transaction),
    };
    const verify = jest
      .fn<QrVerificationResult, [string, number]>()
      .mockReturnValue({
        valid: true,
        payload: {
          v: 1,
          sub: passengerId,
          jti: item.clientEventId,
          kid: 'k-prueba',
          iat: 1,
          exp: 61,
        },
      });
    const assertFeatureEnabled = jest.fn();
    const createVerifier = jest.fn().mockResolvedValue({ verify });
    const qr = {
      assertFeatureEnabled,
      createVerifier,
      getOfflineMaxSyncHours: () => 72,
    };
    const record = jest.fn().mockResolvedValue(undefined);
    const service = new BoardingsService(
      db as unknown as DrizzleDb,
      qr as unknown as QrKeysService,
      { record } as unknown as SecurityAuditService,
    );
    return {
      service,
      count,
      lock,
      returning,
      verify,
      record,
      assertFeatureEnabled,
      createVerifier,
    };
  }
  type Fixture = ReturnType<typeof fixture>;

  beforeEach(() => jest.useFakeTimers().setSystemTime(now));
  afterEach(() => jest.useRealTimers());

  const cases: [BoardingStatus, (f: Fixture) => void][] = [
    ['ACCEPTED', () => undefined],
    [
      'DUPLICATE_EVENT',
      ({ count }) => {
        count.mockResolvedValueOnce(1);
      },
    ],
    [
      'REJECTED_INVALID_TRIP',
      ({ lock }) => {
        lock
          .mockReset()
          .mockResolvedValueOnce([{ id: actor.userId }])
          .mockResolvedValueOnce([]);
      },
    ],
    [
      'REJECTED_SIGNATURE',
      ({ verify }) => {
        verify.mockReturnValue({
          valid: false,
          boardingStatus: 'REJECTED_SIGNATURE',
          reason: 'BAD_SIGNATURE',
        });
      },
    ],
    [
      'REJECTED_EXPIRED',
      ({ verify }) => {
        verify.mockReturnValue({
          valid: false,
          boardingStatus: 'REJECTED_EXPIRED',
          reason: 'EXPIRED',
        });
      },
    ],
    [
      'REJECTED_INACTIVE_USER',
      ({ lock }) => {
        lock
          .mockReset()
          .mockResolvedValueOnce([{ id: actor.userId }])
          .mockResolvedValueOnce([
            { id: tripId, startedAt: now, endedAt: null },
          ])
          .mockResolvedValueOnce([{ status: 'ACTIVE' }])
          .mockResolvedValueOnce([]);
      },
    ],
    [
      'REJECTED_REPLAY',
      ({ returning, count }) => {
        returning.mockResolvedValue([]);
        count
          .mockResolvedValueOnce(0)
          .mockResolvedValueOnce(0)
          .mockResolvedValueOnce(1);
      },
    ],
    [
      'REJECTED_DUPLICATE_IN_TRIP',
      ({ returning }) => {
        returning.mockResolvedValue([]);
      },
    ],
  ];

  it.each(cases)(
    'clasifica %s y devuelve el DTO mínimo',
    async (status, prepare) => {
      const f = fixture();
      prepare(f);
      const result = await f.service.sync([item], actor);
      expect(result.results[0]).toEqual({
        clientEventId: item.clientEventId,
        status,
        boardingId: status === 'ACCEPTED' ? 'abordaje' : null,
        reason:
          status === 'ACCEPTED' || status === 'DUPLICATE_EVENT'
            ? null
            : (expect.any(String) as unknown),
      });
      expect(result.processed).toBe(
        result.accepted + result.duplicates + result.rejected,
      );
      if (status === 'REJECTED_REPLAY') {
        expect(f.record).toHaveBeenCalledWith(
          expect.objectContaining({
            eventType: 'QR_REPLAY_DETECTED',
            outcome: 'BLOCKED',
          }),
        );
      } else {
        expect(f.record).not.toHaveBeenCalled();
      }
      if (status === 'DUPLICATE_EVENT' || status === 'REJECTED_INVALID_TRIP')
        expect(f.verify).not.toHaveBeenCalled();
    },
  );

  it('rechaza escaneos futuros aunque el QR sea válido', async () => {
    const f = fixture();
    const scannedAt = new Date(+now + 1).toISOString();
    const result = await f.service.sync([{ ...item, scannedAt }], actor);
    expect(result.results[0].status).toBe('REJECTED_EXPIRED');
    expect(f.verify).toHaveBeenCalledWith(item.qrToken, Date.parse(scannedAt));
    expect(f.returning).not.toHaveBeenCalled();
  });

  it('detiene el lote si la función está apagada', async () => {
    const f = fixture();
    f.assertFeatureEnabled.mockImplementation(() => {
      throw new ServiceUnavailableException();
    });
    await expect(f.service.sync([item], actor)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(f.createVerifier).not.toHaveBeenCalled();
  });
});
