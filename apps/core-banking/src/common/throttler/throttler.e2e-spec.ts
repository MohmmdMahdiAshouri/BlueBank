import { afterEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import {
  Controller,
  Get,
  Logger as NestLogger,
  RequestMethod,
  VersioningType,
} from '@nestjs/common';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { ThrottlerStorage, seconds } from '@nestjs/throttler';
import type Redis from 'ioredis';
import { Logger } from 'nestjs-pino';
import { AppModule } from '../../app.module';
import { Public } from '../../modules/auth/decorators/public.decorator';
import { AppConfigService } from '../../config/app-config.service';
import { validateEnv, type Env } from '../../config/env.config';
import { resolveRequestId } from '../logging/request-id';
import { REDIS_CLIENT } from '../redis/redis.constants';
import { RedisService } from '../redis/redis.service';
import type { ApiErrorResponse, ApiSuccessResponse } from '../result/api-result.types';
import { RateLimit } from './rate-limit.decorator';
import { RedisThrottlerStorage } from './redis-throttler.storage';

@Public()
@Controller('probe-throttle')
class ThrottleProbeController {
  @Get()
  ping(): { ok: boolean } {
    return { ok: true };
  }

  @Get('custom')
  @RateLimit({ short: { limit: 2, ttl: seconds(5), blockDuration: seconds(120) } })
  custom(): { custom: boolean } {
    return { custom: true };
  }
}

@Public()
@Controller('probe-throttle-secondary')
class SecondaryThrottleProbeController {
  @Get()
  ping(): { ok: boolean } {
    return { ok: true };
  }
}

@Public()
@RateLimit({ scope: 'global', short: { limit: 6 } })
@Controller('probe-throttle-global')
class GlobalThrottleProbeController {
  @Get('a')
  routeA(): { route: string } {
    return { route: 'a' };
  }

  @Get('b')
  routeB(): { route: string } {
    return { route: 'b' };
  }

  @Get('isolated')
  @RateLimit({ scope: 'endpoint', short: { limit: 2 } })
  isolated(): { route: string } {
    return { route: 'isolated' };
  }
}

function createMockConfigService(overrides: Partial<Env> = {}): {
  get: <K extends keyof Env>(key: K) => Env[K];
} {
  const values: Env = {
    ...validateEnv({}),
    NODE_ENV: 'development',
    HOST: '127.0.0.1',
    PORT: 4000,
    CLIENT_URL: 'http://localhost:3000',
    PANEL_URL: 'http://localhost:3001',
    CORS_ORIGINS: ['https://allowed.example'],
    TRUST_PROXY: 'loopback',
    BODY_LIMIT: 1024 * 1024,
    LOG_LEVEL: 'silent',
    DATABASE_URL: 'postgresql://bluebank:bluebank@localhost:5432/bluebank',
    REDIS_HOST: 'localhost',
    REDIS_PORT: 6379,
    REDIS_PASSWORD: undefined,
    REDIS_DB: 0,
    REDIS_KEY_PREFIX: `bluebank:test-${randomUUID()}:`,
    THROTTLE_SHORT_TTL_SECONDS: 10,
    THROTTLE_SHORT_LIMIT: 10,
    THROTTLE_SHORT_BLOCK_SECONDS: 300,
    THROTTLE_LONG_TTL_MINUTES: 1,
    THROTTLE_LONG_LIMIT: 100,
    THROTTLE_LONG_BLOCK_SECONDS: 3600,
    ENROLLMENT_CHALLENGE_SECRET: 'bluebank-test-enrollment-challenge-secret-32chars',
    ...overrides,
  };

  return {
    get: <K extends keyof Env>(key: K): Env[K] => values[key],
  };
}

async function createThrottleE2eApp(
  overrides: Partial<Env> = {},
  redisOverride?: Redis,
): Promise<NestFastifyApplication> {
  const mockConfig = createMockConfigService(overrides);
  const builder = Test.createTestingModule({
    imports: [AppModule],
    controllers: [
      ThrottleProbeController,
      SecondaryThrottleProbeController,
      GlobalThrottleProbeController,
    ],
  })
    .overrideProvider(AppConfigService)
    .useValue(mockConfig);

  if (redisOverride) {
    builder.overrideProvider(REDIS_CLIENT).useValue(redisOverride);
  }

  const moduleRef = await builder.compile();
  const fastifyAdapter = new FastifyAdapter({
    logger: false,
    requestIdHeader: false,
    genReqId: (req: IncomingMessage) => resolveRequestId(req.headers['x-request-id']),
    trustProxy: mockConfig.get('TRUST_PROXY'),
    bodyLimit: mockConfig.get('BODY_LIMIT'),
  });

  const app = moduleRef.createNestApplication<NestFastifyApplication>(fastifyAdapter, {
    bufferLogs: true,
  });

  app.useLogger(app.get(Logger));
  app.setGlobalPrefix('api', {
    exclude: [{ path: 'health', method: RequestMethod.GET }],
  });
  app.enableVersioning({
    type: VersioningType.URI,
    defaultVersion: '1',
  });

  await app.init();
  await app.getHttpAdapter().getInstance().ready();

  return app;
}

async function scanKeysWithClient(client: Redis, fullPattern: string): Promise<string[]> {
  const found: string[] = [];
  let cursor = '0';
  do {
    const [nextCursor, batch] = await client.scan(cursor, 'MATCH', fullPattern, 'COUNT', 100);
    cursor = nextCursor;
    found.push(...batch);
  } while (cursor !== '0');
  return found;
}

describe('Global Rate Limiting with GCRA (e2e)', () => {
  const apps: NestFastifyApplication[] = [];

  afterEach(async () => {
    mock.restoreAll();
    while (apps.length > 0) {
      const app = apps.pop();
      if (!app) {
        continue;
      }

      const redisClient = app.get<Redis>(REDIS_CLIENT);
      if (redisClient.status === 'ready') {
        try {
          await app.get(RedisService).delByPattern('throttle:*');
        } catch {
          // Ignore cleanup errors for mocked/disconnected clients
        }
      }
      await app.close();
    }
  });

  it('reuses REDIS_CLIENT, stores single GCRA keys per throttler under prefix, and rejects (limit+1)th request with 429 RATE_LIMITED and headers', async () => {
    // Arrange
    const prefix = `bluebank:test-${randomUUID()}:`;
    const app = await createThrottleE2eApp({
      REDIS_KEY_PREFIX: prefix,
      THROTTLE_SHORT_TTL_SECONDS: 10,
      THROTTLE_SHORT_LIMIT: 4,
      THROTTLE_LONG_TTL_MINUTES: 1,
      THROTTLE_LONG_LIMIT: 50,
    });
    apps.push(app);

    const storage = app.get(ThrottlerStorage);
    const redisClient = app.get<Redis>(REDIS_CLIENT);

    // Act
    const allowedResponses = [];
    for (let i = 0; i < 4; i += 1) {
      allowedResponses.push(
        await app.inject({
          method: 'GET',
          url: '/api/v1/probe-throttle',
        }),
      );
    }
    const limitedResponse = await app.inject({
      method: 'GET',
      url: '/api/v1/probe-throttle',
    });
    const storedKeys = await scanKeysWithClient(redisClient, `${prefix}throttle:*`);

    // Assert
    assert.ok(storage instanceof RedisThrottlerStorage);
    assert.equal(allowedResponses[0].statusCode, 200);
    assert.equal(allowedResponses[0].headers['x-ratelimit-limit-short'], '4');
    assert.equal(allowedResponses[0].headers['x-ratelimit-remaining-short'], '3');
    assert.equal(allowedResponses[0].headers['x-ratelimit-limit-long'], '50');
    assert.equal(allowedResponses[3].statusCode, 200);
    assert.equal(allowedResponses[3].headers['x-ratelimit-remaining-short'], '0');

    assert.equal(limitedResponse.statusCode, 429);
    const retryAfter = Number(limitedResponse.headers['retry-after']);
    const resetHeader = Number(limitedResponse.headers['x-ratelimit-reset']);
    assert.ok(retryAfter >= 1);
    assert.ok(Number(limitedResponse.headers['retry-after-short']) >= 1);
    assert.equal(limitedResponse.headers['x-ratelimit-limit'], '4');
    assert.equal(limitedResponse.headers['x-ratelimit-remaining'], '0');
    assert.ok(resetHeader >= retryAfter);

    const errorBody = limitedResponse.json<ApiErrorResponse>();
    assert.equal(errorBody.success, false);
    assert.equal(errorBody.statusCode, 429);
    assert.equal(errorBody.data, null);
    assert.equal(errorBody.error.code, 'RATE_LIMITED');
    assert.equal(
      errorBody.message,
      'تعداد درخواست‌های شما بیش از حد مجاز است؛ لطفاً کمی بعد دوباره تلاش کنید',
    );
    assert.equal(errorBody.path, '/api/v1/probe-throttle');
    assert.ok(!Number.isNaN(Date.parse(errorBody.timestamp)));

    assert.equal(storedKeys.length, 2);
    assert.ok(storedKeys.some((key) => key.startsWith(`${prefix}throttle:short:`)));
    assert.ok(storedKeys.some((key) => key.startsWith(`${prefix}throttle:long:`)));
    assert.equal(
      storedKeys.some((key) => key.endsWith(':block')),
      false,
    );
  });

  it('defaults to per-IP per-endpoint quotas so exceeding one endpoint does not block another', async () => {
    // Arrange
    const app = await createThrottleE2eApp({
      THROTTLE_SHORT_TTL_SECONDS: 10,
      THROTTLE_SHORT_LIMIT: 2,
      THROTTLE_LONG_TTL_MINUTES: 1,
      THROTTLE_LONG_LIMIT: 50,
    });
    apps.push(app);

    // Act
    const primary1 = await app.inject({ method: 'GET', url: '/api/v1/probe-throttle' });
    const primary2 = await app.inject({ method: 'GET', url: '/api/v1/probe-throttle' });
    const primary3Blocked = await app.inject({ method: 'GET', url: '/api/v1/probe-throttle' });
    const secondary1 = await app.inject({
      method: 'GET',
      url: '/api/v1/probe-throttle-secondary',
    });

    // Assert
    assert.equal(primary1.statusCode, 200);
    assert.equal(primary1.headers['x-ratelimit-remaining-short'], '1');
    assert.equal(primary2.statusCode, 200);
    assert.equal(primary2.headers['x-ratelimit-remaining-short'], '0');
    assert.equal(primary3Blocked.statusCode, 429);
    assert.equal(primary3Blocked.json<ApiErrorResponse>().error.code, 'RATE_LIMITED');

    assert.equal(secondary1.statusCode, 200);
    assert.equal(secondary1.headers['x-ratelimit-remaining-short'], '1');
  });

  it('shares a global per-IP quota across endpoints opted into @RateLimit({ scope: "global" }) while allowing method-level override', async () => {
    // Arrange
    const app = await createThrottleE2eApp({
      THROTTLE_SHORT_TTL_SECONDS: 10,
      THROTTLE_SHORT_LIMIT: 10,
      THROTTLE_LONG_TTL_MINUTES: 1,
      THROTTLE_LONG_LIMIT: 50,
    });
    apps.push(app);

    // Act
    const a1 = await app.inject({ method: 'GET', url: '/api/v1/probe-throttle-global/a' });
    const a2 = await app.inject({ method: 'GET', url: '/api/v1/probe-throttle-global/a' });
    const b3 = await app.inject({ method: 'GET', url: '/api/v1/probe-throttle-global/b' });
    const b4 = await app.inject({ method: 'GET', url: '/api/v1/probe-throttle-global/b' });
    const a5 = await app.inject({ method: 'GET', url: '/api/v1/probe-throttle-global/a' });
    const b6 = await app.inject({ method: 'GET', url: '/api/v1/probe-throttle-global/b' });
    const b7Blocked = await app.inject({ method: 'GET', url: '/api/v1/probe-throttle-global/b' });
    const isolated1 = await app.inject({
      method: 'GET',
      url: '/api/v1/probe-throttle-global/isolated',
    });
    const isolated2 = await app.inject({
      method: 'GET',
      url: '/api/v1/probe-throttle-global/isolated',
    });
    const isolated3Blocked = await app.inject({
      method: 'GET',
      url: '/api/v1/probe-throttle-global/isolated',
    });

    // Assert
    assert.equal(a1.statusCode, 200);
    assert.equal(a1.headers['x-ratelimit-limit-short'], '6');
    assert.equal(a1.headers['x-ratelimit-remaining-short'], '5');
    assert.equal(a2.headers['x-ratelimit-remaining-short'], '4');
    assert.equal(b3.headers['x-ratelimit-remaining-short'], '3');
    assert.equal(b4.headers['x-ratelimit-remaining-short'], '2');
    assert.equal(a5.headers['x-ratelimit-remaining-short'], '1');
    assert.equal(b6.headers['x-ratelimit-remaining-short'], '0');
    assert.equal(b7Blocked.statusCode, 429);
    assert.equal(b7Blocked.headers['retry-after'], '300');

    assert.equal(isolated1.statusCode, 200);
    assert.equal(isolated1.headers['x-ratelimit-limit-short'], '2');
    assert.equal(isolated2.statusCode, 200);
    assert.equal(isolated3Blocked.statusCode, 429);
  });

  it('supports custom per-endpoint limits, ttl, and blockDuration via @RateLimit without changing un-decorated defaults', async () => {
    // Arrange
    const app = await createThrottleE2eApp({
      THROTTLE_SHORT_TTL_SECONDS: 1,
      THROTTLE_SHORT_LIMIT: 10,
      THROTTLE_SHORT_BLOCK_SECONDS: 300,
    });
    apps.push(app);

    // Act
    const custom1 = await app.inject({ method: 'GET', url: '/api/v1/probe-throttle/custom' });
    const custom2 = await app.inject({ method: 'GET', url: '/api/v1/probe-throttle/custom' });
    const custom3Blocked = await app.inject({
      method: 'GET',
      url: '/api/v1/probe-throttle/custom',
    });
    const defaultEndpoint = await app.inject({ method: 'GET', url: '/api/v1/probe-throttle' });

    // Assert
    assert.equal(custom1.statusCode, 200);
    assert.equal(custom1.headers['x-ratelimit-limit-short'], '2');
    assert.equal(custom2.statusCode, 200);
    assert.equal(custom2.headers['x-ratelimit-remaining-short'], '0');
    assert.equal(custom3Blocked.statusCode, 429);
    assert.equal(custom3Blocked.headers['retry-after'], '120');

    assert.equal(defaultEndpoint.statusCode, 200);
    assert.equal(defaultEndpoint.headers['x-ratelimit-limit-short'], '10');
    assert.equal(defaultEndpoint.headers['x-ratelimit-remaining-short'], '9');
  });

  it('locks out an IP from the endpoint for 5 minutes (300s) when the short limit is exceeded', async () => {
    // Arrange
    const app = await createThrottleE2eApp({
      THROTTLE_SHORT_TTL_SECONDS: 1,
      THROTTLE_SHORT_LIMIT: 3,
      THROTTLE_SHORT_BLOCK_SECONDS: 300,
      THROTTLE_LONG_TTL_MINUTES: 1,
      THROTTLE_LONG_LIMIT: 100,
    });
    apps.push(app);

    // Act
    for (let i = 0; i < 3; i += 1) {
      const okRes = await app.inject({ method: 'GET', url: '/api/v1/probe-throttle' });
      assert.equal(okRes.statusCode, 200);
    }
    const blockedPrimary = await app.inject({ method: 'GET', url: '/api/v1/probe-throttle' });
    await new Promise((resolve) => setTimeout(resolve, 1100));
    const stillBlockedAfterWindow = await app.inject({
      method: 'GET',
      url: '/api/v1/probe-throttle',
    });

    // Assert
    assert.equal(blockedPrimary.statusCode, 429);
    assert.equal(blockedPrimary.headers['retry-after'], '300');
    assert.equal(blockedPrimary.headers['x-ratelimit-reset'], '300');
    assert.equal(blockedPrimary.json<ApiErrorResponse>().error.code, 'RATE_LIMITED');

    assert.equal(stillBlockedAfterWindow.statusCode, 429);
    const remainingRetry = Number(stillBlockedAfterWindow.headers['retry-after']);
    assert.ok(remainingRetry >= 298 && remainingRetry <= 300);
    assert.equal(stillBlockedAfterWindow.json<ApiErrorResponse>().error.code, 'RATE_LIMITED');
  });

  it('locks out an IP for 1 hour (3600s) when the long limit is exceeded', async () => {
    // Arrange
    const app = await createThrottleE2eApp({
      THROTTLE_SHORT_TTL_SECONDS: 10,
      THROTTLE_SHORT_LIMIT: 10,
      THROTTLE_LONG_TTL_MINUTES: 1,
      THROTTLE_LONG_LIMIT: 3,
      THROTTLE_LONG_BLOCK_SECONDS: 3600,
    });
    apps.push(app);

    // Act
    for (let i = 0; i < 3; i += 1) {
      const okRes = await app.inject({ method: 'GET', url: '/api/v1/probe-throttle' });
      assert.equal(okRes.statusCode, 200);
    }
    const longBlockedPrimary = await app.inject({ method: 'GET', url: '/api/v1/probe-throttle' });
    const longBlockedRetry = await app.inject({ method: 'GET', url: '/api/v1/probe-throttle' });

    // Assert
    assert.equal(longBlockedPrimary.statusCode, 429);
    assert.equal(longBlockedPrimary.headers['retry-after'], '3600');
    assert.equal(longBlockedPrimary.headers['retry-after-long'], '3600');
    assert.equal(longBlockedPrimary.headers['x-ratelimit-reset'], '3600');
    assert.equal(longBlockedPrimary.headers['x-ratelimit-limit-short'], '10');
    assert.equal(longBlockedPrimary.json<ApiErrorResponse>().error.code, 'RATE_LIMITED');

    assert.equal(longBlockedRetry.statusCode, 429);
    assert.ok(Number(longBlockedRetry.headers['retry-after']) >= 3598);
  });

  it('unblocks cleanly once a configured block duration elapses', async () => {
    // Arrange
    const app = await createThrottleE2eApp({
      THROTTLE_SHORT_TTL_SECONDS: 1,
      THROTTLE_SHORT_LIMIT: 2,
      THROTTLE_SHORT_BLOCK_SECONDS: 1,
      THROTTLE_LONG_TTL_MINUTES: 1,
      THROTTLE_LONG_LIMIT: 50,
    });
    apps.push(app);

    // Act
    assert.equal(
      (await app.inject({ method: 'GET', url: '/api/v1/probe-throttle' })).statusCode,
      200,
    );
    assert.equal(
      (await app.inject({ method: 'GET', url: '/api/v1/probe-throttle' })).statusCode,
      200,
    );
    const blockedRes = await app.inject({ method: 'GET', url: '/api/v1/probe-throttle' });
    await new Promise((resolve) => setTimeout(resolve, 400));
    const stillBlockedRes = await app.inject({
      method: 'GET',
      url: '/api/v1/probe-throttle',
    });
    await new Promise((resolve) => setTimeout(resolve, 750));
    const unblockedRes = await app.inject({ method: 'GET', url: '/api/v1/probe-throttle' });

    // Assert
    assert.equal(blockedRes.statusCode, 429);
    assert.equal(stillBlockedRes.statusCode, 429);
    assert.equal(unblockedRes.statusCode, 200);
  });

  it('replenishes one GCRA token after the emission interval when block duration is 0', async () => {
    // Arrange
    const app = await createThrottleE2eApp({
      THROTTLE_SHORT_TTL_SECONDS: 1,
      THROTTLE_SHORT_LIMIT: 5, // 200ms emission interval
      THROTTLE_SHORT_BLOCK_SECONDS: 0,
      THROTTLE_LONG_TTL_MINUTES: 1,
      THROTTLE_LONG_LIMIT: 100,
    });
    apps.push(app);

    // Act
    for (let i = 0; i < 5; i += 1) {
      const okRes = await app.inject({ method: 'GET', url: '/api/v1/probe-throttle' });
      assert.equal(okRes.statusCode, 200);
    }
    const immediateBlockedRes = await app.inject({ method: 'GET', url: '/api/v1/probe-throttle' });
    await new Promise((resolve) => setTimeout(resolve, 230));
    const refilledSingleRes = await app.inject({ method: 'GET', url: '/api/v1/probe-throttle' });
    const immediateSecondAfterRefill = await app.inject({
      method: 'GET',
      url: '/api/v1/probe-throttle',
    });

    // Assert
    assert.equal(immediateBlockedRes.statusCode, 429);
    assert.equal(refilledSingleRes.statusCode, 200);
    assert.equal(immediateSecondAfterRefill.statusCode, 429);
  });

  it('never rate-limits @SkipThrottle health endpoint', async () => {
    // Arrange
    const prefix = `bluebank:test-${randomUUID()}:`;
    const app = await createThrottleE2eApp({
      REDIS_KEY_PREFIX: prefix,
      THROTTLE_SHORT_TTL_SECONDS: 10,
      THROTTLE_SHORT_LIMIT: 2,
      THROTTLE_LONG_TTL_MINUTES: 1,
      THROTTLE_LONG_LIMIT: 2,
    });
    apps.push(app);
    const redisClient = app.get<Redis>(REDIS_CLIENT);

    // Act
    const responses = [];
    for (let i = 0; i < 8; i += 1) {
      responses.push(await app.inject({ method: 'GET', url: '/health' }));
    }
    const throttleKeys = await scanKeysWithClient(redisClient, `${prefix}throttle:*`);

    // Assert
    for (const res of responses) {
      assert.equal(res.statusCode, 200);
      assert.equal(res.json<ApiSuccessResponse<{ status: string }>>().data.status, 'ok');
    }
    assert.equal(throttleKeys.length, 0);
  });

  it('shares rate-limit counts across two backend instances connected to the same Redis', async () => {
    // Arrange
    const sharedPrefix = `bluebank:test-shared-${randomUUID()}:`;
    const sharedConfig: Partial<Env> = {
      REDIS_KEY_PREFIX: sharedPrefix,
      THROTTLE_SHORT_TTL_SECONDS: 10,
      THROTTLE_SHORT_LIMIT: 10,
      THROTTLE_LONG_TTL_MINUTES: 1,
      THROTTLE_LONG_LIMIT: 100,
    };
    const appA = await createThrottleE2eApp(sharedConfig);
    const appB = await createThrottleE2eApp(sharedConfig);
    apps.push(appA, appB);

    // Act
    const firstSixFromA = [];
    for (let i = 0; i < 6; i += 1) {
      firstSixFromA.push(await appA.inject({ method: 'GET', url: '/api/v1/probe-throttle' }));
    }

    const nextFourFromB = [];
    for (let i = 0; i < 4; i += 1) {
      nextFourFromB.push(await appB.inject({ method: 'GET', url: '/api/v1/probe-throttle' }));
    }

    const eleventhFromB = await appB.inject({ method: 'GET', url: '/api/v1/probe-throttle' });

    // Assert
    for (const res of [...firstSixFromA, ...nextFourFromB]) {
      assert.equal(res.statusCode, 200);
    }
    assert.equal(firstSixFromA[5].headers['x-ratelimit-remaining-short'], '4');
    assert.equal(nextFourFromB[0].headers['x-ratelimit-remaining-short'], '3');
    assert.equal(nextFourFromB[3].headers['x-ratelimit-remaining-short'], '0');

    assert.equal(eleventhFromB.statusCode, 429);
    assert.ok(Number(eleventhFromB.headers['retry-after']) >= 1);
    assert.equal(eleventhFromB.json<ApiErrorResponse>().error.code, 'RATE_LIMITED');
  });

  it('tracks client IP via comma-separated TRUST_PROXY while ignoring spoofed X-Forwarded-For when TRUST_PROXY is false', async () => {
    // Arrange
    const trustedApp = await createThrottleE2eApp({
      TRUST_PROXY: 'loopback, 10.0.0.0/8',
      THROTTLE_SHORT_TTL_SECONDS: 10,
      THROTTLE_SHORT_LIMIT: 2,
    });
    const untrustedApp = await createThrottleE2eApp({
      TRUST_PROXY: false,
      THROTTLE_SHORT_TTL_SECONDS: 10,
      THROTTLE_SHORT_LIMIT: 2,
    });
    apps.push(trustedApp, untrustedApp);

    // Act
    const clientARes1 = await trustedApp.inject({
      method: 'GET',
      url: '/api/v1/probe-throttle',
      headers: { 'x-forwarded-for': '198.51.100.10' },
    });
    const clientARes2 = await trustedApp.inject({
      method: 'GET',
      url: '/api/v1/probe-throttle',
      headers: { 'x-forwarded-for': '198.51.100.10' },
    });
    const clientARes3Blocked = await trustedApp.inject({
      method: 'GET',
      url: '/api/v1/probe-throttle',
      headers: { 'x-forwarded-for': '198.51.100.10' },
    });
    const clientBRes1 = await trustedApp.inject({
      method: 'GET',
      url: '/api/v1/probe-throttle',
      headers: { 'x-forwarded-for': '198.51.100.20' },
    });

    const spoofedRes1 = await untrustedApp.inject({
      method: 'GET',
      url: '/api/v1/probe-throttle',
      headers: { 'x-forwarded-for': '198.51.100.10' },
    });
    const spoofedRes2 = await untrustedApp.inject({
      method: 'GET',
      url: '/api/v1/probe-throttle',
      headers: { 'x-forwarded-for': '198.51.100.20' },
    });
    const spoofedRes3Blocked = await untrustedApp.inject({
      method: 'GET',
      url: '/api/v1/probe-throttle',
      headers: { 'x-forwarded-for': '198.51.100.30' },
    });

    // Assert
    assert.equal(clientARes1.statusCode, 200);
    assert.equal(clientARes2.statusCode, 200);
    assert.equal(clientARes3Blocked.statusCode, 429);
    assert.equal(clientBRes1.statusCode, 200);
    assert.equal(clientBRes1.headers['x-ratelimit-remaining-short'], '1');

    assert.equal(spoofedRes1.statusCode, 200);
    assert.equal(spoofedRes2.statusCode, 200);
    assert.equal(spoofedRes2.headers['x-ratelimit-remaining-short'], '0');
    assert.equal(spoofedRes3Blocked.statusCode, 429);
  });

  it('fails with 500 INTERNAL_ERROR and logs clearly without in-memory fallback when Redis is unavailable', async () => {
    // Arrange
    const errorLogMock = mock.method(NestLogger.prototype, 'error', () => undefined);
    const brokenRedisClient = {
      status: 'end',
      options: { keyPrefix: 'bluebank:' },
      eval: mock.fn(async () => {
        throw new Error('ECONNREFUSED redis://internal-redis-secret:6379');
      }),
      quit: mock.fn(async () => 'OK' as const),
      disconnect: mock.fn(() => undefined),
    } as unknown as Redis;

    const app = await createThrottleE2eApp({}, brokenRedisClient);
    apps.push(app);

    // Act
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/probe-throttle',
    });

    // Assert
    assert.equal(response.statusCode, 500);
    const body = response.json<ApiErrorResponse>();
    assert.equal(body.success, false);
    assert.equal(body.statusCode, 500);
    assert.equal(body.error.code, 'INTERNAL_ERROR');
    assert.equal(body.message, 'Server error occurred');
    assert.equal(response.body.includes('internal-redis-secret'), false);
    assert.ok(errorLogMock.mock.callCount() >= 1);
  });
});
