import { afterEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { RequestMethod, VersioningType } from '@nestjs/common';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { Logger } from 'nestjs-pino';
import { AppModule } from '../app.module';
import { REDIS_CLIENT } from '../common/redis/redis.constants';
import type { ApiErrorResponse, ApiSuccessResponse } from '../common/result/api-result.types';
import { AppConfigService } from '../config/app-config.service';
import type { Env } from '../config/env.config';
import { buildEnrollmentChallengeKey } from './enrollment-challenge.crypto';

interface StoredRedisEntry {
  value: string;
  ttlSeconds?: number;
}

const TEST_CHALLENGE_SECRET = 'bluebank-test-enrollment-challenge-secret-32chars';

function createMockConfigService(): {
  get: <K extends keyof Env>(key: K) => Env[K];
} {
  const values: Env = {
    NODE_ENV: 'development',
    HOST: '127.0.0.1',
    PORT: 4000,
    CLIENT_URL: 'http://localhost:3000',
    PANEL_URL: 'http://localhost:3001',
    CORS_ORIGINS: ['http://localhost:3000'],
    TRUST_PROXY: false,
    BODY_LIMIT: 1024 * 1024,
    LOG_LEVEL: 'silent',
    REDIS_HOST: 'localhost',
    REDIS_PORT: 6379,
    REDIS_PASSWORD: undefined,
    REDIS_DB: 0,
    REDIS_KEY_PREFIX: 'bluebank:',
    ENROLLMENT_CHALLENGE_SECRET: TEST_CHALLENGE_SECRET,
  };

  return {
    get: <K extends keyof Env>(key: K): Env[K] => values[key],
  };
}

function createInMemoryRedisClient(options: { failOnSet?: Error } = {}) {
  const store = new Map<string, StoredRedisEntry>();
  const emitter = new EventEmitter();

  const client = Object.assign(emitter, {
    status: 'end',
    options: { keyPrefix: 'bluebank:' },
    set: mock.fn(async (key: string, value: string, exFlag?: string, ttlSeconds?: number) => {
      if (options.failOnSet) {
        throw options.failOnSet;
      }
      store.set(key, {
        value,
        ...(exFlag === 'EX' && typeof ttlSeconds === 'number' ? { ttlSeconds } : {}),
      });
      return 'OK' as const;
    }),
    get: mock.fn(async (key: string) => store.get(key)?.value ?? null),
    quit: mock.fn(async () => 'OK' as const),
    disconnect: mock.fn(() => undefined),
  });

  return { client, store };
}

async function createEnrollmentsE2eApp(
  redisOptions: { failOnSet?: Error } = {},
): Promise<{ app: NestFastifyApplication; store: Map<string, StoredRedisEntry> }> {
  const mockConfig = createMockConfigService();
  const { client, store } = createInMemoryRedisClient(redisOptions);

  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  })
    .overrideProvider(AppConfigService)
    .useValue(mockConfig)
    .overrideProvider(REDIS_CLIENT)
    .useValue(client)
    .compile();

  const app = moduleRef.createNestApplication<NestFastifyApplication>(
    new FastifyAdapter({ logger: false }),
    { bufferLogs: true },
  );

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

  return { app, store };
}

describe('Enrollments API (e2e)', () => {
  const apps: NestFastifyApplication[] = [];

  afterEach(async () => {
    while (apps.length > 0) {
      const app = apps.pop();
      if (app) {
        await app.close();
      }
    }
  });

  it('POST /api/v1/enrollments/challenge stores HMAC key and Argon2id OTP hash with 2-minute TTL and returns 200', async () => {
    // Arrange
    const { app, store } = await createEnrollmentsE2eApp();
    apps.push(app);
    const expectedKey = buildEnrollmentChallengeKey('09123456789', TEST_CHALLENGE_SECRET);

    // Act
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/enrollments/challenge',
      payload: { phoneNumber: '+98 912 345 6789' },
    });

    // Assert
    assert.equal(response.statusCode, 200);
    const body = response.json<ApiSuccessResponse<null>>();
    assert.equal(body.success, true);
    assert.equal(body.statusCode, 200);
    assert.equal(body.message, 'Enrollment challenge created successfully');
    assert.equal(body.data, null);
    assert.equal(body.error, null);
    assert.equal(body.path, '/api/v1/enrollments/challenge');
    assert.ok(!Number.isNaN(Date.parse(body.timestamp)));

    assert.equal(store.has('enrollments:challenge:09123456789'), false);
    const stored = store.get(expectedKey);
    assert.ok(stored);
    assert.equal(typeof stored.value, 'string');
    assert.match(
      stored.value,
      /^\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+/]+\$[A-Za-z0-9+/]+$/,
    );
    assert.equal(stored.ttlSeconds, 120);
  });

  it('POST /api/v1/enrollments/challenge returns 400 VALIDATION_FAILED in unified envelope for invalid mobile numbers', async () => {
    // Arrange
    const { app, store } = await createEnrollmentsE2eApp();
    apps.push(app);

    // Act
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/enrollments/challenge',
      payload: { phoneNumber: '02112345678' },
    });

    // Assert
    assert.equal(response.statusCode, 400);
    const body = response.json<ApiErrorResponse>();
    assert.equal(body.success, false);
    assert.equal(body.statusCode, 400);
    assert.equal(body.message, 'Validation failed');
    assert.equal(body.data, null);
    assert.equal(body.error.code, 'VALIDATION_FAILED');
    assert.equal(body.path, '/api/v1/enrollments/challenge');
    assert.ok(Array.isArray(body.error.details));
    assert.equal((body.error.details as Array<{ path: string }>)[0].path, 'phoneNumber');
    assert.equal(store.size, 0);
  });

  it('POST /api/v1/enrollments/otp is removed and returns 404 NOT_FOUND in unified envelope', async () => {
    // Arrange
    const { app } = await createEnrollmentsE2eApp();
    apps.push(app);

    // Act
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/enrollments/otp',
      payload: { phoneNumber: '09123456789' },
    });

    // Assert
    assert.equal(response.statusCode, 404);
    const body = response.json<ApiErrorResponse>();
    assert.equal(body.success, false);
    assert.equal(body.statusCode, 404);
    assert.equal(body.data, null);
    assert.equal(body.error.code, 'NOT_FOUND');
    assert.equal(body.path, '/api/v1/enrollments/otp');
  });

  it('POST /api/v1/enrollments/challenge maps Redis errors to 500 Server error occurred without leaking internals', async () => {
    // Arrange
    const { app } = await createEnrollmentsE2eApp({
      failOnSet: new Error('ECONNREFUSED redis://internal-secret-host:6379'),
    });
    apps.push(app);

    // Act
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/enrollments/challenge',
      payload: { phoneNumber: '09123456789' },
    });

    // Assert
    assert.equal(response.statusCode, 500);
    const body = response.json<ApiErrorResponse>();
    assert.equal(body.success, false);
    assert.equal(body.statusCode, 500);
    assert.equal(body.message, 'Server error occurred');
    assert.equal(body.data, null);
    assert.equal(body.error.code, 'INTERNAL_ERROR');
    assert.equal('details' in body.error, false);
    assert.equal(response.body.includes('internal-secret-host'), false);
  });
});
