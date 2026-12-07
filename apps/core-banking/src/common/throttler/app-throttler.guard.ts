import { createHash } from 'node:crypto';
import { type ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  InjectThrottlerOptions,
  InjectThrottlerStorage,
  ThrottlerGuard,
  type ThrottlerLimitDetail,
  type ThrottlerModuleOptions,
  type ThrottlerStorage,
} from '@nestjs/throttler';
import { RATE_LIMIT_SCOPE_METADATA, type RateLimitScope } from './rate-limit.decorator';

@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  constructor(
    @InjectThrottlerOptions() options: ThrottlerModuleOptions,
    @InjectThrottlerStorage() storageService: ThrottlerStorage,
    reflector: Reflector,
  ) {
    super(options, storageService, reflector);
  }

  protected override generateKey(context: ExecutionContext, suffix: string, name: string): string {
    const scope =
      this.reflector.getAllAndOverride<RateLimitScope>(RATE_LIMIT_SCOPE_METADATA, [
        context.getHandler(),
        context.getClass(),
      ]) ?? 'endpoint';

    const rawKey =
      scope === 'global'
        ? `global-${name}-${suffix}`
        : `${context.getClass().name}-${context.getHandler().name}-${name}-${suffix}`;

    return createHash('sha256').update(rawKey).digest('hex');
  }

  protected override async throwThrottlingException(
    context: ExecutionContext,
    throttlerLimitDetail: ThrottlerLimitDetail,
  ): Promise<void> {
    if (this.commonOptions?.setHeaders !== false) {
      const { res } = this.getRequestResponse(context);
      const resetSeconds = Math.max(
        throttlerLimitDetail.timeToExpire,
        throttlerLimitDetail.timeToBlockExpire,
      );
      this.setResponseHeader(res, 'Retry-After', throttlerLimitDetail.timeToBlockExpire);
      this.setResponseHeader(res, `${this.headerPrefix}-Limit`, throttlerLimitDetail.limit);
      this.setResponseHeader(res, `${this.headerPrefix}-Remaining`, 0);
      this.setResponseHeader(res, `${this.headerPrefix}-Reset`, resetSeconds);
    }

    return super.throwThrottlingException(context, throttlerLimitDetail);
  }
}
