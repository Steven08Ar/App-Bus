import { Injectable, SetMetadata } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import {
  InjectThrottlerOptions,
  InjectThrottlerStorage,
  ThrottlerGuard,
  type ThrottlerModuleOptions,
  type ThrottlerRequest,
  type ThrottlerStorage,
} from '@nestjs/throttler';

export type RateLimitConfigKey =
  | 'THROTTLE_LOGIN_LIMIT'
  | 'THROTTLE_REGISTER_LIMIT'
  | 'THROTTLE_REFRESH_LIMIT'
  | 'THROTTLE_POLICY_VERSION_LIMIT';

export interface EndpointRateLimitMeta {
  limitKey: RateLimitConfigKey;
  ttlMs: number;
}

export const ENDPOINT_RATE_LIMIT_KEY = 'endpoint_rate_limit';

export const EndpointRateLimit = (
  limitKey: RateLimitConfigKey,
  ttlMs: number,
) =>
  SetMetadata(ENDPOINT_RATE_LIMIT_KEY, {
    limitKey,
    ttlMs,
  } satisfies EndpointRateLimitMeta);

@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  constructor(
    @InjectThrottlerOptions() options: ThrottlerModuleOptions,
    @InjectThrottlerStorage() storageService: ThrottlerStorage,
    reflector: Reflector,
    private readonly configService: ConfigService,
  ) {
    super(options, storageService, reflector);
  }

  protected override async handleRequest(
    requestProps: ThrottlerRequest,
  ): Promise<boolean> {
    const override = this.reflector.getAllAndOverride<
      EndpointRateLimitMeta | undefined
    >(ENDPOINT_RATE_LIMIT_KEY, [
      requestProps.context.getHandler(),
      requestProps.context.getClass(),
    ]);

    if (override) {
      const limit = this.configService.getOrThrow<number>(override.limitKey);
      return super.handleRequest({
        ...requestProps,
        limit,
        ttl: override.ttlMs,
        blockDuration: override.ttlMs,
      });
    }

    return super.handleRequest(requestProps);
  }
}
