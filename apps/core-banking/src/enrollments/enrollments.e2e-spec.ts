import { afterEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Logger as NestLogger, RequestMethod, VersioningType } from '@nestjs/common';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { Logger } from 'nestjs-pino';
import { AppModule } from '../app.module';
import { REDIS_CLIENT } from '../common/redis/redis.constants';
import type { ApiErrorResponse, ApiSuccessResponse } from '../common/result/api-result.types';
import { AppConfigService } from '../config/app-config.service';
import type { Env } from '../config/env.config';
import {
  buildEnrollmentChallengeCooldownKey,
  buildEnrollmentChallengeKey,
  hashEnrollmentOtp,
} from './enrollment-challenge.crypto';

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

interface InMemoryRedisOptions {
  failOnSet?: Error;
  failOnSetCallNumber?: { callNumber: number; error: Error };
  failOnGet?: Error;
  failOnUnlink?: Error;
}

function createInMemoryRedisClient(options: InMemoryRedisOptions = {}) {
  const store = new Map<string, StoredRedisEntry>();
  const emitter = new EventEmitter();
  let setCallCount = 0;

  const client = Object.assign(emitter, {
    status: 'end',
    options: { keyPrefix: 'bluebank:' },
    set: mock.fn(
      async (key: string, value: string, exFlag?: string, ttlSeconds?: number, nxFlag?: string) => {
        setCallCount += 1;
        if (options.failOnSet) {
          throw options.failOnSet;
        }
        if (options.failOnSetCallNumber?.callNumber === setCallCount) {
          throw options.failOnSetCallNumber.error;
        }
        if (nxFlag === 'NX' && store.has(key)) {
          return null;
        }
        store.set(key, {
          value,
          ...(exFlag === 'EX' && typeof ttlSeconds === 'number' ? { ttlSeconds } : {}),
        });
        return 'OK' as const;
      },
    ),
    get: mock.fn(async (key: string) => {
      if (options.failOnGet) {
        throw options.failOnGet;
      }
      return store.get(key)?.value ?? null;
    }),
    unlink: mock.fn(async (...keys: string[]) => {
      if (options.failOnUnlink) {
        throw options.failOnUnlink;
      }
      let unlinked = 0;
      for (const key of keys) {
        if (store.delete(key)) {
          unlinked += 1;
        }
      }
      return unlinked;
    }),
    eval: mock.fn(async (_script: string, numKeys: number, key: string, expectedValue: string) => {
      if (options.failOnUnlink) {
        throw options.failOnUnlink;
      }
      if (numKeys !== 1) {
        return 0;
      }
      const entry = store.get(key);
      if (entry && entry.value === expectedValue) {
        store.delete(key);
        return 1;
      }
      return 0;
    }),
    quit: mock.fn(async () => 'OK' as const),
    disconnect: mock.fn(() => undefined),
  });

  return { client, store };
}

