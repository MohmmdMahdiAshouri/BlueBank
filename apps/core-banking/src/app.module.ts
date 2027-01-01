import { Module, type OnModuleInit } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR, HttpAdapterHost } from '@nestjs/core';
import { minutes, seconds, ThrottlerModule } from '@nestjs/throttler';
import type Redis from 'ioredis';
import { LoggerModule } from 'nestjs-pino';
import { GlobalExceptionFilter } from './common/filters/global-exception.filter';
import { DatabaseModule } from './common/database/database.module';
import { REDIS_CLIENT } from './common/redis/redis.constants';
import { RedisModule } from './common/redis/redis.module';
import { ResultInterceptor } from './common/result/result.interceptor';
import { AppThrottlerGuard } from './common/throttler/app-throttler.guard';
import { RedisThrottlerStorage } from './common/throttler/redis-throttler.storage';
import { AppConfigModule } from './config/app-config.module';
import { AppConfigService } from './config/app-config.service';
import { AuthModule } from './modules/auth/auth.module';
import { EnrollmentsModule } from './modules/enrollments/enrollments.module';
import { HealthController } from './health.controller';
import { createPinoHttpOptions } from './common/logging/pino.config';

@Module({
  imports: [
    AppConfigModule,
    LoggerModule.forRootAsync({
      inject: [AppConfigService],
      useFactory: (config: AppConfigService) => ({
        pinoHttp: createPinoHttpOptions({
          NODE_ENV: config.get('NODE_ENV'),
          LOG_LEVEL: config.get('LOG_LEVEL'),
        }),
      }),
    }),
    RedisModule,
    DatabaseModule,
    ThrottlerModule.forRootAsync({
      inject: [AppConfigService, REDIS_CLIENT],
      useFactory: (config: AppConfigService, redisClient: Redis) => ({
        throttlers: [
          {
            name: 'short',
            ttl: seconds(config.get('THROTTLE_SHORT_TTL_SECONDS')),
            limit: config.get('THROTTLE_SHORT_LIMIT'),
            blockDuration: seconds(config.get('THROTTLE_SHORT_BLOCK_SECONDS')),
          },
          {
            name: 'long',
            ttl: minutes(config.get('THROTTLE_LONG_TTL_MINUTES')),
            limit: config.get('THROTTLE_LONG_LIMIT'),
            blockDuration: seconds(config.get('THROTTLE_LONG_BLOCK_SECONDS')),
          },
        ],
        storage: new RedisThrottlerStorage(redisClient),
      }),
    }),
    EnrollmentsModule,
    AuthModule,
  ],
  controllers: [HealthController],
  providers: [
    {
      provide: APP_INTERCEPTOR,
      useClass: ResultInterceptor,
    },
    {
      provide: APP_FILTER,
      useClass: GlobalExceptionFilter,
    },
    {
      provide: APP_GUARD,
      useClass: AppThrottlerGuard,
    },
  ],
})
export class AppModule implements OnModuleInit {
  constructor(private readonly httpAdapterHost: HttpAdapterHost) {}

  onModuleInit(): void {
    const adapter = this.httpAdapterHost?.httpAdapter;
    const fastify = adapter?.getInstance?.() as
      | {
          hasContentTypeParser?: (contentType: string) => boolean;
          removeContentTypeParser?: (contentType: string | string[]) => void;
        }
      | undefined;

    if (
      !fastify ||
      typeof fastify.hasContentTypeParser !== 'function' ||
      typeof fastify.removeContentTypeParser !== 'function'
    ) {
      return;
    }

    if (fastify.hasContentTypeParser('text/plain')) {
      fastify.removeContentTypeParser('text/plain');
    }
  }
}
