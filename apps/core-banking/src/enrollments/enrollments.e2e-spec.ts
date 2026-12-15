import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { EntityManager, MikroORM } from '@mikro-orm/postgresql';
import {
  Body,
  Controller,
  Logger as NestLogger,
  Post,
  RequestMethod,
  VersioningType,
} from '@nestjs/common';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { Logger } from 'nestjs-pino';
import { AppModule } from '../app.module';
import { verifyPassword } from '../common/crypto/argon2id.crypto';
import { Public } from '../auth/decorators/public.decorator';
import { REDIS_CLIENT } from '../common/redis/redis.constants';
import type { ApiErrorResponse, ApiSuccessResponse } from '../common/result/api-result.types';
import { AppConfigService } from '../config/app-config.service';
import { validateEnv, type Env } from '../config/env.config';
import type { EnrollmentStateResponseDto } from './enrollment-state.schema';
import { Enrollment } from './entities/enrollment.entity';
import { EnrollmentStatus, EnrollmentStep } from './entities/enrollment.enums';
import {
  buildEnrollmentChallengeCooldownKey,
  buildEnrollmentChallengeHourlyKey,
  buildEnrollmentChallengeKey,
  buildEnrollmentVerifyHourlyKey,
  buildEnrollmentVerifyMissingKey,
  hashEnrollmentOtp,
} from './enrollment-challenge.crypto';

interface StoredRedisEntry {
  value: string;
  ttlSeconds?: number;
}

const TEST_CHALLENGE_SECRET = 'bluebank-test-enrollment-challenge-secret-32chars';
const TEST_PASSWORD_PEPPER = 'bluebank-test-enrollment-password-pepper-32chars';
const E2E_TEST_PHONE_NUMBERS = [
  '09123456789',
  '09120001122',
  '09128887766',
  '09127776655',
  '09126665544',
  '09125554433',
  '09124443322',
  '09123332211',
  '09122221100',
  '09121110099',
  '09129998877',
  '09128880011',
  '09127770011',
];

@Public()
@Controller('probe-enrollment-optimistic-lock')
class OptimisticLockProbeController {
  constructor(
    private readonly orm: MikroORM,
    private readonly em: EntityManager,
  ) {}

  @Post()
  async triggerStaleVersion(@Body() body: { publicId: string }): Promise<void> {
    const staleEntity = await this.em.findOneOrFail(Enrollment, { publicId: body.publicId });
    const concurrentEm = this.orm.em.fork();
    const freshEntity = await concurrentEm.findOneOrFail(Enrollment, { publicId: body.publicId });
    freshEntity.firstName = 'کاربر هم‌زمان';
    await concurrentEm.flush();

    staleEntity.firstName = 'درخواست قدیمی';
    await this.em.flush();
  }
}

