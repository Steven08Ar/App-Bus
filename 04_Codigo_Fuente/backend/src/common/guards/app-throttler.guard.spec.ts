import { ExecutionContext } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { ThrottlerException, type ThrottlerStorage } from '@nestjs/throttler';
import {
  AppThrottlerGuard,
  ENDPOINT_RATE_LIMIT_KEY,
} from './app-throttler.guard';

describe('AppThrottlerGuard', () => {
  it('aplica límite específico por endpoint desde ConfigService', async () => {
    const increment = jest
      .fn()
      .mockResolvedValueOnce({
        totalHits: 1,
        timeToExpire: 60,
        isBlocked: false,
        timeToBlockExpire: 0,
      })
      .mockResolvedValueOnce({
        totalHits: 3,
        timeToExpire: 60,
        isBlocked: true,
        timeToBlockExpire: 60,
      });

    const storage = { increment } as unknown as ThrottlerStorage;
    const reflector = {
      getAllAndOverride: jest.fn((key: unknown) =>
        key === ENDPOINT_RATE_LIMIT_KEY
          ? { limitKey: 'THROTTLE_LOGIN_LIMIT', ttlMs: 60_000 }
          : undefined,
      ),
    } as unknown as Reflector;
    const configService = {
      getOrThrow: jest.fn().mockReturnValue(2),
    } as unknown as ConfigService;

    const guard = new AppThrottlerGuard(
      [{ ttl: 60_000, limit: 120 }],
      storage,
      reflector,
      configService,
    );
    await guard.onModuleInit();

    const header = jest.fn();
    const ctx = {
      switchToHttp: () => ({
        getRequest: () => ({ ip: '127.0.0.1', headers: {} }),
        getResponse: () => ({ header }),
      }),
      getHandler: () => (() => undefined) as unknown,
      getClass: () => class Dummy {} as unknown,
    } as unknown as ExecutionContext;

    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    await expect(guard.canActivate(ctx)).rejects.toThrow(ThrottlerException);
    expect(increment).toHaveBeenCalledWith(
      expect.any(String),
      60_000,
      2,
      60_000,
      'default',
    );
  });
});
