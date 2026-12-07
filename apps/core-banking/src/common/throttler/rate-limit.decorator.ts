import { applyDecorators, SetMetadata } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';

export const RATE_LIMIT_SCOPE_METADATA = 'RATE_LIMIT:SCOPE';

export type RateLimitScope = 'endpoint' | 'global';

export interface RateLimitTierOptions {
  limit?: number;
  ttl?: number;
  blockDuration?: number;
}

export interface RateLimitOptions {
  scope?: RateLimitScope;
  short?: RateLimitTierOptions;
  long?: RateLimitTierOptions;
}

export function RateLimit(options: RateLimitOptions): MethodDecorator & ClassDecorator {
  const decorators: Array<MethodDecorator & ClassDecorator> = [];

  if (options.scope !== undefined) {
    decorators.push(SetMetadata(RATE_LIMIT_SCOPE_METADATA, options.scope));
  }

  const throttleConfig: Record<string, RateLimitTierOptions> = {};
  if (options.short !== undefined) {
    throttleConfig.short = options.short;
  }
  if (options.long !== undefined) {
    throttleConfig.long = options.long;
  }

  if (Object.keys(throttleConfig).length > 0) {
    decorators.push(Throttle(throttleConfig));
  }

  return applyDecorators(...decorators);
}