function createMockConfigService(): {
  get: <K extends keyof Env>(key: K) => Env[K];
} {
  const values: Env = {
    ...validateEnv({}),
    NODE_ENV: 'development',
    HOST: '127.0.0.1',
    PORT: 4000,
    CLIENT_URL: 'http://localhost:3000',
    PANEL_URL: 'http://localhost:3001',
    CORS_ORIGINS: ['http://localhost:3000'],
    TRUST_PROXY: false,
    BODY_LIMIT: 1024 * 1024,
    LOG_LEVEL: 'silent',
    DATABASE_URL: 'postgresql://bluebank:bluebank@localhost:5432/bluebank',
    REDIS_HOST: 'localhost',
    REDIS_PORT: 6379,
    REDIS_PASSWORD: undefined,
    REDIS_DB: 0,
    REDIS_KEY_PREFIX: 'bluebank:',
    THROTTLE_SHORT_TTL_SECONDS: 1,
    THROTTLE_SHORT_LIMIT: 10,
    THROTTLE_SHORT_BLOCK_SECONDS: 300,
    THROTTLE_LONG_TTL_MINUTES: 1,
    THROTTLE_LONG_LIMIT: 100,
    THROTTLE_LONG_BLOCK_SECONDS: 3600,
    ENROLLMENT_CHALLENGE_SECRET: TEST_CHALLENGE_SECRET,
    AUTH_PASSWORD_PEPPER: TEST_PASSWORD_PEPPER,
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
  const zsetStore = new Map<string, Map<string, number>>();
  const throttleHits = new Map<string, { count: number; expiresAt: number }>();
  const emitter = new EventEmitter();
  let setCallCount = 0;

  const zremFromZset = (key: string, ...members: string[]): number => {
    const membersMap = zsetStore.get(key);
    if (!membersMap) {
      return 0;
    }
    let removed = 0;
    for (const member of members) {
      if (membersMap.delete(member)) {
        removed += 1;
      }
    }
    if (membersMap.size === 0) {
      zsetStore.delete(key);
      store.delete(key);
    } else {
      const existing = store.get(key);
      store.set(key, {
        value: String(membersMap.size),
        ...(existing?.ttlSeconds ? { ttlSeconds: existing.ttlSeconds } : {}),
      });
    }
    return removed;
  };

  const pruneAndGetZset = (key: string, ttlSeconds: number, nowUs: number): Map<string, number> => {
    const windowStartUs = nowUs - ttlSeconds * 1_000_000;
    const membersMap = zsetStore.get(key) ?? new Map<string, number>();
    for (const [member, score] of membersMap.entries()) {
      if (score <= windowStartUs) {
        membersMap.delete(member);
      }
    }
    if (membersMap.size === 0) {
      zsetStore.delete(key);
      store.delete(key);
    }
    return membersMap;
  };

  const persistZsetCount = (key: string, membersMap: Map<string, number>, ttlSeconds: number) => {
    if (membersMap.size === 0) {
      zsetStore.delete(key);
      store.delete(key);
      return;
    }
    zsetStore.set(key, membersMap);
    store.set(key, {
      value: String(membersMap.size),
      ttlSeconds,
    });
  };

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
        zsetStore.delete(key);
      }
      return unlinked;
    }),
    zrem: mock.fn(async (key: string, ...members: string[]) => zremFromZset(key, ...members)),
    eval: mock.fn(async (script: string, numKeys: number, ...args: Array<string | number>) => {
      if (numKeys === 1 && script.includes('TIME') && String(args[0]).startsWith('throttle:')) {
        const hitKey = String(args[0]);
        const ttlMs = Number(args[1]);
        const limit = Number(args[2]);
        const now = Date.now();
        const existing = throttleHits.get(hitKey);
        const activeCount = existing && existing.expiresAt > now ? existing.count : 0;
        const totalHits = activeCount + 1;
        const isBlocked = totalHits > limit ? 1 : 0;
        if (!isBlocked) {
          throttleHits.set(hitKey, {
            count: totalHits,
            expiresAt: existing && existing.expiresAt > now ? existing.expiresAt : now + ttlMs,
          });
        }
        const timeToExpire = Math.ceil(ttlMs / 1000);
        const timeToBlockExpire = isBlocked ? Math.max(1, Math.ceil(ttlMs / limit / 1000)) : 0;
        return [totalHits, timeToExpire, isBlocked, timeToBlockExpire];
      }

      if (numKeys === 4 && script.includes('VERIFY_LOCKED')) {
        setCallCount += 1;
        if (options.failOnSet) {
          throw options.failOnSet;
        }
        if (options.failOnSetCallNumber?.callNumber === setCallCount) {
          throw options.failOnSetCallNumber.error;
        }
        const cooldownKey = String(args[0]);
        const hourlyKey = String(args[1]);
        const verifyHourlyKey = String(args[2]);
        const verifyMissingKey = String(args[3]);
        const cooldownTtlSeconds = Number(args[4]);
        const hourlyLimit = Number(args[5]);
        const hourlyTtlSeconds = Number(args[6]);
        const verifyHourlyLimit = Number(args[7]);
        const verifyHourlyTtlSeconds = Number(args[8]);
        const attemptMember = String(args[9]);

        if (store.has(cooldownKey)) {
          return 'COOLDOWN';
        }

        const nowUs = Date.now() * 1000;
        const verifyMap = pruneAndGetZset(verifyHourlyKey, verifyHourlyTtlSeconds, nowUs);
        if (verifyMap.size >= verifyHourlyLimit) {
          persistZsetCount(verifyHourlyKey, verifyMap, verifyHourlyTtlSeconds);
          return 'VERIFY_LOCKED';
        }

        const hourlyMap = pruneAndGetZset(hourlyKey, hourlyTtlSeconds, nowUs);
        if (hourlyMap.size >= hourlyLimit) {
          persistZsetCount(hourlyKey, hourlyMap, hourlyTtlSeconds);
          return 'HOURLY_LIMIT';
        }

        hourlyMap.set(attemptMember, nowUs);
        persistZsetCount(hourlyKey, hourlyMap, hourlyTtlSeconds);
        store.set(cooldownKey, {
          value: '1',
          ttlSeconds: cooldownTtlSeconds,
        });
        zsetStore.delete(verifyMissingKey);
        store.delete(verifyMissingKey);
        return 'OK';
      }

      if (numKeys === 3 && script.includes('MISSING_LOCKED')) {
        if (options.failOnGet) {
          throw options.failOnGet;
        }
        const challengeKey = String(args[0]);
        const verifyHourlyKey = String(args[1]);
        const verifyMissingKey = String(args[2]);
        const verifyHourlyLimit = Number(args[3]);
        const verifyHourlyTtlSeconds = Number(args[4]);
        const verifyMissingLimit = Number(args[5]);
        const verifyMissingTtlSeconds = Number(args[6]);
        const attemptMember = String(args[7]);

        const nowUs = Date.now() * 1000;
        const verifyMap = pruneAndGetZset(verifyHourlyKey, verifyHourlyTtlSeconds, nowUs);
        if (verifyMap.size >= verifyHourlyLimit) {
          store.delete(challengeKey);
          persistZsetCount(verifyHourlyKey, verifyMap, verifyHourlyTtlSeconds);
          return ['LOCKED', ''];
        }

        const storedEntry = store.get(challengeKey);
        if (!storedEntry) {
          const missingMap = pruneAndGetZset(verifyMissingKey, verifyMissingTtlSeconds, nowUs);
          if (missingMap.size >= verifyMissingLimit) {
            persistZsetCount(verifyMissingKey, missingMap, verifyMissingTtlSeconds);
            return ['MISSING_LOCKED', ''];
          }
          missingMap.set(attemptMember, nowUs);
          persistZsetCount(verifyMissingKey, missingMap, verifyMissingTtlSeconds);
          return ['MISSING', ''];
        }

        verifyMap.set(attemptMember, nowUs);
        persistZsetCount(verifyHourlyKey, verifyMap, verifyHourlyTtlSeconds);
        return ['OK', storedEntry.value];
      }

      if (numKeys === 3 && script.includes('ZREM')) {
        if (options.failOnUnlink) {
          throw options.failOnUnlink;
        }
        const challengeKey = String(args[0]);
        const verifyHourlyKey = String(args[1]);
        const verifyMissingKey = String(args[2]);
        const expectedValue = String(args[3]);
        const attemptMember = String(args[4]);

        zremFromZset(verifyHourlyKey, attemptMember);
        if (store.get(challengeKey)?.value === expectedValue) {
          store.delete(challengeKey);
          zsetStore.delete(verifyMissingKey);
          store.delete(verifyMissingKey);
          return 1;
        }
        return 0;
      }

      if (numKeys === 2 && script.includes('ZREMRANGEBYSCORE')) {
        if (options.failOnUnlink) {
          throw options.failOnUnlink;
        }
        const challengeKey = String(args[0]);
        const verifyHourlyKey = String(args[1]);
        const expectedValue = String(args[2]);
        const verifyHourlyLimit = Number(args[3]);
        const verifyHourlyTtlSeconds = Number(args[4]);

        const nowUs = Date.now() * 1000;
        const verifyMap = pruneAndGetZset(verifyHourlyKey, verifyHourlyTtlSeconds, nowUs);
        if (verifyMap.size > 0) {
          persistZsetCount(verifyHourlyKey, verifyMap, verifyHourlyTtlSeconds);
        }
        if (
          verifyMap.size >= verifyHourlyLimit &&
          store.get(challengeKey)?.value === expectedValue
        ) {
          store.delete(challengeKey);
        }
        return verifyMap.size;
      }

      if (options.failOnUnlink) {
        throw options.failOnUnlink;
      }
      if (numKeys !== 1) {
        return 0;
      }
      const key = String(args[0]);
      const expectedValue = String(args[1]);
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

interface CreateEnrollmentsE2eAppOptions {
  redisOptions?: InMemoryRedisOptions;
  entityManagerOverride?: Pick<EntityManager, 'findOne' | 'create' | 'flush'>;
  controllers?: Array<new (...args: never[]) => unknown>;
}

function isCreateAppOptions(
  options: InMemoryRedisOptions | CreateEnrollmentsE2eAppOptions,
): options is CreateEnrollmentsE2eAppOptions {
  return (
    'redisOptions' in options || 'entityManagerOverride' in options || 'controllers' in options
  );
}

async function createEnrollmentsE2eApp(
  options: InMemoryRedisOptions | CreateEnrollmentsE2eAppOptions = {},
): Promise<{ app: NestFastifyApplication; store: Map<string, StoredRedisEntry> }> {
  const resolvedOptions: CreateEnrollmentsE2eAppOptions = isCreateAppOptions(options)
    ? options
    : { redisOptions: options };
  const mockConfig = createMockConfigService();
  const { client, store } = createInMemoryRedisClient(resolvedOptions.redisOptions ?? {});

  const builder = Test.createTestingModule({
    imports: [AppModule],
    ...(resolvedOptions.controllers ? { controllers: resolvedOptions.controllers } : {}),
  })
    .overrideProvider(AppConfigService)
    .useValue(mockConfig)
    .overrideProvider(REDIS_CLIENT)
    .useValue(client);

  if (resolvedOptions.entityManagerOverride) {
    builder.overrideProvider(EntityManager).useValue(resolvedOptions.entityManagerOverride);
  }

  const moduleRef = await builder.compile();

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
  let testStartedAt = new Date();

  beforeEach(() => {
    testStartedAt = new Date();
  });

  afterEach(async () => {
    while (apps.length > 0) {
      const app = apps.pop();
      if (app) {
        const orm = app.get(MikroORM);
        if (await orm.isConnected()) {
          const em = orm.em.fork();
          await em.nativeDelete(Enrollment, {
            phoneNumber: { $in: E2E_TEST_PHONE_NUMBERS },
            createdAt: { $gte: testStartedAt },
          });
        }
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
    const verifyBody = verifyRes.json<ApiSuccessResponse<EnrollmentStateResponseDto>>();
    assert.equal(verifyBody.success, true);
    assert.equal(verifyBody.statusCode, 200);
    assert.equal(verifyBody.message, 'Enrollment challenge verified successfully');
    assert.equal(verifyBody.error, null);
    assert.equal(verifyBody.path, '/api/v1/enrollments/verify');
    assert.equal(store.has(key), false);

    const savedEnrollments = await app
      .get(MikroORM)
      .em.fork()
      .find(Enrollment, { phoneNumber: '09123456789', createdAt: { $gte: testStartedAt } });
    assert.equal(savedEnrollments.length, 1);
    assert.match(savedEnrollments[0].id, /^\d+$/);
    assert.equal(savedEnrollments[0].phoneNumber, '09123456789');
    assert.equal(savedEnrollments[0].status, EnrollmentStatus.INITIAL);
    assert.equal(savedEnrollments[0].currentStep, EnrollmentStep.NATIONAL_CODE);
    assert.equal(savedEnrollments[0].version, 1);
    assert.ok(savedEnrollments[0].createdAt instanceof Date);
    assert.equal(savedEnrollments[0].updatedAt, null);
    assert.equal(savedEnrollments[0].createdBy, null);
    assert.equal(savedEnrollments[0].updatedBy, null);
    assert.deepEqual(verifyBody.data, {
      publicId: savedEnrollments[0].publicId,
      status: EnrollmentStatus.INITIAL,
      currentStep: EnrollmentStep.NATIONAL_CODE,
      expiresAt: savedEnrollments[0].expiresAt.toISOString(),
    });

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

  it('POST /api/v1/enrollments/challenge enforces 5/hour per-phone limit across rotating IPs without resetting hourly key on cooldown or verify', async (t) => {
    // Arrange
    const debugLogMock = mock.method(NestLogger.prototype, 'debug', () => undefined);
    t.after(() => debugLogMock.mock.restore());
    const { app, store } = await createEnrollmentsE2eApp();
    apps.push(app);
    const phoneNumber = '09123456789';
    const cooldownKey = buildEnrollmentChallengeCooldownKey(phoneNumber, TEST_CHALLENGE_SECRET);
    const hourlyKey = buildEnrollmentChallengeHourlyKey(phoneNumber, TEST_CHALLENGE_SECRET);
    const responses: Array<Awaited<ReturnType<typeof app.inject>>> = [];

    // Act
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      store.delete(cooldownKey);
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/enrollments/challenge',
        remoteAddress: `203.0.113.${attempt}`,
        payload: { phoneNumber },
      });
      responses.push(res);
    }

    // Cooldown rejection must not wipe or corrupt hourly quota; verify must not reset hourly quota either
    const duringCooldownRes = await app.inject({
      method: 'POST',
      url: '/api/v1/enrollments/challenge',
      remoteAddress: '203.0.113.50',
      payload: { phoneNumber },
    });
    const lastCall = debugLogMock.mock.calls[debugLogMock.mock.calls.length - 1];
    const lastOtpMatch = String(lastCall?.arguments[0] ?? '').match(/(\d{6})$/);
    const verifyRes = await app.inject({
      method: 'POST',
      url: '/api/v1/enrollments/verify',
      remoteAddress: '203.0.113.51',
      payload: { phoneNumber, otp: lastOtpMatch?.[1] ?? '000000' },
    });

    // Even after cooldown expires and OTP is verified, 6th request from a new IP within 1h is blocked
    store.delete(cooldownKey);
    const sixthRes = await app.inject({
      method: 'POST',
      url: '/api/v1/enrollments/challenge',
      remoteAddress: '203.0.113.6',
      payload: { phoneNumber },
    });

    // Assert
    for (const res of responses) {
      assert.equal(res.statusCode, 200);
    }
    assert.equal(duringCooldownRes.statusCode, 429);
    assert.equal(
      duringCooldownRes.json<ApiErrorResponse>().error.code,
      'CHALLENGE_COOLDOWN_ACTIVE',
    );
    assert.equal(verifyRes.statusCode, 200);
    assert.equal(sixthRes.statusCode, 429);
    const sixthBody = sixthRes.json<ApiErrorResponse>();
    assert.equal(sixthBody.success, false);
    assert.equal(sixthBody.statusCode, 429);
    assert.equal(sixthBody.error.code, 'CHALLENGE_HOURLY_LIMIT_EXCEEDED');
    assert.equal(
      sixthBody.message,
      'تعداد درخواست‌های کد تایید برای این شماره به سقف مجاز ساعتی رسیده است؛ لطفاً یک ساعت دیگر تلاش کنید',
    );
    assert.deepEqual(store.get(hourlyKey), { value: '5', ttlSeconds: 3600 });
    assert.equal(store.has(cooldownKey), false);
  });

  it('applies per-endpoint @RateLimit on /enrollments/challenge without blocking /enrollments/verify for the same IP', async () => {
    // Arrange
    const { app } = await createEnrollmentsE2eApp();
    apps.push(app);
    const attackerIp = '198.51.100.42';

    // Act
    const challengeStatuses: number[] = [];
    for (let i = 0; i < 6; i += 1) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/enrollments/challenge',
        remoteAddress: attackerIp,
        payload: { phoneNumber: `0912345678${i}` },
      });
      challengeStatuses.push(res.statusCode);
    }
    const sixthChallengeRes = await app.inject({
      method: 'POST',
      url: '/api/v1/enrollments/challenge',
      remoteAddress: attackerIp,
      payload: { phoneNumber: '09123456789' },
    });
    const verifyRes = await app.inject({
      method: 'POST',
      url: '/api/v1/enrollments/verify',
      remoteAddress: attackerIp,
      payload: { phoneNumber: '09123456789', otp: '482910' },
    });

    // Assert
    assert.deepEqual(challengeStatuses, [200, 200, 200, 200, 200, 429]);
    assert.equal(sixthChallengeRes.statusCode, 429);
    assert.equal(sixthChallengeRes.json<ApiErrorResponse>().error.code, 'RATE_LIMITED');
    assert.equal(verifyRes.statusCode, 422);
  });

  it('POST /api/v1/enrollments/verify invalidates challenge after 5 failed attempts across rotating IPs and blocks challenge recreation for 1 hour', async (t) => {
    // Arrange
    const debugLogMock = mock.method(NestLogger.prototype, 'debug', () => undefined);
    t.after(() => debugLogMock.mock.restore());
    const { app, store } = await createEnrollmentsE2eApp();
    apps.push(app);
    const phoneNumber = '09123456789';
    const challengeKey = buildEnrollmentChallengeKey(phoneNumber, TEST_CHALLENGE_SECRET);
    const cooldownKey = buildEnrollmentChallengeCooldownKey(phoneNumber, TEST_CHALLENGE_SECRET);
    const verifyHourlyKey = buildEnrollmentVerifyHourlyKey(phoneNumber, TEST_CHALLENGE_SECRET);

    await app.inject({
      method: 'POST',
      url: '/api/v1/enrollments/challenge',
      remoteAddress: '203.0.113.1',
      payload: { phoneNumber },
    });
    const issuedOtpMatch = String(debugLogMock.mock.calls[0]?.arguments[0] ?? '').match(/(\d{6})$/);
    const validOtp = issuedOtpMatch?.[1] ?? '000000';
    const wrongOtp = validOtp === '999999' ? '888888' : '999999';

    // Act
    const failedResponses: Array<Awaited<ReturnType<typeof app.inject>>> = [];
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/enrollments/verify',
        remoteAddress: `203.0.113.${attempt + 10}`,
        payload: { phoneNumber, otp: wrongOtp },
      });
      failedResponses.push(res);
    }
    const challengeStillExistsAfterFourFailures = store.has(challengeKey);

    const fifthWrongRes = await app.inject({
      method: 'POST',
      url: '/api/v1/enrollments/verify',
      remoteAddress: '203.0.113.15',
      payload: { phoneNumber, otp: wrongOtp },
    });
    const challengeExistsAfterFifthFailure = store.has(challengeKey);

    const sixthVerifyWithValidOtpRes = await app.inject({
      method: 'POST',
      url: '/api/v1/enrollments/verify',
      remoteAddress: '203.0.113.16',
      payload: { phoneNumber, otp: validOtp },
    });

    // Even after cooldown expires, attacker cannot recreate the OTP key to guess 5 more times
    store.delete(cooldownKey);
    const challengeRecreateRes = await app.inject({
      method: 'POST',
      url: '/api/v1/enrollments/challenge',
      remoteAddress: '203.0.113.17',
      payload: { phoneNumber },
    });

    // Assert
    for (const res of failedResponses) {
      assert.equal(res.statusCode, 422);
      assert.equal(res.json<ApiErrorResponse>().error.code, 'INVALID_OR_EXPIRED_OTP');
    }
    assert.equal(challengeStillExistsAfterFourFailures, true);
    assert.equal(fifthWrongRes.statusCode, 422);
    assert.equal(fifthWrongRes.json<ApiErrorResponse>().error.code, 'INVALID_OR_EXPIRED_OTP');
    assert.equal(challengeExistsAfterFifthFailure, false);

    assert.equal(sixthVerifyWithValidOtpRes.statusCode, 429);
    const sixthBody = sixthVerifyWithValidOtpRes.json<ApiErrorResponse>();
    assert.equal(sixthBody.error.code, 'OTP_VERIFY_ATTEMPTS_EXCEEDED');
    assert.equal(
      sixthBody.message,
      'تعداد تلاش‌های ناموفق برای تایید کد بیش از حد مجاز بوده است؛ لطفاً کمی بعد دوباره تلاش کنید',
    );

    assert.equal(challengeRecreateRes.statusCode, 429);
    assert.equal(
      challengeRecreateRes.json<ApiErrorResponse>().error.code,
      'OTP_VERIFY_ATTEMPTS_EXCEEDED',
    );
    assert.deepEqual(store.get(verifyHourlyKey), { value: '5', ttlSeconds: 3600 });
  });

  it('POST /api/v1/enrollments/verify caps concurrent requests from different IPs atomically at 5 attempts and carries failures across challenges', async (t) => {
    // Arrange
    const debugLogMock = mock.method(NestLogger.prototype, 'debug', () => undefined);
    t.after(() => debugLogMock.mock.restore());
    const { app, store } = await createEnrollmentsE2eApp();
    apps.push(app);

    // Part A: 10 concurrent wrong verify guesses from 10 distinct IPs on phone A
    const phoneA = '09123456789';
    const challengeKeyA = buildEnrollmentChallengeKey(phoneA, TEST_CHALLENGE_SECRET);
    await app.inject({
      method: 'POST',
      url: '/api/v1/enrollments/challenge',
      remoteAddress: '203.0.113.1',
      payload: { phoneNumber: phoneA },
    });

    // Part B: 3 failed attempts on phone B challenge #1 -> new challenge #2 only leaves 2 attempts
    const phoneB = '09351112233';
    const cooldownKeyB = buildEnrollmentChallengeCooldownKey(phoneB, TEST_CHALLENGE_SECRET);
    await app.inject({
      method: 'POST',
      url: '/api/v1/enrollments/challenge',
      remoteAddress: '203.0.113.2',
      payload: { phoneNumber: phoneB },
    });

    // Act
    const concurrentResults = await Promise.all(
      Array.from({ length: 10 }, (_, idx) =>
        app.inject({
          method: 'POST',
          url: '/api/v1/enrollments/verify',
          remoteAddress: `198.51.100.${idx + 1}`,
          payload: { phoneNumber: phoneA, otp: `00000${idx}` },
        }),
      ),
    );

    for (let i = 0; i < 3; i += 1) {
      await app.inject({
        method: 'POST',
        url: '/api/v1/enrollments/verify',
        remoteAddress: `198.51.100.${20 + i}`,
        payload: { phoneNumber: phoneB, otp: '000000' },
      });
    }
    store.delete(cooldownKeyB);
    const challengeB2Res = await app.inject({
      method: 'POST',
      url: '/api/v1/enrollments/challenge',
      remoteAddress: '198.51.100.30',
      payload: { phoneNumber: phoneB },
    });
    const bFail4 = await app.inject({
      method: 'POST',
      url: '/api/v1/enrollments/verify',
      remoteAddress: '198.51.100.31',
      payload: { phoneNumber: phoneB, otp: '000000' },
    });
    const bFail5 = await app.inject({
      method: 'POST',
      url: '/api/v1/enrollments/verify',
      remoteAddress: '198.51.100.32',
      payload: { phoneNumber: phoneB, otp: '000000' },
    });
    const bLocked6 = await app.inject({
      method: 'POST',
      url: '/api/v1/enrollments/verify',
      remoteAddress: '198.51.100.33',
      payload: { phoneNumber: phoneB, otp: '000000' },
    });

    // Assert
    const concurrent422 = concurrentResults.filter((r) => r.statusCode === 422).length;
    const concurrent429 = concurrentResults.filter((r) => r.statusCode === 429).length;
    assert.equal(concurrent422, 5);
    assert.equal(concurrent429, 5);
    assert.equal(store.has(challengeKeyA), false);

    assert.equal(challengeB2Res.statusCode, 200);
    assert.equal(bFail4.statusCode, 422);
    assert.equal(bFail5.statusCode, 422);
    assert.equal(bLocked6.statusCode, 429);
    assert.equal(bLocked6.json<ApiErrorResponse>().error.code, 'OTP_VERIFY_ATTEMPTS_EXCEEDED');
  });

  it('POST /api/v1/enrollments/verify limits blind probes without active challenge and lets legitimate /challenge clear probe noise while keeping @RateLimit isolated on /verify', async (t) => {
    // Arrange
    const debugLogMock = mock.method(NestLogger.prototype, 'debug', () => undefined);
    t.after(() => debugLogMock.mock.restore());
    const { app, store } = await createEnrollmentsE2eApp();
    apps.push(app);
    const victimPhone = '09120001122';
    const verifyMissingKey = buildEnrollmentVerifyMissingKey(victimPhone, TEST_CHALLENGE_SECRET);
    const attackerIp = '198.51.100.99';

    // Act
    const blindStatuses: number[] = [];
    for (let i = 0; i < 6; i += 1) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/enrollments/verify',
        remoteAddress: `203.0.113.${80 + i}`,
        payload: { phoneNumber: victimPhone, otp: '111111' },
      });
      blindStatuses.push(res.statusCode);
    }
    const legitChallengeAfterNoise = await app.inject({
      method: 'POST',
      url: '/api/v1/enrollments/challenge',
      remoteAddress: '203.0.113.90',
      payload: { phoneNumber: victimPhone },
    });
    const issuedOtpMatch = String(debugLogMock.mock.calls[0]?.arguments[0] ?? '').match(/(\d{6})$/);
    const legitVerifyAfterNoise = await app.inject({
      method: 'POST',
      url: '/api/v1/enrollments/verify',
      remoteAddress: '203.0.113.90',
      payload: { phoneNumber: victimPhone, otp: issuedOtpMatch?.[1] ?? '000000' },
    });

    // Also test single-IP @RateLimit burst on /verify does not block /challenge
    const singleIpVerifyStatuses: number[] = [];
    for (let i = 0; i < 6; i += 1) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/enrollments/verify',
        remoteAddress: attackerIp,
        payload: { phoneNumber: `0912345670${i}`, otp: '482910' },
      });
      singleIpVerifyStatuses.push(res.statusCode);
    }
    const sixthVerifySingleIp = await app.inject({
      method: 'POST',
      url: '/api/v1/enrollments/verify',
      remoteAddress: attackerIp,
      payload: { phoneNumber: '09123456799', otp: '482910' },
    });
    const challengeSameIpRes = await app.inject({
      method: 'POST',
      url: '/api/v1/enrollments/challenge',
      remoteAddress: attackerIp,
      payload: { phoneNumber: '09123456799' },
    });

    // Assert
    assert.deepEqual(blindStatuses, [422, 422, 422, 422, 422, 429]);
    assert.equal(legitChallengeAfterNoise.statusCode, 200);
    assert.equal(legitVerifyAfterNoise.statusCode, 200);
    assert.equal(store.has(verifyMissingKey), false);

    assert.deepEqual(singleIpVerifyStatuses, [422, 422, 422, 422, 422, 429]);
    assert.equal(sixthVerifySingleIp.statusCode, 429);
    assert.equal(sixthVerifySingleIp.json<ApiErrorResponse>().error.code, 'RATE_LIMITED');
    assert.ok(sixthVerifySingleIp.headers['retry-after']);
    assert.equal(challengeSameIpRes.statusCode, 200);
  });

  it('POST /api/v1/enrollments/verify returns the same publicId within 24h and maps DB errors to 500 without leaking internals', async () => {
    // Arrange
    const { app, store } = await createEnrollmentsE2eApp();
    const { app: dbFailApp, store: dbFailStore } = await createEnrollmentsE2eApp({
      entityManagerOverride: {
        findOne: async () => null,
        create: () => {
          const enrollment = new Enrollment();
          enrollment.phoneNumber = '09128887766';
          return enrollment;
        },
        flush: async () => {
          throw new Error(
            'connect ECONNREFUSED postgresql://bluebank:secret@db-internal:5432/bluebank',
          );
        },
      },
    });
    apps.push(app, dbFailApp);

    const phoneNumber = '09128887766';
    const key = buildEnrollmentChallengeKey(phoneNumber, TEST_CHALLENGE_SECRET);
    store.set(key, {
      value: await hashEnrollmentOtp('111111', key, TEST_CHALLENGE_SECRET),
      ttlSeconds: 120,
    });

    // Act
    const firstVerifyRes = await app.inject({
      method: 'POST',
      url: '/api/v1/enrollments/verify',
      payload: { phoneNumber: '+98 912 888 7766', otp: '111111' },
    });

    store.set(key, {
      value: await hashEnrollmentOtp('222222', key, TEST_CHALLENGE_SECRET),
      ttlSeconds: 120,
    });
    const secondVerifyRes = await app.inject({
      method: 'POST',
      url: '/api/v1/enrollments/verify',
      payload: { phoneNumber: '۰۹۱۲۸۸۸۷۷۶۶', otp: '۲۲۲۲۲۲' },
    });

    dbFailStore.set(key, {
      value: await hashEnrollmentOtp('333333', key, TEST_CHALLENGE_SECRET),
      ttlSeconds: 120,
    });
    const dbFailVerifyRes = await dbFailApp.inject({
      method: 'POST',
      url: '/api/v1/enrollments/verify',
      payload: { phoneNumber, otp: '333333' },
    });

    // Assert
    assert.equal(firstVerifyRes.statusCode, 200);
    assert.equal(secondVerifyRes.statusCode, 200);
    const firstData = firstVerifyRes.json<ApiSuccessResponse<EnrollmentStateResponseDto>>().data;
    const secondData = secondVerifyRes.json<ApiSuccessResponse<EnrollmentStateResponseDto>>().data;
    assert.equal(firstData.publicId, secondData.publicId);
    assert.equal(firstData.status, EnrollmentStatus.INITIAL);
    assert.equal(firstData.currentStep, EnrollmentStep.NATIONAL_CODE);

    const persistedRows = await app
      .get(MikroORM)
      .em.fork()
      .find(
        Enrollment,
        { phoneNumber, createdAt: { $gte: testStartedAt } },
        { orderBy: { id: 'ASC' } },
      );
    assert.equal(persistedRows.length, 1);
    assert.equal(persistedRows[0].publicId, firstData.publicId);

    assert.equal(dbFailVerifyRes.statusCode, 500);
    const dbFailBody = dbFailVerifyRes.json<ApiErrorResponse>();
    assert.equal(dbFailBody.success, false);
    assert.equal(dbFailBody.statusCode, 500);
    assert.equal(dbFailBody.message, 'Server error occurred');
    assert.equal(dbFailBody.error.code, 'INTERNAL_ERROR');
    assert.equal(dbFailVerifyRes.body.includes('db-internal'), false);
    assert.equal(dbFailVerifyRes.body.includes('secret'), false);
    assert.equal(dbFailStore.has(key), false);
  });

  it('POST /api/v1/enrollments/verify expires stale IN_PROGRESS enrollment, preserves data, allows reusing nationalCode/username, and keeps PENDING_REVIEW active', async () => {
    // Arrange
    const { app, store } = await createEnrollmentsE2eApp();
    apps.push(app);
    const orm = app.get(MikroORM);

    const expiringPhone = '09127776655';
    const expiringKey = buildEnrollmentChallengeKey(expiringPhone, TEST_CHALLENGE_SECRET);
    store.set(expiringKey, {
      value: await hashEnrollmentOtp('111111', expiringKey, TEST_CHALLENGE_SECRET),
      ttlSeconds: 120,
    });
    await app.inject({
      method: 'POST',
      url: '/api/v1/enrollments/verify',
      payload: { phoneNumber: expiringPhone, otp: '111111' },
    });

    const editEm = orm.em.fork();
    const firstEnrollment = await editEm.findOneOrFail(Enrollment, { phoneNumber: expiringPhone });
    firstEnrollment.status = EnrollmentStatus.IN_PROGRESS;
    firstEnrollment.currentStep = EnrollmentStep.USERNAME;
    firstEnrollment.nationalCode = '0012345678';
    firstEnrollment.username = 'reusable_user';
    firstEnrollment.expiresAt = new Date(Date.now() - 60_000);
    await editEm.flush();

    const reviewPhone = '09126665544';
    const reviewKey = buildEnrollmentChallengeKey(reviewPhone, TEST_CHALLENGE_SECRET);
    store.set(reviewKey, {
      value: await hashEnrollmentOtp('222222', reviewKey, TEST_CHALLENGE_SECRET),
      ttlSeconds: 120,
    });
    await app.inject({
      method: 'POST',
      url: '/api/v1/enrollments/verify',
      payload: { phoneNumber: reviewPhone, otp: '222222' },
    });

    const reviewEm = orm.em.fork();
    const reviewEnrollment = await reviewEm.findOneOrFail(Enrollment, { phoneNumber: reviewPhone });
    reviewEnrollment.status = EnrollmentStatus.PENDING_REVIEW;
    reviewEnrollment.currentStep = EnrollmentStep.COMPLETED;
    reviewEnrollment.expiresAt = new Date(Date.now() - 60_000);
    await reviewEm.flush();

    // Act
    store.set(expiringKey, {
      value: await hashEnrollmentOtp('333333', expiringKey, TEST_CHALLENGE_SECRET),
      ttlSeconds: 120,
    });
    const reopenedRes = await app.inject({
      method: 'POST',
      url: '/api/v1/enrollments/verify',
      payload: { phoneNumber: expiringPhone, otp: '333333' },
    });

    store.set(reviewKey, {
      value: await hashEnrollmentOtp('444444', reviewKey, TEST_CHALLENGE_SECRET),
      ttlSeconds: 120,
    });
    const reviewVerifyRes = await app.inject({
      method: 'POST',
      url: '/api/v1/enrollments/verify',
      payload: { phoneNumber: reviewPhone, otp: '444444' },
    });

    const reopenedData = reopenedRes.json<ApiSuccessResponse<EnrollmentStateResponseDto>>().data;
    const reuseEm = orm.em.fork();
    const newEnrollment = await reuseEm.findOneOrFail(Enrollment, {
      publicId: reopenedData.publicId,
    });
    newEnrollment.nationalCode = '0012345678';
    newEnrollment.username = 'reusable_user';
    await reuseEm.flush();

    // Assert
    assert.equal(reopenedRes.statusCode, 200);
    assert.notEqual(reopenedData.publicId, firstEnrollment.publicId);
    assert.equal(reopenedData.status, EnrollmentStatus.INITIAL);
    assert.equal(reopenedData.currentStep, EnrollmentStep.NATIONAL_CODE);

    const historyRows = await orm.em
      .fork()
      .find(Enrollment, { phoneNumber: expiringPhone }, { orderBy: { id: 'ASC' } });
    assert.equal(historyRows.length, 2);
    assert.equal(historyRows[0].status, EnrollmentStatus.EXPIRED);
    assert.equal(historyRows[0].nationalCode, '0012345678');
    assert.equal(historyRows[0].username, 'reusable_user');
    assert.equal(historyRows[1].status, EnrollmentStatus.INITIAL);
    assert.equal(historyRows[1].nationalCode, '0012345678');
    assert.equal(historyRows[1].username, 'reusable_user');

    assert.equal(reviewVerifyRes.statusCode, 200);
    const reviewData = reviewVerifyRes.json<ApiSuccessResponse<EnrollmentStateResponseDto>>().data;
    assert.equal(reviewData.publicId, reviewEnrollment.publicId);
    assert.equal(reviewData.status, EnrollmentStatus.PENDING_REVIEW);
    assert.equal(reviewData.currentStep, EnrollmentStep.COMPLETED);
  });

  it('maps stale Enrollment version OptimisticLockError to 409 ENROLLMENT_CHANGED', async () => {
    // Arrange
    const { app, store } = await createEnrollmentsE2eApp({
      controllers: [OptimisticLockProbeController],
    });
    apps.push(app);
    const phoneNumber = '09125554433';
    const key = buildEnrollmentChallengeKey(phoneNumber, TEST_CHALLENGE_SECRET);
    store.set(key, {
      value: await hashEnrollmentOtp('555555', key, TEST_CHALLENGE_SECRET),
      ttlSeconds: 120,
    });
    const verifyRes = await app.inject({
      method: 'POST',
      url: '/api/v1/enrollments/verify',
      payload: { phoneNumber, otp: '555555' },
    });
    const { publicId } = verifyRes.json<ApiSuccessResponse<EnrollmentStateResponseDto>>().data;

    // Act
    const conflictRes = await app.inject({
      method: 'POST',
      url: '/api/v1/probe-enrollment-optimistic-lock',
      payload: { publicId },
    });

    // Assert
    assert.equal(conflictRes.statusCode, 409);
    const body = conflictRes.json<ApiErrorResponse>();
    assert.equal(body.success, false);
    assert.equal(body.statusCode, 409);
    assert.equal(body.error.code, 'ENROLLMENT_CHANGED');
    assert.equal(
      body.message,
      'وضعیت پرونده تغییر کرده است؛ لطفاً صفحه را بازآوری کرده و دوباره تلاش کنید',
    );
  });

  it('completes full text step flow NATIONAL_CODE -> OCCUPATION, hashes password with Argon2id, and serves GET /enrollments/:publicId', async () => {
    // Arrange
    const { app, store } = await createEnrollmentsE2eApp();
    apps.push(app);
    const orm = app.get(MikroORM);
    const phoneNumber = '09124443322';
    const challengeKey = buildEnrollmentChallengeKey(phoneNumber, TEST_CHALLENGE_SECRET);
    store.set(challengeKey, {
      value: await hashEnrollmentOtp('112233', challengeKey, TEST_CHALLENGE_SECRET),
      ttlSeconds: 120,
    });
    const verifyRes = await app.inject({
      method: 'POST',
      url: '/api/v1/enrollments/verify',
      payload: { phoneNumber, otp: '112233' },
    });
    const { publicId } = verifyRes.json<ApiSuccessResponse<EnrollmentStateResponseDto>>().data;

    // Act
    const initialStateRes = await app.inject({
      method: 'GET',
      url: `/api/v1/enrollments/${publicId}`,
    });
    const natRes = await app.inject({
      method: 'PUT',
      url: `/api/v1/enrollments/${publicId}/national-code`,
      payload: { nationalCode: '۰۰۱۳۵۲۰۸۴۹' },
    });
    const fullNameRes = await app.inject({
      method: 'PUT',
      url: `/api/v1/enrollments/${publicId}/full-name`,
      payload: { firstName: '  علي  ', lastName: 'كريمي' },
    });
    const birthDateRes = await app.inject({
      method: 'PUT',
      url: `/api/v1/enrollments/${publicId}/birth-date`,
      payload: { birthDate: '1998-05-14' },
    });
    const referralRes = await app.inject({
      method: 'PUT',
      url: `/api/v1/enrollments/${publicId}/referral-code`,
      payload: { referralCode: null },
    });
    const usernameRes = await app.inject({
      method: 'PUT',
      url: `/api/v1/enrollments/${publicId}/username`,
      payload: { username: '  Ali_Rezaei99  ' },
    });
    const passwordRes = await app.inject({
      method: 'PUT',
      url: `/api/v1/enrollments/${publicId}/password`,
      payload: { password: 'BlueBank2026' },
    });
    const occupationRes = await app.inject({
      method: 'PUT',
      url: `/api/v1/enrollments/${publicId}/occupation`,
      payload: { occupationCode: 'SOFTWARE_IT_SPECIALIST' },
    });
    const finalStateRes = await app.inject({
      method: 'GET',
      url: `/api/v1/enrollments/${publicId}`,
    });

    // Assert
    assert.equal(initialStateRes.statusCode, 200);
    assert.equal(
      initialStateRes.json<ApiSuccessResponse<EnrollmentStateResponseDto>>().data.currentStep,
      EnrollmentStep.NATIONAL_CODE,
    );

    const stepResponses = [
      { res: natRes, status: EnrollmentStatus.IN_PROGRESS, nextStep: EnrollmentStep.FULL_NAME },
      {
        res: fullNameRes,
        status: EnrollmentStatus.IN_PROGRESS,
        nextStep: EnrollmentStep.BIRTH_DATE,
      },
      {
        res: birthDateRes,
        status: EnrollmentStatus.IN_PROGRESS,
        nextStep: EnrollmentStep.REFERRAL_CODE,
      },
      { res: referralRes, status: EnrollmentStatus.IN_PROGRESS, nextStep: EnrollmentStep.USERNAME },
      { res: usernameRes, status: EnrollmentStatus.IN_PROGRESS, nextStep: EnrollmentStep.PASSWORD },
      {
        res: passwordRes,
        status: EnrollmentStatus.IN_PROGRESS,
        nextStep: EnrollmentStep.OCCUPATION,
      },
      {
        res: occupationRes,
        status: EnrollmentStatus.IN_PROGRESS,
        nextStep: EnrollmentStep.VIDEO_VERIFICATION,
      },
    ];

    for (const item of stepResponses) {
      assert.equal(item.res.statusCode, 200);
      const body = item.res.json<ApiSuccessResponse<EnrollmentStateResponseDto>>();
      assert.equal(body.success, true);
      assert.equal(body.data.publicId, publicId);
      assert.equal(body.data.status, item.status);
      assert.equal(body.data.currentStep, item.nextStep);
    }

    assert.equal(finalStateRes.statusCode, 200);
    assert.equal(
      finalStateRes.json<ApiSuccessResponse<EnrollmentStateResponseDto>>().data.currentStep,
      EnrollmentStep.VIDEO_VERIFICATION,
    );

    const saved = await orm.em
      .fork()
      .findOneOrFail(Enrollment, { publicId }, { populate: ['occupation'] });
    assert.equal(saved.nationalCode, '0013520849');
    assert.equal(saved.firstName, 'علی');
    assert.equal(saved.lastName, 'کریمی');
    assert.equal(saved.birthDate, '1998-05-14');
    assert.equal(saved.referralCode, null);
    assert.equal(saved.username, 'ali_rezaei99');
    assert.equal(saved.occupation?.code, 'SOFTWARE_IT_SPECIALIST');
    assert.equal(saved.occupation?.title, 'برنامه‌نویس / متخصص فناوری اطلاعات (IT)');
    assert.ok(saved.passwordHash);
    assert.notEqual(saved.passwordHash, 'BlueBank2026');
    assert.match(saved.passwordHash, /^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    assert.equal(
      await verifyPassword('BlueBank2026', saved.passwordHash, TEST_PASSWORD_PEPPER),
      true,
    );
  });

  it('rejects skipping ahead with 409 ENROLLMENT_STEP_NOT_ALLOWED and preserves currentStep when editing earlier steps', async () => {
    // Arrange
    const { app, store } = await createEnrollmentsE2eApp();
    apps.push(app);
    const orm = app.get(MikroORM);
    const phoneNumber = '09123332211';
    const challengeKey = buildEnrollmentChallengeKey(phoneNumber, TEST_CHALLENGE_SECRET);
    store.set(challengeKey, {
      value: await hashEnrollmentOtp('223344', challengeKey, TEST_CHALLENGE_SECRET),
      ttlSeconds: 120,
    });
    const verifyRes = await app.inject({
      method: 'POST',
      url: '/api/v1/enrollments/verify',
      payload: { phoneNumber, otp: '223344' },
    });
    const { publicId } = verifyRes.json<ApiSuccessResponse<EnrollmentStateResponseDto>>().data;

    // Act
    const skipAheadRes = await app.inject({
      method: 'PUT',
      url: `/api/v1/enrollments/${publicId}/full-name`,
      payload: { firstName: 'سارا', lastName: 'احمدی' },
    });

    await app.inject({
      method: 'PUT',
      url: `/api/v1/enrollments/${publicId}/national-code`,
      payload: { nationalCode: '0084575948' },
    });
    await app.inject({
      method: 'PUT',
      url: `/api/v1/enrollments/${publicId}/full-name`,
      payload: { firstName: 'مریم', lastName: 'حسینی' },
    });
    await app.inject({
      method: 'PUT',
      url: `/api/v1/enrollments/${publicId}/birth-date`,
      payload: { birthDate: '1997-07-20' },
    });
    await app.inject({
      method: 'PUT',
      url: `/api/v1/enrollments/${publicId}/referral-code`,
      payload: { referralCode: 'BLUE2026' },
    });

    const editEarlierNameRes = await app.inject({
      method: 'PUT',
      url: `/api/v1/enrollments/${publicId}/full-name`,
      payload: { firstName: 'سارا', lastName: 'احمدی' },
    });

    // Assert
    assert.equal(skipAheadRes.statusCode, 409);
    const skipBody = skipAheadRes.json<ApiErrorResponse>();
    assert.equal(skipBody.error.code, 'ENROLLMENT_STEP_NOT_ALLOWED');
    assert.deepEqual(skipBody.error.details, { currentStep: EnrollmentStep.NATIONAL_CODE });

    assert.equal(editEarlierNameRes.statusCode, 200);
    const editBody = editEarlierNameRes.json<ApiSuccessResponse<EnrollmentStateResponseDto>>();
    assert.equal(editBody.data.currentStep, EnrollmentStep.USERNAME);

    const saved = await orm.em.fork().findOneOrFail(Enrollment, { publicId });
    assert.equal(saved.firstName, 'سارا');
    assert.equal(saved.lastName, 'احمدی');
    assert.equal(saved.referralCode, 'BLUE2026');
    assert.equal(saved.currentStep, EnrollmentStep.USERNAME);
  });

  it('enforces active uniqueness on nationalCode and username (409) and allows reuse once conflicting enrollment is EXPIRED', async () => {
    // Arrange
    const { app, store } = await createEnrollmentsE2eApp();
    apps.push(app);
    const orm = app.get(MikroORM);

    const createVerifiedEnrollment = async (phoneNumber: string, otp: string): Promise<string> => {
      const key = buildEnrollmentChallengeKey(phoneNumber, TEST_CHALLENGE_SECRET);
      store.set(key, {
        value: await hashEnrollmentOtp(otp, key, TEST_CHALLENGE_SECRET),
        ttlSeconds: 120,
      });
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/enrollments/verify',
        payload: { phoneNumber, otp },
      });
      return res.json<ApiSuccessResponse<EnrollmentStateResponseDto>>().data.publicId;
    };

    const idA = await createVerifiedEnrollment('09122221100', '111111');
    const idB = await createVerifiedEnrollment('09121110099', '222222');
    const idC = await createVerifiedEnrollment('09129998877', '333333');
    const idD = await createVerifiedEnrollment('09128880011', '444444');

    // Enrollment A claims nationalCode 0499370899 and username sara_test1
    await app.inject({
      method: 'PUT',
      url: `/api/v1/enrollments/${idA}/national-code`,
      payload: { nationalCode: '0499370899' },
    });
    await app.inject({
      method: 'PUT',
      url: `/api/v1/enrollments/${idA}/full-name`,
      payload: { firstName: 'سارا', lastName: 'محمدی' },
    });
    await app.inject({
      method: 'PUT',
      url: `/api/v1/enrollments/${idA}/birth-date`,
      payload: { birthDate: '1995-02-10' },
    });
    await app.inject({
      method: 'PUT',
      url: `/api/v1/enrollments/${idA}/referral-code`,
      payload: { referralCode: null },
    });
    await app.inject({
      method: 'PUT',
      url: `/api/v1/enrollments/${idA}/username`,
      payload: { username: 'sara_test1' },
    });

    // Act
    const dupNationalCodeRes = await app.inject({
      method: 'PUT',
      url: `/api/v1/enrollments/${idB}/national-code`,
      payload: { nationalCode: '0499370899' },
    });

    // Advance B with a distinct nationalCode to USERNAME, then test duplicate username
    await app.inject({
      method: 'PUT',
      url: `/api/v1/enrollments/${idB}/national-code`,
      payload: { nationalCode: '0020000030' },
    });
    await app.inject({
      method: 'PUT',
      url: `/api/v1/enrollments/${idB}/full-name`,
      payload: { firstName: 'نگار', lastName: 'کریمی' },
    });
    await app.inject({
      method: 'PUT',
      url: `/api/v1/enrollments/${idB}/birth-date`,
      payload: { birthDate: '1996-04-12' },
    });
    await app.inject({
      method: 'PUT',
      url: `/api/v1/enrollments/${idB}/referral-code`,
      payload: { referralCode: null },
    });
    const dupUsernameRes = await app.inject({
      method: 'PUT',
      url: `/api/v1/enrollments/${idB}/username`,
      payload: { username: 'SARA_TEST1' },
    });

    // Concurrent race between C and D for the same nationalCode (hits partial unique index on race)
    const [raceC, raceD] = await Promise.all([
      app.inject({
        method: 'PUT',
        url: `/api/v1/enrollments/${idC}/national-code`,
        payload: { nationalCode: '0030000051' },
      }),
      app.inject({
        method: 'PUT',
        url: `/api/v1/enrollments/${idD}/national-code`,
        payload: { nationalCode: '0030000051' },
      }),
    ]);

    // Expire Enrollment A in PostgreSQL -> B should now be able to reuse A's nationalCode and username
    const expireEm = orm.em.fork();
    const rowA = await expireEm.findOneOrFail(Enrollment, { publicId: idA });
    rowA.status = EnrollmentStatus.EXPIRED;
    await expireEm.flush();

    const reuseNationalCodeRes = await app.inject({
      method: 'PUT',
      url: `/api/v1/enrollments/${idB}/national-code`,
      payload: { nationalCode: '0499370899' },
    });
    const reuseUsernameRes = await app.inject({
      method: 'PUT',
      url: `/api/v1/enrollments/${idB}/username`,
      payload: { username: 'sara_test1' },
    });

    // Assert
    assert.equal(dupNationalCodeRes.statusCode, 409);
    assert.equal(dupNationalCodeRes.json<ApiErrorResponse>().error.code, 'NATIONAL_CODE_TAKEN');

    assert.equal(dupUsernameRes.statusCode, 409);
    assert.equal(dupUsernameRes.json<ApiErrorResponse>().error.code, 'USERNAME_TAKEN');

    const raceStatuses = [raceC.statusCode, raceD.statusCode].sort((left, right) => left - right);
    assert.deepEqual(raceStatuses, [200, 409]);
    const raceRejected = raceC.statusCode === 409 ? raceC : raceD;
    assert.equal(raceRejected.json<ApiErrorResponse>().error.code, 'NATIONAL_CODE_TAKEN');

    assert.equal(reuseNationalCodeRes.statusCode, 200);
    assert.equal(reuseUsernameRes.statusCode, 200);
    const savedB = await orm.em.fork().findOneOrFail(Enrollment, { publicId: idB });
    assert.equal(savedB.nationalCode, '0499370899');
    assert.equal(savedB.username, 'sara_test1');
  });

  it('returns 410 ENROLLMENT_EXPIRED past expiresAt, 404 ENROLLMENT_NOT_FOUND for unknown UUID, and 400 VALIDATION_FAILED for malformed :publicId or body', async () => {
    // Arrange
    const { app, store } = await createEnrollmentsE2eApp();
    apps.push(app);
    const orm = app.get(MikroORM);
    const phoneNumber = '09127770011';
    const challengeKey = buildEnrollmentChallengeKey(phoneNumber, TEST_CHALLENGE_SECRET);
    store.set(challengeKey, {
      value: await hashEnrollmentOtp('556677', challengeKey, TEST_CHALLENGE_SECRET),
      ttlSeconds: 120,
    });
    const verifyRes = await app.inject({
      method: 'POST',
      url: '/api/v1/enrollments/verify',
      payload: { phoneNumber, otp: '556677' },
    });
    const { publicId } = verifyRes.json<ApiSuccessResponse<EnrollmentStateResponseDto>>().data;

    // Act
    const badParamPutRes = await app.inject({
      method: 'PUT',
      url: '/api/v1/enrollments/not-a-uuid/national-code',
      payload: { nationalCode: '0013520849' },
    });
    const badParamGetRes = await app.inject({
      method: 'GET',
      url: '/api/v1/enrollments/not-a-uuid',
    });
    const unknownUuidPutRes = await app.inject({
      method: 'PUT',
      url: '/api/v1/enrollments/0195a3d4-7c1b-7000-8000-999999999999/national-code',
      payload: { nationalCode: '0013520849' },
    });
    const unknownUuidGetRes = await app.inject({
      method: 'GET',
      url: '/api/v1/enrollments/0195a3d4-7c1b-7000-8000-999999999999',
    });
    const invalidChecksumRes = await app.inject({
      method: 'PUT',
      url: `/api/v1/enrollments/${publicId}/national-code`,
      payload: { nationalCode: '1111111111' },
    });

    // Force enrollment past expiresAt
    const expireEm = orm.em.fork();
    const enrollment = await expireEm.findOneOrFail(Enrollment, { publicId });
    enrollment.expiresAt = new Date(Date.now() - 60_000);
    await expireEm.flush();

    const expiredPutRes = await app.inject({
      method: 'PUT',
      url: `/api/v1/enrollments/${publicId}/national-code`,
      payload: { nationalCode: '0013520849' },
    });
    const expiredGetRes = await app.inject({
      method: 'GET',
      url: `/api/v1/enrollments/${publicId}`,
    });

    // Assert
    assert.equal(badParamPutRes.statusCode, 400);
    assert.equal(badParamPutRes.json<ApiErrorResponse>().error.code, 'VALIDATION_FAILED');
    assert.equal(
      (badParamPutRes.json<ApiErrorResponse>().error.details as Array<{ path: string }>)[0].path,
      'publicId',
    );
    assert.equal(badParamGetRes.statusCode, 400);
    assert.equal(badParamGetRes.json<ApiErrorResponse>().error.code, 'VALIDATION_FAILED');

    assert.equal(unknownUuidPutRes.statusCode, 404);
    assert.equal(unknownUuidPutRes.json<ApiErrorResponse>().error.code, 'ENROLLMENT_NOT_FOUND');
    assert.equal(unknownUuidGetRes.statusCode, 404);
    assert.equal(unknownUuidGetRes.json<ApiErrorResponse>().error.code, 'ENROLLMENT_NOT_FOUND');

    assert.equal(invalidChecksumRes.statusCode, 400);
    assert.equal(invalidChecksumRes.json<ApiErrorResponse>().error.code, 'VALIDATION_FAILED');

    assert.equal(expiredPutRes.statusCode, 410);
    assert.equal(expiredPutRes.json<ApiErrorResponse>().error.code, 'ENROLLMENT_EXPIRED');

    assert.equal(expiredGetRes.statusCode, 200);
    assert.equal(
      expiredGetRes.json<ApiSuccessResponse<EnrollmentStateResponseDto>>().data.status,
      EnrollmentStatus.EXPIRED,
    );
  });

  it('lists all 22 seeded occupations at GET /api/v1/enrollments/occupations and rejects custom or unknown occupations', async () => {
    // Arrange
    const { app, store } = await createEnrollmentsE2eApp();
    apps.push(app);
    const orm = app.get(MikroORM);
    const phoneNumber = '09127770011';
    const challengeKey = buildEnrollmentChallengeKey(phoneNumber, TEST_CHALLENGE_SECRET);
    store.set(challengeKey, {
      value: await hashEnrollmentOtp('998877', challengeKey, TEST_CHALLENGE_SECRET),
      ttlSeconds: 120,
    });
    const verifyRes = await app.inject({
      method: 'POST',
      url: '/api/v1/enrollments/verify',
      payload: { phoneNumber, otp: '998877' },
    });
    const { publicId } = verifyRes.json<ApiSuccessResponse<EnrollmentStateResponseDto>>().data;

    // Move enrollment to OCCUPATION step
    const stepEm = orm.em.fork();
    const enrollment = await stepEm.findOneOrFail(Enrollment, { publicId });
    enrollment.status = EnrollmentStatus.IN_PROGRESS;
    enrollment.currentStep = EnrollmentStep.OCCUPATION;
    await stepEm.flush();

    // Act
    const listRes = await app.inject({
      method: 'GET',
      url: '/api/v1/enrollments/occupations',
    });
    const customFreeTextRes = await app.inject({
      method: 'PUT',
      url: `/api/v1/enrollments/${publicId}/occupation`,
      payload: { occupationCode: 'هکر کلاه سفید' },
    });
    const legacyFreeTextFieldRes = await app.inject({
      method: 'PUT',
      url: `/api/v1/enrollments/${publicId}/occupation`,
      payload: { occupation: 'مهندس نرم‌افزار' },
    });
    const unknownCodeRes = await app.inject({
      method: 'PUT',
      url: `/api/v1/enrollments/${publicId}/occupation`,
      payload: { occupationCode: 'UNKNOWN_OCCUPATION' },
    });

    // Assert
    assert.equal(listRes.statusCode, 200);
    const listBody =
      listRes.json<ApiSuccessResponse<Array<{ code: string; title: string; category: string }>>>();
    assert.equal(listBody.data.length, 22);
    assert.deepEqual(listBody.data[0], {
      code: 'PUBLIC_SECTOR_EMPLOYEE',
      title: 'کارمند بخش دولتی',
      category: 'مشاغل کارمندی و دولتی',
    });
    assert.deepEqual(listBody.data[7], {
      code: 'SOFTWARE_IT_SPECIALIST',
      title: 'برنامه‌نویس / متخصص فناوری اطلاعات (IT)',
      category: 'مشاغل آزاد، تخصصی و فنی',
    });
    assert.deepEqual(listBody.data[21], {
      code: 'OTHER',
      title: 'سایر',
      category: 'سایر وضعیت‌ها',
    });

    assert.equal(customFreeTextRes.statusCode, 400);
    assert.equal(customFreeTextRes.json<ApiErrorResponse>().error.code, 'VALIDATION_FAILED');
    assert.equal(legacyFreeTextFieldRes.statusCode, 400);
    assert.equal(legacyFreeTextFieldRes.json<ApiErrorResponse>().error.code, 'VALIDATION_FAILED');

    assert.equal(unknownCodeRes.statusCode, 422);
    assert.equal(unknownCodeRes.json<ApiErrorResponse>().error.code, 'INVALID_OCCUPATION');

    const unchanged = await orm.em.fork().findOneOrFail(Enrollment, { publicId });
    assert.equal(unchanged.currentStep, EnrollmentStep.OCCUPATION);
    assert.equal(unchanged.occupation, null);
  });
});