async function createEnrollmentsE2eApp(
  redisOptions: InMemoryRedisOptions = {},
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
    const expectedCooldownKey = buildEnrollmentChallengeCooldownKey(
      '09123456789',
      TEST_CHALLENGE_SECRET,
    );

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
    const storedCooldown = store.get(expectedCooldownKey);
    assert.deepEqual(storedCooldown, { value: '1', ttlSeconds: 60 });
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

  it('POST /api/v1/enrollments/challenge enforces Redis NX cooldown lock to reject concurrent/duplicate requests with 429 and allows resend only after cooldown expires', async (t) => {
    // Arrange
    const debugLogMock = mock.method(NestLogger.prototype, 'debug', () => undefined);
    t.after(() => debugLogMock.mock.restore());
    const { app, store } = await createEnrollmentsE2eApp();
    apps.push(app);
    const key = buildEnrollmentChallengeKey('09123456789', TEST_CHALLENGE_SECRET);
    const cooldownKey = buildEnrollmentChallengeCooldownKey('09123456789', TEST_CHALLENGE_SECRET);

    // Act
    const [concurrentA, concurrentB] = await Promise.all([
      app.inject({
        method: 'POST',
        url: '/api/v1/enrollments/challenge',
        payload: { phoneNumber: '09123456789' },
      }),
      app.inject({
        method: 'POST',
        url: '/api/v1/enrollments/challenge',
        payload: { phoneNumber: '+98 912-345-6789' },
      }),
    ]);
    const storedAfterRace = store.get(key)?.value;
    const sequentialDuplicateRes = await app.inject({
      method: 'POST',
      url: '/api/v1/enrollments/challenge',
      payload: { phoneNumber: '۰۹۱۲۳۴۵۶۷۸۹' },
    });
    const storedAfterDuplicate = store.get(key)?.value;
    const issuedOtpMatch = String(debugLogMock.mock.calls[0]?.arguments[0] ?? '').match(/(\d{6})$/);
    const issuedOtp = issuedOtpMatch?.[1] ?? '';
    const verifyRes = await app.inject({
      method: 'POST',
      url: '/api/v1/enrollments/verify',
      payload: { phoneNumber: '09123456789', otp: issuedOtp },
    });
    const immediatePostVerifyChallengeRes = await app.inject({
      method: 'POST',
      url: '/api/v1/enrollments/challenge',
      payload: { phoneNumber: '09123456789' },
    });
    // Simulate cooldown expiry (60s elapsed)
    store.delete(cooldownKey);
    const postCooldownChallengeRes = await app.inject({
      method: 'POST',
      url: '/api/v1/enrollments/challenge',
      payload: { phoneNumber: '09123456789' },
    });
    const storedAfterCooldown = store.get(key)?.value;

    // Assert
    const statuses = [concurrentA.statusCode, concurrentB.statusCode].sort((a, b) => a - b);
    assert.deepEqual(statuses, [200, 429]);
    const rejectedConcurrent = concurrentA.statusCode === 429 ? concurrentA : concurrentB;
    const rejectedConcurrentBody = rejectedConcurrent.json<ApiErrorResponse>();
    assert.equal(rejectedConcurrentBody.success, false);
    assert.equal(rejectedConcurrentBody.statusCode, 429);
    assert.equal(rejectedConcurrentBody.error.code, 'CHALLENGE_COOLDOWN_ACTIVE');
    assert.equal(
      rejectedConcurrentBody.message,
      'کد تایید اخیراً برای این شماره ارسال شده است؛ لطفاً کمی بعد دوباره تلاش کنید',
    );
    assert.equal('details' in rejectedConcurrentBody.error, false);

    assert.equal(sequentialDuplicateRes.statusCode, 429);
    assert.ok(storedAfterRace);
    assert.equal(storedAfterDuplicate, storedAfterRace);
    assert.equal(verifyRes.statusCode, 200);
    assert.equal(immediatePostVerifyChallengeRes.statusCode, 429);
    assert.equal(postCooldownChallengeRes.statusCode, 200);
    assert.ok(storedAfterCooldown);
    assert.notEqual(storedAfterCooldown, storedAfterRace);
    assert.equal(debugLogMock.mock.callCount(), 2);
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

  it('POST /api/v1/enrollments/challenge maps Redis errors to 500 Server error occurred and rolls back cooldown lock on write failure', async () => {
    // Arrange
    const { app } = await createEnrollmentsE2eApp({
      failOnSet: new Error('ECONNREFUSED redis://internal-secret-host:6379'),
    });
    const { app: writeFailApp, store: writeFailStore } = await createEnrollmentsE2eApp({
      failOnSetCallNumber: {
        callNumber: 2,
        error: new Error('READONLY redis://internal-write-replica:6379'),
      },
    });
    apps.push(app, writeFailApp);

    // Act
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/enrollments/challenge',
      payload: { phoneNumber: '09123456789' },
    });
    const writeFailResponse = await writeFailApp.inject({
      method: 'POST',
      url: '/api/v1/enrollments/challenge',
      payload: { phoneNumber: '09123456789' },
    });

    // Assert
    for (const res of [response, writeFailResponse]) {
      assert.equal(res.statusCode, 500);
      const body = res.json<ApiErrorResponse>();
      assert.equal(body.success, false);
      assert.equal(body.statusCode, 500);
      assert.equal(body.message, 'Server error occurred');
      assert.equal(body.data, null);
      assert.equal(body.error.code, 'INTERNAL_ERROR');
      assert.equal('details' in body.error, false);
      assert.equal(res.body.includes('internal-secret-host'), false);
      assert.equal(res.body.includes('internal-write-replica'), false);
    }
    assert.equal(writeFailStore.size, 0);
  });

  it('POST /api/v1/enrollments/verify validates normalized phone and OTP, consumes challenge once, and rejects replay', async () => {
    // Arrange
    const { app, store } = await createEnrollmentsE2eApp();
    apps.push(app);
    const key = buildEnrollmentChallengeKey('09123456789', TEST_CHALLENGE_SECRET);
    await app.inject({
      method: 'POST',
      url: '/api/v1/enrollments/challenge',
      payload: { phoneNumber: '09123456789' },
    });
    assert.equal(store.has(key), true);
    store.set(key, {
      value: await hashEnrollmentOtp('482910', key, TEST_CHALLENGE_SECRET),
      ttlSeconds: 120,
    });

    // Act
    const verifyRes = await app.inject({
      method: 'POST',
      url: '/api/v1/enrollments/verify',
      payload: { phoneNumber: '+98 912-345-6789', otp: '۴۸۲۹۱۰' },
    });
    const replayRes = await app.inject({
      method: 'POST',
      url: '/api/v1/enrollments/verify',
      payload: { phoneNumber: '09123456789', otp: '482910' },
    });

    // Assert
    assert.equal(verifyRes.statusCode, 200);
    const verifyBody = verifyRes.json<ApiSuccessResponse<null>>();
    assert.equal(verifyBody.success, true);
    assert.equal(verifyBody.statusCode, 200);
    assert.equal(verifyBody.message, 'Enrollment challenge verified successfully');
    assert.equal(verifyBody.data, null);
    assert.equal(verifyBody.error, null);
    assert.equal(verifyBody.path, '/api/v1/enrollments/verify');
    assert.equal(store.has(key), false);

    assert.equal(replayRes.statusCode, 422);
    const replayBody = replayRes.json<ApiErrorResponse>();
    assert.equal(replayBody.success, false);
    assert.equal(replayBody.statusCode, 422);
    assert.equal(replayBody.error.code, 'INVALID_OR_EXPIRED_OTP');
    assert.equal(replayBody.message, 'کد وارد شده صحیح نیست یا منقضی شده است');
    assert.equal('details' in replayBody.error, false);
  });

  it('POST /api/v1/enrollments/verify returns identical error without extra info for missing, wrong, and expired OTPs', async () => {
    // Arrange
    const { app, store } = await createEnrollmentsE2eApp();
    apps.push(app);
    const activePhone = '09123456789';
    const activeKey = buildEnrollmentChallengeKey(activePhone, TEST_CHALLENGE_SECRET);
    store.set(activeKey, {
      value: await hashEnrollmentOtp('482910', activeKey, TEST_CHALLENGE_SECRET),
      ttlSeconds: 120,
    });

    // Act
    const missingChallengeRes = await app.inject({
      method: 'POST',
      url: '/api/v1/enrollments/verify',
      payload: { phoneNumber: '09351112233', otp: '482910' },
    });
    const wrongOtpRes = await app.inject({
      method: 'POST',
      url: '/api/v1/enrollments/verify',
      payload: { phoneNumber: activePhone, otp: '999999' },
    });
    const retryValidRes = await app.inject({
      method: 'POST',
      url: '/api/v1/enrollments/verify',
      payload: { phoneNumber: activePhone, otp: '482910' },
    });
    // Simulate challenge expiry after TTL elapsed (entry deleted from Redis)
    store.set(activeKey, {
      value: await hashEnrollmentOtp('654321', activeKey, TEST_CHALLENGE_SECRET),
      ttlSeconds: 120,
    });
    store.delete(activeKey);
    const expiredOtpRes = await app.inject({
      method: 'POST',
      url: '/api/v1/enrollments/verify',
      payload: { phoneNumber: activePhone, otp: '654321' },
    });

    // Assert
    const stripTimestamp = (
      res: ReturnType<typeof missingChallengeRes.json<ApiErrorResponse>>,
    ) => ({
      success: res.success,
      statusCode: res.statusCode,
      message: res.message,
      data: res.data,
      error: res.error,
      path: res.path,
    });

    assert.equal(missingChallengeRes.statusCode, 422);
    assert.equal(wrongOtpRes.statusCode, 422);
    assert.equal(expiredOtpRes.statusCode, 422);
    assert.equal(retryValidRes.statusCode, 200);

    const missingBody = missingChallengeRes.json<ApiErrorResponse>();
    const wrongBody = wrongOtpRes.json<ApiErrorResponse>();
    const expiredBody = expiredOtpRes.json<ApiErrorResponse>();

    for (const body of [missingBody, wrongBody, expiredBody]) {
      assert.equal(body.success, false);
      assert.equal(body.statusCode, 422);
      assert.equal(body.message, 'کد وارد شده صحیح نیست یا منقضی شده است');
      assert.equal(body.data, null);
      assert.deepEqual(body.error, { code: 'INVALID_OR_EXPIRED_OTP' });
      assert.equal('details' in body.error, false);
      assert.equal(body.path, '/api/v1/enrollments/verify');
    }

    assert.deepEqual(stripTimestamp(missingBody), stripTimestamp(wrongBody));
    assert.deepEqual(stripTimestamp(wrongBody), stripTimestamp(expiredBody));
  });

  it('POST /api/v1/enrollments/verify returns 400 VALIDATION_FAILED for malformed phone or OTP', async () => {
    // Arrange
    const { app, store } = await createEnrollmentsE2eApp();
    apps.push(app);

    // Act
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/enrollments/verify',
      payload: { phoneNumber: '02112345678', otp: '123' },
    });

    // Assert
    assert.equal(response.statusCode, 400);
    const body = response.json<ApiErrorResponse>();
    assert.equal(body.success, false);
    assert.equal(body.statusCode, 400);
    assert.equal(body.message, 'Validation failed');
    assert.equal(body.error.code, 'VALIDATION_FAILED');
    assert.equal(body.path, '/api/v1/enrollments/verify');
    const details = body.error.details as Array<{ path: string; message: string }>;
    assert.deepEqual(
      details.map((item) => item.path),
      ['phoneNumber', 'otp'],
    );
    assert.equal(details[1].message, 'کد تایید باید یک کد عددی ۶ رقمی باشد');
    assert.equal(store.size, 0);
  });

  it('POST /api/v1/enrollments/verify rejects superseded OTPs via atomic Lua check without deleting newer challenge', async () => {
    // Arrange
    const { app, store } = await createEnrollmentsE2eApp();
    apps.push(app);
    const phoneNumber = '09123456789';
    const key = buildEnrollmentChallengeKey(phoneNumber, TEST_CHALLENGE_SECRET);
    const firstHash = await hashEnrollmentOtp('111111', key, TEST_CHALLENGE_SECRET);
    const secondHash = await hashEnrollmentOtp('222222', key, TEST_CHALLENGE_SECRET);
    store.set(key, { value: firstHash, ttlSeconds: 120 });

    const originalGet = store.get.bind(store);
    let readCount = 0;
    store.get = ((targetKey: string) => {
      const entry = originalGet(targetKey);
      if (targetKey === key && readCount === 0) {
        readCount += 1;
        // Simulate a newer POST /challenge overwriting the key before Lua consumption runs
        store.set(key, { value: secondHash, ttlSeconds: 120 });
      }
      return entry;
    }) as typeof store.get;

    // Act
    const staleVerifyRes = await app.inject({
      method: 'POST',
      url: '/api/v1/enrollments/verify',
      payload: { phoneNumber, otp: '111111' },
    });
    const newerVerifyRes = await app.inject({
      method: 'POST',
      url: '/api/v1/enrollments/verify',
      payload: { phoneNumber, otp: '222222' },
    });

    // Assert
    assert.equal(staleVerifyRes.statusCode, 422);
    const staleBody = staleVerifyRes.json<ApiErrorResponse>();
    assert.equal(staleBody.error.code, 'INVALID_OR_EXPIRED_OTP');
    assert.equal(staleBody.message, 'کد وارد شده صحیح نیست یا منقضی شده است');
    assert.equal(newerVerifyRes.statusCode, 200);
    assert.equal(store.has(key), false);
  });

  it('POST /api/v1/enrollments/verify maps Redis errors to 500 Server error occurred without leaking internals', async () => {
    // Arrange
    const { app: readFailApp } = await createEnrollmentsE2eApp({
      failOnGet: new Error('ECONNREFUSED redis://internal-secret-host:6379'),
    });
    const { app: unlinkFailApp, store: unlinkStore } = await createEnrollmentsE2eApp({
      failOnUnlink: new Error('READONLY redis://internal-replica:6379'),
    });
    apps.push(readFailApp, unlinkFailApp);
    const key = buildEnrollmentChallengeKey('09123456789', TEST_CHALLENGE_SECRET);
    unlinkStore.set(key, {
      value: await hashEnrollmentOtp('482910', key, TEST_CHALLENGE_SECRET),
      ttlSeconds: 120,
    });

    // Act
    const readFailRes = await readFailApp.inject({
      method: 'POST',
      url: '/api/v1/enrollments/verify',
      payload: { phoneNumber: '09123456789', otp: '482910' },
    });
    const unlinkFailRes = await unlinkFailApp.inject({
      method: 'POST',
      url: '/api/v1/enrollments/verify',
      payload: { phoneNumber: '09123456789', otp: '482910' },
    });

    // Assert
    for (const res of [readFailRes, unlinkFailRes]) {
      assert.equal(res.statusCode, 500);
      const body = res.json<ApiErrorResponse>();
      assert.equal(body.success, false);
      assert.equal(body.statusCode, 500);
      assert.equal(body.message, 'Server error occurred');
      assert.equal(body.data, null);
      assert.equal(body.error.code, 'INTERNAL_ERROR');
      assert.equal('details' in body.error, false);
      assert.equal(res.body.includes('internal-secret-host'), false);
      assert.equal(res.body.includes('internal-replica'), false);
    }
  });
});
