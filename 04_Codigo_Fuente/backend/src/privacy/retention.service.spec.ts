import { ConfigService } from '@nestjs/config';
import type { PrivacyContributor } from '../privacy-registry/privacy-contributor';
import { PrivacyRegistry } from '../privacy-registry/privacy-registry.service';
import { RetentionService } from './retention.service';

function contributor(
  key: string,
  purge: (now: Date) => Promise<number>,
): PrivacyContributor {
  return {
    key,
    exportUserData: () => Promise.resolve(undefined),
    anonymizeUser: () => Promise.resolve(),
    purgeExpired: purge,
  };
}

const config = (values: Record<string, unknown>) =>
  ({ get: (key: string) => values[key] }) as unknown as ConfigService;

describe('RetentionService', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('suma lo purgado por cada contribuyente y pasa el mismo instante a todos', async () => {
    const registry = new PrivacyRegistry();
    const now = new Date('2026-12-01T03:00:00Z');
    const a = jest.fn().mockResolvedValue(4);
    const b = jest.fn().mockResolvedValue(6);
    registry.register(contributor('account', a));
    registry.register(contributor('boardings', b));

    const result = await new RetentionService(registry, config({})).runOnce(
      now,
    );

    expect(a).toHaveBeenCalledWith(now);
    expect(b).toHaveBeenCalledWith(now);
    expect(result.total).toBe(10);
    expect(result.byContributor).toEqual({ account: 4, boardings: 6 });
    expect(result.failed).toEqual([]);
  });

  it('si un contribuyente falla, sigue con los demás y lo informa', async () => {
    const registry = new PrivacyRegistry();
    registry.register(
      contributor('roto', () => Promise.reject(new Error('fallo de prueba'))),
    );
    registry.register(contributor('bien', () => Promise.resolve(2)));

    const result = await new RetentionService(registry, config({})).runOnce();

    expect(result.failed).toEqual(['roto']);
    expect(result.total).toBe(2);
  });

  it('no programa nada si RETENTION_JOB_ENABLED es false', () => {
    jest.useFakeTimers();
    const registry = new PrivacyRegistry();
    const purge = jest.fn().mockResolvedValue(0);
    registry.register(contributor('account', purge));
    const service = new RetentionService(
      registry,
      config({ RETENTION_JOB_ENABLED: false }),
    );

    service.onModuleInit();
    jest.advanceTimersByTime(48 * 60 * 60 * 1000);

    expect(purge).not.toHaveBeenCalled();
  });

  it('se ejecuta poco después de arrancar y luego en cada intervalo', async () => {
    jest.useFakeTimers();
    const registry = new PrivacyRegistry();
    const purge = jest.fn().mockResolvedValue(0);
    registry.register(contributor('account', purge));
    const service = new RetentionService(
      registry,
      config({ RETENTION_JOB_INTERVAL_MINUTES: 60 }),
    );

    service.onModuleInit();
    await jest.advanceTimersByTimeAsync(60_000);
    expect(purge).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(60 * 60_000);
    expect(purge).toHaveBeenCalledTimes(2);

    service.onModuleDestroy();
    await jest.advanceTimersByTimeAsync(10 * 60 * 60_000);
    expect(purge).toHaveBeenCalledTimes(2);
  });
});
