import { Global, Logger, Module, OnApplicationShutdown } from '@nestjs/common';
import Redis from 'ioredis';
import { AppConfigService } from '../../config/app-config.service';
import { InjectRedis, REDIS_CLIENT } from './redis.constants';
import { RedisService } from './redis.service';

const BASE_RETRY_DELAY_MS = 50;
const MAX_RETRY_DELAY_MS = 2000;
const MAX_BACKOFF_EXPONENT = 10;
const MAX_RETRIES_PER_REQUEST = 3;
const SHUTDOWN_QUIT_TIMEOUT_MS = 2000;

export function createRedisRetryStrategy(): (times: number) => number {
  return (times: number): number => {
    const normalizedAttempt = Math.max(times - 1, 0);
    const exponent = Math.min(normalizedAttempt, MAX_BACKOFF_EXPONENT);
    return Math.min(BASE_RETRY_DELAY_MS * 2 ** exponent, MAX_RETRY_DELAY_MS);
  };
}

@Global()
@Module({
  providers: [
    {
      provide: REDIS_CLIENT,
      inject: [AppConfigService],
      useFactory: (appConfigService: AppConfigService): Redis => {
        const client = new Redis({
          host: appConfigService.get('REDIS_HOST'),
          port: appConfigService.get('REDIS_PORT'),
          password: appConfigService.get('REDIS_PASSWORD'),
          db: appConfigService.get('REDIS_DB'),
          keyPrefix: appConfigService.get('REDIS_KEY_PREFIX'),
          retryStrategy: createRedisRetryStrategy(),
          maxRetriesPerRequest: MAX_RETRIES_PER_REQUEST,
          enableReadyCheck: true,
        });

        const logger = new Logger(RedisModule.name);
        client.on('connect', () => {
          logger.log('Connecting to Redis server...');
        });

        client.on('ready', () => {
          logger.log('Redis connection is ready');
        });

        client.on('error', (error: Error) => {
          logger.error(`Redis connection error: ${error.message}`, error.stack);
        });

        client.on('close', () => {
          logger.warn('Redis connection closed');
        });

        client.on('reconnecting', (delayMs?: number) => {
          const delaySuffix = typeof delayMs === 'number' ? ` in ${delayMs}ms` : '';
          logger.warn(`Reconnecting to Redis${delaySuffix}...`);
        });
        return client;
      },
    },
    RedisService,
  ],
  exports: [REDIS_CLIENT, RedisService],
})
export class RedisModule implements OnApplicationShutdown {
  private readonly logger = new Logger(RedisModule.name);

  constructor(@InjectRedis() private readonly redisClient: Redis) {}

  async onApplicationShutdown(signal?: string): Promise<void> {
    if (
      this.redisClient.status === 'end' ||
      this.redisClient.status === 'close' ||
      this.redisClient.status === 'wait'
    ) {
      this.redisClient.disconnect();
      return;
    }

    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    let onEnd: (() => void) | undefined;

    try {
      this.logger.log(
        `Closing Redis connection gracefully${signal ? ` (signal: ${signal})` : ''}...`,
      );

      const waitForEnd = new Promise<void>((resolve) => {
        onEnd = resolve;
        this.redisClient.once('end', onEnd);
      });

      await Promise.race([
        this.redisClient.quit().then(() => waitForEnd),
        new Promise<never>((_, reject) => {
          timeoutId = setTimeout(() => {
            reject(new Error(`Redis quit timed out after ${SHUTDOWN_QUIT_TIMEOUT_MS}ms`));
          }, SHUTDOWN_QUIT_TIMEOUT_MS);
        }),
      ]);
    } catch (error) {
      this.logger.warn(
        `Graceful Redis quit failed, forcing disconnect: ${error instanceof Error ? error.message : String(error)}`,
      );
      this.redisClient.disconnect();
    } finally {
      if (timeoutId !== undefined) {
        clearTimeout(timeoutId);
      }
      if (onEnd !== undefined) {
        this.redisClient.off('end', onEnd);
      }
    }
  }
}
