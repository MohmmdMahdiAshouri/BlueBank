import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { OptimisticLockError, UniqueConstraintViolationException } from '@mikro-orm/core';
import { EntityManager } from '@mikro-orm/postgresql';
import { HttpStatus, Logger } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { verifyPassword } from '../../common/crypto/argon2id.crypto';
import { AppException } from '../../common/exceptions/app.exception';
import { RedisService } from '../../common/redis/redis.service';
import { AppConfigService } from '../../config/app-config.service';
import type { Env } from '../../config/env.config';
import { StorageService } from '../../common/storage/services/storage.service';
import { EnrollmentStateMachineService } from './services/enrollment-state-machine.service';
import { Enrollment } from './entities/enrollment.entity';
import { EnrollmentStatus, EnrollmentStep } from './entities/enrollment.enums';
import { Occupation } from './entities/occupation.entity';
import {
  buildEnrollmentChallengeCooldownKey,
  buildEnrollmentChallengeHourlyKey,
  buildEnrollmentChallengeKey,
  buildEnrollmentVerifyHourlyKey,
  buildEnrollmentVerifyInflightKey,
  buildEnrollmentVerifyMissingKey,
  DUMMY_ENROLLMENT_OTP_HASH,
  hashEnrollmentOtp,
} from './crypto/enrollment-challenge.crypto';
import { enrollmentVerifySchema } from './schemas/enrollment-verify.schema';
import { EnrollmentsController } from './enrollments.controller';
import { enrollmentChallengeSchema } from './schemas/enrollments.schema';
import {
  ENROLLMENT_CHALLENGE_COOLDOWN_TTL_SECONDS,
  ENROLLMENT_CHALLENGE_HOURLY_LIMIT,
  ENROLLMENT_CHALLENGE_HOURLY_TTL_SECONDS,
  ENROLLMENT_CHALLENGE_TTL_SECONDS,
  ENROLLMENT_VERIFY_HOURLY_LIMIT,
  ENROLLMENT_VERIFY_HOURLY_TTL_SECONDS,
  ENROLLMENT_VERIFY_MISSING_LIMIT,
  ENROLLMENT_VERIFY_MISSING_TTL_SECONDS,
  EnrollmentsService,
} from './services/enrollments.service';

const TEST_SECRET = 'bluebank-test-enrollment-challenge-secret-32chars';

function createMockAppConfigService(
  nodeEnv: Env['NODE_ENV'] = 'development',
): Pick<AppConfigService, 'get'> {
  return {
    get: (<K extends keyof Env>(key: K): Env[K] => {
      if (key === 'NODE_ENV') {
        return nodeEnv as Env[K];
      }

      return TEST_SECRET as Env[K];
    }) as AppConfigService['get'],
  };
}

interface MockEntityManagerOptions {
  existing?: Enrollment | null;
  findImpl?: (entity: unknown, where: Record<string, unknown>) => Promise<unknown[]>;
  findOneImpl?: (
    entity: unknown,
    where: Record<string, unknown>,
    callCount: number,
  ) => Promise<unknown>;
  flushImpl?: (callCount: number) => Promise<void>;
}

function createMockEntityManager(options: MockEntityManagerOptions | (() => Promise<void>) = {}) {
  const resolved: MockEntityManagerOptions =
    typeof options === 'function' ? { flushImpl: options } : options;
  let flushCount = 0;
  let findOneCount = 0;

  const findMock = mock.fn(async (entity: unknown, where: Record<string, unknown>) => {
    if (resolved.findImpl) {
      return resolved.findImpl(entity, where);
    }
    return [];
  });
  const findOneMock = mock.fn(async (entity: unknown, where: Record<string, unknown>) => {
    findOneCount += 1;
    if (resolved.findOneImpl) {
      return resolved.findOneImpl(entity, where, findOneCount);
    }
    return resolved.existing ?? null;
  });
  const createMock = mock.fn((_entity: unknown, data: { phoneNumber: string }) => {
    const enrollment = new Enrollment();
    enrollment.id = '101';
    enrollment.publicId = '0195a3d4-7c1b-7000-8000-000000000101';
    enrollment.phoneNumber = data.phoneNumber;
    enrollment.expiresAt = new Date('2026-12-11T12:00:00.000Z');
    enrollment.status = EnrollmentStatus.INITIAL;
    enrollment.currentStep = EnrollmentStep.NATIONAL_CODE;
    enrollment.version = 1;
    return enrollment;
  });
  const flushMock = mock.fn(async () => {
    flushCount += 1;
    if (resolved.flushImpl) {
      await resolved.flushImpl(flushCount);
    }
  });

  return {
    em: {
      find: findMock,
      findOne: findOneMock,
      create: createMock,
      flush: flushMock,
    } as unknown as EntityManager,
    findMock,
    findOneMock,
    createMock,
    flushMock,
  };
}

describe('EnrollmentsModule unit tests', () => {
  describe('enrollmentChallengeSchema', () => {
    it('accepts and normalizes valid Iranian mobile numbers across local, +98, 0098, 98, and Persian digit formats', () => {
      // Arrange
      const inputs = [
        '09123456789',
        '+989123456789',
        '00989123456789',
        '989123456789',
        '۰۹۱۲۳۴۵۶۷۸۹',
        '  +98 912-345-6789  ',
        '٠٩٣٥١٢٣٤٥٦٧',
      ];

      // Act
      const results = inputs.map((phoneNumber) =>
        enrollmentChallengeSchema.safeParse({ phoneNumber }),
      );

      // Assert
      assert.equal(results[0].success, true);
      if (results[0].success) assert.equal(results[0].data.phoneNumber, '09123456789');
      assert.equal(results[1].success, true);
      if (results[1].success) assert.equal(results[1].data.phoneNumber, '09123456789');
      assert.equal(results[2].success, true);
      if (results[2].success) assert.equal(results[2].data.phoneNumber, '09123456789');
      assert.equal(results[3].success, true);
      if (results[3].success) assert.equal(results[3].data.phoneNumber, '09123456789');
      assert.equal(results[4].success, true);
      if (results[4].success) assert.equal(results[4].data.phoneNumber, '09123456789');
      assert.equal(results[5].success, true);
      if (results[5].success) assert.equal(results[5].data.phoneNumber, '09123456789');
      assert.equal(results[6].success, true);
      if (results[6].success) assert.equal(results[6].data.phoneNumber, '09351234567');
    });

    it('rejects non-Iranian, landline, malformed, or missing mobile numbers', () => {
      // Arrange
      const invalidPayloads: unknown[] = [
        {},
        { phoneNumber: '' },
        { phoneNumber: '02112345678' },
        { phoneNumber: '+982112345678' },
        { phoneNumber: '0912345678' },
        { phoneNumber: '091234567890' },
        { phoneNumber: '+14155552671' },
        { phoneNumber: '08123456789' },
        { phoneNumber: '0912abc6789' },
        { phoneNumber: 9123456789 },
      ];

      // Act
      const results = invalidPayloads.map((payload) =>
        enrollmentChallengeSchema.safeParse(payload),
      );

      // Assert
      for (const result of results) {
        assert.equal(result.success, false);
      }
    });
  });

  describe('enrollmentVerifySchema', () => {
    it('accepts and normalizes valid Iranian mobile numbers and 6-digit ASCII, Persian, and Arabic OTPs', () => {
      // Arrange
      const inputs = [
        { phoneNumber: '09123456789', otp: '482910' },
        { phoneNumber: '+98 912-345-6789', otp: '  004219  ' },
        { phoneNumber: '۰۹۱۲۳۴۵۶۷۸۹', otp: '۴۸۲۹۱۰' },
        { phoneNumber: '٠٩٣٥١٢٣٤٥٦٧', otp: '١٢٣٤٥٦' },
      ];

      // Act
      const results = inputs.map((payload) => enrollmentVerifySchema.safeParse(payload));

      // Assert
      assert.equal(results[0].success, true);
      if (results[0].success) {
        assert.deepEqual(results[0].data, { phoneNumber: '09123456789', otp: '482910' });
      }
      assert.equal(results[1].success, true);
      if (results[1].success) {
        assert.deepEqual(results[1].data, { phoneNumber: '09123456789', otp: '004219' });
      }
      assert.equal(results[2].success, true);
      if (results[2].success) {
        assert.deepEqual(results[2].data, { phoneNumber: '09123456789', otp: '482910' });
      }
      assert.equal(results[3].success, true);
      if (results[3].success) {
        assert.deepEqual(results[3].data, { phoneNumber: '09351234567', otp: '123456' });
      }
    });

    it('rejects missing, non-string, wrong-length, or non-numeric OTPs and invalid mobile numbers', () => {
      // Arrange
      const invalidPayloads: unknown[] = [
        {},
        { phoneNumber: '09123456789' },
        { otp: '482910' },
        { phoneNumber: '09123456789', otp: '' },
        { phoneNumber: '09123456789', otp: '12345' },
        { phoneNumber: '09123456789', otp: '1234567' },
        { phoneNumber: '09123456789', otp: '12ab56' },
        { phoneNumber: '09123456789', otp: '123 456' },
        { phoneNumber: '09123456789', otp: 482910 },
        { phoneNumber: '02112345678', otp: '482910' },
      ];

      // Act
      const results = invalidPayloads.map((payload) => enrollmentVerifySchema.safeParse(payload));

      // Assert
      for (const result of results) {
        assert.equal(result.success, false);
      }
    });
  });

  describe('EnrollmentsService', () => {
    it('atomically reserves cooldown and hourly quota via Lua before hashing OTP with Argon2id and storing challenge for 2 minutes', async (t) => {
      // Arrange
      const debugLogMock = mock.method(Logger.prototype, 'debug', () => undefined);
      t.after(() => debugLogMock.mock.restore());
      const callOrder: string[] = [];
      const evalMock = mock.fn(async () => {
        callOrder.push('eval');
        return 'OK' as const;
      });
      const setStringMock = mock.fn(async () => {
        callOrder.push('setString');
      });
      const mockRedisService = {
        eval: evalMock,
        setString: setStringMock,
      } as unknown as RedisService;
      const devService = new EnrollmentsService(
        mockRedisService,
        createMockAppConfigService('development') as AppConfigService,
        createMockEntityManager().em,
        new EnrollmentStateMachineService(),
        {} as StorageService,
      );
      const prodService = new EnrollmentsService(
        mockRedisService,
        createMockAppConfigService('production') as AppConfigService,
        createMockEntityManager().em,
        new EnrollmentStateMachineService(),
        {} as StorageService,
      );
      const phoneNumber = '09123456789';

      // Act
      await devService.createChallenge(phoneNumber);
      await prodService.createChallenge(phoneNumber);

      // Assert
      assert.equal(ENROLLMENT_CHALLENGE_COOLDOWN_TTL_SECONDS, 60);
      assert.equal(ENROLLMENT_CHALLENGE_HOURLY_LIMIT, 5);
      assert.equal(ENROLLMENT_CHALLENGE_HOURLY_TTL_SECONDS, 3600);
      assert.equal(ENROLLMENT_CHALLENGE_TTL_SECONDS, 120);
      assert.equal(ENROLLMENT_VERIFY_HOURLY_LIMIT, 5);
      assert.equal(ENROLLMENT_VERIFY_HOURLY_TTL_SECONDS, 3600);
      assert.equal(ENROLLMENT_VERIFY_MISSING_LIMIT, 5);
      assert.equal(ENROLLMENT_VERIFY_MISSING_TTL_SECONDS, 300);
      assert.deepEqual(callOrder, ['eval', 'setString', 'eval', 'setString']);
      assert.equal(evalMock.mock.callCount(), 2);
      assert.equal(setStringMock.mock.callCount(), 2);

      const [luaScript, keys, args] = evalMock.mock.calls[0].arguments as unknown as [
        string,
        string[],
        Array<string | number>,
      ];
      assert.match(luaScript, /ZREMRANGEBYSCORE/);
      assert.match(luaScript, /EXPIRE/);
      assert.equal(keys[0], buildEnrollmentChallengeCooldownKey(phoneNumber, TEST_SECRET));
      assert.equal(keys[0].includes(phoneNumber), false);
      assert.match(keys[0], /^enrollments:challenge:cooldown:[0-9a-f]{64}$/);
      assert.equal(keys[1], buildEnrollmentChallengeHourlyKey(phoneNumber, TEST_SECRET));
      assert.equal(keys[1].includes(phoneNumber), false);
      assert.match(keys[1], /^enrollments:challenge:hourly:[0-9a-f]{64}$/);
      assert.equal(keys[2], buildEnrollmentVerifyHourlyKey(phoneNumber, TEST_SECRET));
      assert.equal(keys[3], buildEnrollmentVerifyMissingKey(phoneNumber, TEST_SECRET));
      assert.equal(args[0], 60);
      assert.equal(args[1], 5);
      assert.equal(args[2], 3600);
      assert.equal(args[3], 5);
      assert.equal(args[4], 3600);
      assert.match(String(args[5]), /^[0-9a-f-]{36}$/);

      const [key, otpHash, ttlSeconds] = setStringMock.mock.calls[0].arguments as unknown as [
        string,
        string,
        number,
      ];
      assert.equal(key, buildEnrollmentChallengeKey(phoneNumber, TEST_SECRET));
      assert.equal(key.includes(phoneNumber), false);
      assert.match(key, /^enrollments:challenge:[0-9a-f]{64}$/);
      assert.match(otpHash, /^\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+/]+\$[A-Za-z0-9+/]+$/);
      assert.equal(ttlSeconds, 120);
      assert.equal(debugLogMock.mock.callCount(), 1);
      assert.match(String(debugLogMock.mock.calls[0].arguments[0]), /09123456789: \d{6}$/);
    });

    it('throws 429 CHALLENGE_COOLDOWN_ACTIVE without hashing OTP or writing challenge when Lua returns COOLDOWN', async (t) => {
      // Arrange
      const debugLogMock = mock.method(Logger.prototype, 'debug', () => undefined);
      t.after(() => debugLogMock.mock.restore());
      const evalMock = mock.fn(async () => 'COOLDOWN' as const);
      const setStringMock = mock.fn(async () => undefined);
      const delMock = mock.fn(async () => 0);
      const zremMock = mock.fn(async () => 0);
      const service = new EnrollmentsService(
        {
          eval: evalMock,
          setString: setStringMock,
          del: delMock,
          zrem: zremMock,
        } as unknown as RedisService,
        createMockAppConfigService('development') as AppConfigService,
        createMockEntityManager().em,
        new EnrollmentStateMachineService(),
        {} as StorageService,
      );
      let caughtError: unknown;

      // Act
      try {
        await service.createChallenge('09123456789');
        assert.fail('Expected createChallenge to throw AppException');
      } catch (error) {
        caughtError = error;
      }

      // Assert
      assert.equal(evalMock.mock.callCount(), 1);
      assert.equal(setStringMock.mock.callCount(), 0);
      assert.equal(delMock.mock.callCount(), 0);
      assert.equal(zremMock.mock.callCount(), 0);
      assert.equal(debugLogMock.mock.callCount(), 0);
      assert.ok(caughtError instanceof AppException);
      assert.equal(caughtError.code, 'CHALLENGE_COOLDOWN_ACTIVE');
      assert.equal(caughtError.getStatus(), HttpStatus.TOO_MANY_REQUESTS);
      assert.equal(
        caughtError.message,
        'کد تایید اخیراً برای این شماره ارسال شده است؛ لطفاً کمی بعد دوباره تلاش کنید',
      );
      assert.equal(caughtError.details, undefined);
    });

    it('throws 429 CHALLENGE_HOURLY_LIMIT_EXCEEDED without deleting keys or hashing OTP when Lua returns HOURLY_LIMIT', async (t) => {
      // Arrange
      const debugLogMock = mock.method(Logger.prototype, 'debug', () => undefined);
      t.after(() => debugLogMock.mock.restore());
      const evalMock = mock.fn(async () => 'HOURLY_LIMIT' as const);
      const setStringMock = mock.fn(async () => undefined);
      const delMock = mock.fn(async () => 0);
      const zremMock = mock.fn(async () => 0);
      const service = new EnrollmentsService(
        {
          eval: evalMock,
          setString: setStringMock,
          del: delMock,
          zrem: zremMock,
        } as unknown as RedisService,
        createMockAppConfigService('development') as AppConfigService,
        createMockEntityManager().em,
        new EnrollmentStateMachineService(),
        {} as StorageService,
      );
      let caughtError: unknown;

      // Act
      try {
        await service.createChallenge('09123456789');
        assert.fail('Expected createChallenge to throw AppException');
      } catch (error) {
        caughtError = error;
      }

      // Assert
      assert.equal(evalMock.mock.callCount(), 1);
      assert.equal(setStringMock.mock.callCount(), 0);
      assert.equal(delMock.mock.callCount(), 0);
      assert.equal(zremMock.mock.callCount(), 0);
      assert.equal(debugLogMock.mock.callCount(), 0);
      assert.ok(caughtError instanceof AppException);
      assert.equal(caughtError.code, 'CHALLENGE_HOURLY_LIMIT_EXCEEDED');
      assert.equal(caughtError.getStatus(), HttpStatus.TOO_MANY_REQUESTS);
      assert.equal(
        caughtError.message,
        'تعداد درخواست‌های کد تایید برای این شماره به سقف مجاز ساعتی رسیده است؛ لطفاً یک ساعت دیگر تلاش کنید',
      );
      assert.equal(caughtError.details, undefined);
    });

    it('throws 429 OTP_VERIFY_ATTEMPTS_EXCEEDED when phone verify failure lockout is active during createChallenge', async (t) => {
      // Arrange
      const debugLogMock = mock.method(Logger.prototype, 'debug', () => undefined);
      t.after(() => debugLogMock.mock.restore());
      const evalMock = mock.fn(async () => 'VERIFY_LOCKED' as const);
      const setStringMock = mock.fn(async () => undefined);
      const service = new EnrollmentsService(
        {
          eval: evalMock,
          setString: setStringMock,
        } as unknown as RedisService,
        createMockAppConfigService('development') as AppConfigService,
        createMockEntityManager().em,
        new EnrollmentStateMachineService(),
        {} as StorageService,
      );
      let caughtError: unknown;

      // Act
      try {
        await service.createChallenge('09123456789');
        assert.fail('Expected createChallenge to throw AppException');
      } catch (error) {
        caughtError = error;
      }

      // Assert
      assert.equal(evalMock.mock.callCount(), 1);
      assert.equal(setStringMock.mock.callCount(), 0);
      assert.equal(debugLogMock.mock.callCount(), 0);
      assert.ok(caughtError instanceof AppException);
      assert.equal(caughtError.code, 'OTP_VERIFY_ATTEMPTS_EXCEEDED');
      assert.equal(caughtError.getStatus(), HttpStatus.TOO_MANY_REQUESTS);
      assert.equal(
        caughtError.message,
        'به دلیل تعداد بالای تلاش‌های ناموفق تایید کد، امکان ارسال مجدد کد تا یک ساعت وجود ندارد',
      );
      assert.equal(caughtError.details, undefined);
    });

    it('rolls back cooldown lock via del and only the failed attempt member via zrem on challenge persistence failure', async (t) => {
      // Arrange
      const debugLogMock = mock.method(Logger.prototype, 'debug', () => undefined);
      const warnLogMock = mock.method(Logger.prototype, 'warn', () => undefined);
      t.after(() => {
        debugLogMock.mock.restore();
        warnLogMock.mock.restore();
      });
      const phoneNumber = '09123456789';
      const expectedCooldownKey = buildEnrollmentChallengeCooldownKey(phoneNumber, TEST_SECRET);
      const expectedHourlyKey = buildEnrollmentChallengeHourlyKey(phoneNumber, TEST_SECRET);
      const writeError = new Error('REDIS_WRITE_FAILED');
      const cleanupError = new Error('REDIS_DEL_FAILED');

      let recordedMember = '';
      const rollbackSuccessDelMock = mock.fn(async () => 1);
      const rollbackSuccessZremMock = mock.fn(async () => 1);
      const rollbackSuccessService = new EnrollmentsService(
        {
          eval: mock.fn(async (_script: string, _keys: string[], args: Array<string | number>) => {
            recordedMember = String(args[5]);
            return 'OK' as const;
          }),
          setString: mock.fn(async () => {
            throw writeError;
          }),
          del: rollbackSuccessDelMock,
          zrem: rollbackSuccessZremMock,
        } as unknown as RedisService,
        createMockAppConfigService('development') as AppConfigService,
        createMockEntityManager().em,
        new EnrollmentStateMachineService(),
        {} as StorageService,
      );

      const rollbackFailDelMock = mock.fn(async () => {
        throw cleanupError;
      });
      const rollbackFailZremMock = mock.fn(async () => 1);
      const rollbackFailService = new EnrollmentsService(
        {
          eval: mock.fn(async () => 'OK' as const),
          setString: mock.fn(async () => {
            throw writeError;
          }),
          del: rollbackFailDelMock,
          zrem: rollbackFailZremMock,
        } as unknown as RedisService,
        createMockAppConfigService('development') as AppConfigService,
        createMockEntityManager().em,
        new EnrollmentStateMachineService(),
        {} as StorageService,
      );

      let firstCaught: unknown;
      let secondCaught: unknown;

      // Act
      try {
        await rollbackSuccessService.createChallenge(phoneNumber);
        assert.fail('Expected rollbackSuccessService.createChallenge to throw');
      } catch (error) {
        firstCaught = error;
      }

      try {
        await rollbackFailService.createChallenge(phoneNumber);
        assert.fail('Expected rollbackFailService.createChallenge to throw');
      } catch (error) {
        secondCaught = error;
      }

      // Assert
      assert.equal(firstCaught, writeError);
      assert.equal(rollbackSuccessDelMock.mock.callCount(), 1);
      assert.deepEqual(rollbackSuccessDelMock.mock.calls[0].arguments, [expectedCooldownKey]);
      assert.equal(rollbackSuccessZremMock.mock.callCount(), 1);
      assert.deepEqual(rollbackSuccessZremMock.mock.calls[0].arguments, [
        expectedHourlyKey,
        recordedMember,
      ]);
      assert.equal(secondCaught, writeError);
      assert.equal(rollbackFailDelMock.mock.callCount(), 1);
      assert.equal(rollbackFailZremMock.mock.callCount(), 1);
      assert.equal(warnLogMock.mock.callCount(), 1);
      assert.equal(debugLogMock.mock.callCount(), 0);
    });

    it('verifies a matching OTP via atomic Lua prepare + consume scripts, releases only the valid attempt slot, and persists Enrollment', async () => {
      // Arrange
      const phoneNumber = '09123456789';
      const otp = '482910';
      const key = buildEnrollmentChallengeKey(phoneNumber, TEST_SECRET);
      const verifyHourlyKey = buildEnrollmentVerifyHourlyKey(phoneNumber, TEST_SECRET);
      const verifyInflightKey = buildEnrollmentVerifyInflightKey(phoneNumber, TEST_SECRET);
      const verifyMissingKey = buildEnrollmentVerifyMissingKey(phoneNumber, TEST_SECRET);
      const otpHash = await hashEnrollmentOtp(otp, key, TEST_SECRET);
      let recordedMember = '';
      const callOrder: string[] = [];
      const evalMock = mock.fn<
        (script: string, keys: string[], args: Array<string | number>) => Promise<unknown>
      >(async (...callArgs) => {
        const [script, , args] = callArgs;
        if (script.includes("redis.call('GET', challengeKey) == expectedValue")) {
          callOrder.push('consume');
          return 120_000;
        }
        callOrder.push('prepare');
        recordedMember = String(args[5]);
        return ['OK', otpHash] as const;
      });
      const { em, createMock, flushMock } = createMockEntityManager(async () => {
        callOrder.push('flush');
      });
      const service = new EnrollmentsService(
        { eval: evalMock } as unknown as RedisService,
        createMockAppConfigService() as AppConfigService,
        em,
        new EnrollmentStateMachineService(),
        {} as StorageService,
      );

      // Act
      const result = await service.verifyChallenge(phoneNumber, otp);

      // Assert
      assert.deepEqual(result, {
        publicId: '0195a3d4-7c1b-7000-8000-000000000101',
        status: EnrollmentStatus.INITIAL,
        currentStep: EnrollmentStep.NATIONAL_CODE,
        expiresAt: '2026-12-11T12:00:00.000Z',
      });
      assert.deepEqual(callOrder, ['prepare', 'consume', 'flush']);
      assert.equal(evalMock.mock.callCount(), 2);
      const [, prepareKeys, prepareArgs] = evalMock.mock.calls[0].arguments as unknown as [
        string,
        string[],
        Array<string | number>,
      ];
      assert.deepEqual(prepareKeys, [key, verifyHourlyKey, verifyMissingKey, verifyInflightKey]);
      assert.equal(prepareArgs[0], 5);
      assert.equal(prepareArgs[1], 3600);
      assert.equal(prepareArgs[2], 5);
      assert.equal(prepareArgs[3], 300);
      assert.equal(prepareArgs[4], 30);
      assert.match(String(prepareArgs[5]), /^[0-9a-f-]{36}$/);

      const [consumeScript, consumeKeys, consumeArgs] = evalMock.mock.calls[1]
        .arguments as unknown as [string, string[], Array<string | number>];
      assert.match(consumeScript, /ZREM/);
      assert.match(consumeScript, /UNLINK/);
      assert.deepEqual(consumeKeys, [key, verifyHourlyKey, verifyMissingKey, verifyInflightKey]);
      assert.deepEqual(consumeArgs, [otpHash, recordedMember]);

      assert.equal(createMock.mock.callCount(), 1);
      assert.deepEqual(createMock.mock.calls[0].arguments, [Enrollment, { phoneNumber }]);
      assert.equal(flushMock.mock.callCount(), 1);
    });

    it('throws uniform 422 INVALID_OR_EXPIRED_OTP and runs failure finalization Lua for wrong or corrupted active OTPs', async () => {
      // Arrange
      const phoneNumber = '09123456789';
      const key = buildEnrollmentChallengeKey(phoneNumber, TEST_SECRET);
      const verifyHourlyKey = buildEnrollmentVerifyHourlyKey(phoneNumber, TEST_SECRET);
      const validHash = await hashEnrollmentOtp('482910', key, TEST_SECRET);
      const scenarios: Array<{
        prepareResult: ['MISSING', ''] | ['OK', string];
        submittedOtp: string;
        consumeReturn: number;
        expectedSecondLua: 'NONE' | 'FAILURE' | 'CONSUME';
      }> = [
        {
          prepareResult: ['MISSING', ''],
          submittedOtp: '482910',
          consumeReturn: 0,
          expectedSecondLua: 'NONE',
        },
        {
          prepareResult: ['OK', validHash],
          submittedOtp: '999999',
          consumeReturn: 0,
          expectedSecondLua: 'FAILURE',
        },
        {
          prepareResult: ['OK', 'corrupted-hash'],
          submittedOtp: '482910',
          consumeReturn: 0,
          expectedSecondLua: 'FAILURE',
        },
        {
          prepareResult: ['OK', validHash],
          submittedOtp: '482910',
          consumeReturn: 0,
          expectedSecondLua: 'CONSUME',
        },
      ];
      const capturedErrors: unknown[] = [];
      const evalCallsByScenario: Array<{
        count: number;
        secondScript: string;
        createCount: number;
        flushCount: number;
      }> = [];

      // Act
      for (const scenario of scenarios) {
        let callIndex = 0;
        const evalMock = mock.fn<
          (script: string, keys: string[], args: Array<string | number>) => Promise<unknown>
        >(async () => {
          callIndex += 1;
          if (callIndex === 1) {
            return scenario.prepareResult;
          }
          return scenario.consumeReturn;
        });
        const { em, createMock, flushMock } = createMockEntityManager();
        const service = new EnrollmentsService(
          { eval: evalMock } as unknown as RedisService,
          createMockAppConfigService() as AppConfigService,
          em,
          new EnrollmentStateMachineService(),
          {} as StorageService,
        );

        try {
          await service.verifyChallenge(phoneNumber, scenario.submittedOtp);
          assert.fail('Expected verifyChallenge to throw AppException');
        } catch (error) {
          capturedErrors.push(error);
          evalCallsByScenario.push({
            count: evalMock.mock.callCount(),
            secondScript: String(evalMock.mock.calls[1]?.arguments[0] ?? ''),
            createCount: createMock.mock.callCount(),
            flushCount: flushMock.mock.callCount(),
          });
        }
      }

      // Assert
      for (let i = 0; i < scenarios.length; i += 1) {
        const error = capturedErrors[i];
        assert.ok(error instanceof AppException);
        assert.equal(error.code, 'INVALID_OR_EXPIRED_OTP');
        assert.equal(error.getStatus(), HttpStatus.UNPROCESSABLE_ENTITY);
        assert.equal(error.message, 'کد وارد شده صحیح نیست یا منقضی شده است');
        assert.equal(error.details, undefined);
        assert.equal(evalCallsByScenario[i].createCount, 0);
        assert.equal(evalCallsByScenario[i].flushCount, 0);

        const scenarioExpectation = scenarios[i].expectedSecondLua;
        if (scenarioExpectation === 'NONE') {
          assert.equal(evalCallsByScenario[i].count, 1);
        } else if (scenarioExpectation === 'FAILURE') {
          assert.equal(evalCallsByScenario[i].count, 2);
          assert.match(evalCallsByScenario[i].secondScript, /ZREMRANGEBYSCORE/);
          assert.match(evalCallsByScenario[i].secondScript, /ZADD/);
          assert.ok(verifyHourlyKey.length > 0);
        } else {
          assert.equal(evalCallsByScenario[i].count, 2);
          assert.match(evalCallsByScenario[i].secondScript, /ZREM/);
        }
      }
    });

    it('rolls back only the reserved attempt member via zrem if verifyEnrollmentOtp throws unexpectedly', async (t) => {
      // Arrange
      const warnLogMock = mock.method(Logger.prototype, 'warn', () => undefined);
      t.after(() => {
        warnLogMock.mock.restore();
      });

      const phoneNumber = '09123456789';
      const expectedVerifyInflightKey = buildEnrollmentVerifyInflightKey(phoneNumber, TEST_SECRET);
      let recordedMember = '';
      const evalMock = mock.fn<
        (script: string, keys: string[], args: Array<string | number>) => Promise<unknown>
      >(async (...callArgs) => {
        const [, , args] = callArgs;
        recordedMember = String(args[5]);
        return ['OK', DUMMY_ENROLLMENT_OTP_HASH] as const;
      });
      const zremMock = mock.fn(async () => 1);
      const { em, createMock, flushMock } = createMockEntityManager();
      const service = new EnrollmentsService(
        { eval: evalMock, zrem: zremMock } as unknown as RedisService,
        createMockAppConfigService() as AppConfigService,
        em,
        new EnrollmentStateMachineService(),
        {} as StorageService,
      );
      let caughtError: unknown;

      // Act
      try {
        await service.verifyChallenge(phoneNumber, null as unknown as string);
        assert.fail('Expected verifyChallenge to throw');
      } catch (error) {
        caughtError = error;
      }

      // Assert
      assert.ok(caughtError instanceof TypeError);
      assert.equal(zremMock.mock.callCount(), 1);
      assert.deepEqual(zremMock.mock.calls[0].arguments, [
        expectedVerifyInflightKey,
        recordedMember,
      ]);
      assert.equal(warnLogMock.mock.callCount(), 0);
      assert.equal(createMock.mock.callCount(), 0);
      assert.equal(flushMock.mock.callCount(), 0);
    });

    it('throws uniform 429 OTP_VERIFY_ATTEMPTS_EXCEEDED without hashing OTP or persisting Enrollment when Lua reports LOCKED or MISSING_LOCKED', async () => {
      // Arrange
      const statuses: Array<'LOCKED' | 'MISSING_LOCKED'> = ['LOCKED', 'MISSING_LOCKED'];
      const caughtErrors: unknown[] = [];

      // Act
      for (const lockStatus of statuses) {
        const evalMock = mock.fn(async () => [lockStatus, ''] as const);
        const zremMock = mock.fn(async () => 0);
        const { em, createMock, flushMock } = createMockEntityManager();
        const service = new EnrollmentsService(
          { eval: evalMock, zrem: zremMock } as unknown as RedisService,
          createMockAppConfigService() as AppConfigService,
          em,
          new EnrollmentStateMachineService(),
          {} as StorageService,
        );

        try {
          await service.verifyChallenge('09123456789', '482910');
          assert.fail('Expected verifyChallenge to throw AppException');
        } catch (error) {
          caughtErrors.push({
            error,
            evalCount: evalMock.mock.callCount(),
            zremCount: zremMock.mock.callCount(),
            createCount: createMock.mock.callCount(),
            flushCount: flushMock.mock.callCount(),
          });
        }
      }

      // Assert
      for (const item of caughtErrors as Array<{
        error: unknown;
        evalCount: number;
        zremCount: number;
        createCount: number;
        flushCount: number;
      }>) {
        assert.equal(item.evalCount, 1);
        assert.equal(item.zremCount, 0);
        assert.equal(item.createCount, 0);
        assert.equal(item.flushCount, 0);
        assert.ok(item.error instanceof AppException);
        assert.equal(item.error.code, 'OTP_VERIFY_ATTEMPTS_EXCEEDED');
        assert.equal(item.error.getStatus(), HttpStatus.TOO_MANY_REQUESTS);
        assert.equal(
          item.error.message,
          'تعداد تلاش‌های ناموفق برای تایید کد بیش از حد مجاز بوده است؛ لطفاً کمی بعد دوباره تلاش کنید',
        );
        assert.equal(item.error.details, undefined);
      }
    });

    it('restores consumed OTP and propagates database persistence errors without swallowing them', async () => {
      // Arrange
      const phoneNumber = '09123456789';
      const otp = '482910';
      const key = buildEnrollmentChallengeKey(phoneNumber, TEST_SECRET);
      const otpHash = await hashEnrollmentOtp(otp, key, TEST_SECRET);
      const dbError = new Error('PG_INSERT_FAILED');
      const evalMock = mock.fn<
        (script: string, keys: string[], args: Array<string | number>) => Promise<unknown>
      >(async (script) => {
        if (script.includes("redis.call('GET', challengeKey) == expectedValue")) {
          return 120_000;
        }
        if (script.includes("'NX'")) {
          return 1;
        }
        return ['OK', otpHash] as const;
      });
      const { em, createMock, flushMock } = createMockEntityManager(async () => {
        throw dbError;
      });
      const service = new EnrollmentsService(
        { eval: evalMock } as unknown as RedisService,
        createMockAppConfigService() as AppConfigService,
        em,
        new EnrollmentStateMachineService(),
        {} as StorageService,
      );
      let caughtError: unknown;

      // Act
      try {
        await service.verifyChallenge(phoneNumber, otp);
        assert.fail('Expected verifyChallenge to propagate database error');
      } catch (error) {
        caughtError = error;
      }

      // Assert
      assert.equal(caughtError, dbError);
      assert.equal(evalMock.mock.callCount(), 3);
      assert.match(String(evalMock.mock.calls[2].arguments[0]), /NX/);
      assert.equal(createMock.mock.callCount(), 1);
      assert.equal(flushMock.mock.callCount(), 1);
    });

    it('returns existing active enrollment without creating a second one and flushes EXPIRED first when due', async () => {
      // Arrange
      const phoneNumber = '09123456789';
      const otp = '482910';
      const key = buildEnrollmentChallengeKey(phoneNumber, TEST_SECRET);
      const otpHash = await hashEnrollmentOtp(otp, key, TEST_SECRET);
      const makeEvalMock = () =>
        mock.fn<(script: string, keys: string[], args: Array<string | number>) => Promise<unknown>>(
          async (script) => {
            if (script.includes("redis.call('ZREM'")) {
              return 1;
            }
            return ['OK', otpHash] as const;
          },
        );

      const activeExisting = new Enrollment();
      activeExisting.id = '7';
      activeExisting.publicId = '0195a3d4-7c1b-7000-8000-000000000007';
      activeExisting.phoneNumber = phoneNumber;
      activeExisting.status = EnrollmentStatus.PENDING_REVIEW;
      activeExisting.currentStep = EnrollmentStep.COMPLETED;
      activeExisting.expiresAt = new Date('2020-01-01T00:00:00.000Z');
      const activeEm = createMockEntityManager({ existing: activeExisting });
      const activeService = new EnrollmentsService(
        { eval: makeEvalMock() } as unknown as RedisService,
        createMockAppConfigService() as AppConfigService,
        activeEm.em,
        new EnrollmentStateMachineService(),
        {} as StorageService,
      );

      const dueExisting = new Enrollment();
      dueExisting.id = '8';
      dueExisting.publicId = '0195a3d4-7c1b-7000-8000-000000000008';
      dueExisting.phoneNumber = phoneNumber;
      dueExisting.status = EnrollmentStatus.IN_PROGRESS;
      dueExisting.currentStep = EnrollmentStep.FULL_NAME;
      dueExisting.expiresAt = new Date('2020-01-01T00:00:00.000Z');
      const expiredEvents: string[] = [];
      const expiredEm = createMockEntityManager({
        existing: dueExisting,
        flushImpl: async (callCount) => {
          expiredEvents.push(`flush#${callCount}:oldStatus=${dueExisting.status}`);
        },
      });
      const expiredService = new EnrollmentsService(
        { eval: makeEvalMock() } as unknown as RedisService,
        createMockAppConfigService() as AppConfigService,
        expiredEm.em,
        new EnrollmentStateMachineService(),
        {} as StorageService,
      );

      // Act
      const activeDto = await activeService.verifyChallenge(phoneNumber, otp);
      const expiredDto = await expiredService.verifyChallenge(phoneNumber, otp);

      // Assert
      assert.equal(activeDto.publicId, '0195a3d4-7c1b-7000-8000-000000000007');
      assert.equal(activeDto.status, EnrollmentStatus.PENDING_REVIEW);
      assert.equal(activeEm.createMock.mock.callCount(), 0);
      assert.equal(activeEm.flushMock.mock.callCount(), 0);

      assert.equal(dueExisting.status, EnrollmentStatus.EXPIRED);
      assert.equal(expiredDto.publicId, '0195a3d4-7c1b-7000-8000-000000000101');
      assert.equal(expiredDto.status, EnrollmentStatus.INITIAL);
      assert.equal(expiredEm.createMock.mock.callCount(), 1);
      assert.equal(expiredEm.flushMock.mock.callCount(), 2);
      assert.deepEqual(expiredEvents, ['flush#1:oldStatus=EXPIRED', 'flush#2:oldStatus=EXPIRED']);
    });

    it('getEnrollmentState throws 404 when missing and lazily flushes EXPIRED when past expiresAt', async () => {
      // Arrange
      const missingEm = createMockEntityManager({ existing: null });
      const missingService = new EnrollmentsService(
        {} as RedisService,
        createMockAppConfigService() as AppConfigService,
        missingEm.em,
        new EnrollmentStateMachineService(),
        {} as StorageService,
      );

      const expiredDue = new Enrollment();
      expiredDue.id = '15';
      expiredDue.publicId = '0195a3d4-7c1b-7000-8000-000000000015';
      expiredDue.phoneNumber = '09123456789';
      expiredDue.status = EnrollmentStatus.IN_PROGRESS;
      expiredDue.currentStep = EnrollmentStep.BIRTH_DATE;
      expiredDue.expiresAt = new Date(Date.now() - 1_000);
      const expiredEm = createMockEntityManager({ existing: expiredDue });
      const expiredService = new EnrollmentsService(
        {} as RedisService,
        createMockAppConfigService() as AppConfigService,
        expiredEm.em,
        new EnrollmentStateMachineService(),
        {} as StorageService,
      );
      let missingError: unknown;

      // Act
      try {
        await missingService.getEnrollmentState('0195a3d4-7c1b-7000-8000-000000000999');
        assert.fail('Expected getEnrollmentState to throw 404');
      } catch (error) {
        missingError = error;
      }
      const state = await expiredService.getEnrollmentState(expiredDue.publicId);

      // Assert
      assert.ok(missingError instanceof AppException);
      assert.equal(missingError.getStatus(), HttpStatus.NOT_FOUND);
      assert.equal(missingError.code, 'ENROLLMENT_NOT_FOUND');
      assert.equal(expiredEm.flushMock.mock.callCount(), 1);
      assert.equal(state.status, EnrollmentStatus.EXPIRED);
      assert.equal(state.currentStep, EnrollmentStep.BIRTH_DATE);
    });

    it('setNationalCode & setUsername reject active conflicts in service, lazily expire stale conflicts, and map UniqueConstraintViolationException to 409', async () => {
      // Arrange
      const makeEnrollment = (
        id: string,
        step: EnrollmentStep,
        expiresOffsetMs = 60_000,
      ): Enrollment => {
        const entity = new Enrollment();
        entity.id = id;
        entity.publicId = `0195a3d4-7c1b-7000-8000-00000000000${id}`;
        entity.phoneNumber = `0912000000${id}`;
        entity.status = EnrollmentStatus.IN_PROGRESS;
        entity.currentStep = step;
        entity.expiresAt = new Date(Date.now() + expiresOffsetMs);
        return entity;
      };

      const targetForServiceCheck = makeEnrollment('1', EnrollmentStep.NATIONAL_CODE);
      const activeConflict = makeEnrollment('2', EnrollmentStep.FULL_NAME);
      const serviceConflictEm = createMockEntityManager({
        findOneImpl: async (_entity, _where, callCount) =>
          callCount === 1 ? targetForServiceCheck : activeConflict,
      });
      const serviceConflictSvc = new EnrollmentsService(
        {} as RedisService,
        createMockAppConfigService() as AppConfigService,
        serviceConflictEm.em,
        new EnrollmentStateMachineService(),
        {} as StorageService,
      );

      const targetForLazyExpire = makeEnrollment('3', EnrollmentStep.NATIONAL_CODE);
      const staleConflict = makeEnrollment('4', EnrollmentStep.FULL_NAME, -60_000);
      const lazyExpireEm = createMockEntityManager({
        findOneImpl: async (_entity, _where, callCount) =>
          callCount === 1 ? targetForLazyExpire : staleConflict,
      });
      const lazyExpireSvc = new EnrollmentsService(
        {} as RedisService,
        createMockAppConfigService() as AppConfigService,
        lazyExpireEm.em,
        new EnrollmentStateMachineService(),
        {} as StorageService,
      );

      const targetForDbRace = makeEnrollment('5', EnrollmentStep.USERNAME);
      const dbRaceEm = createMockEntityManager({
        findOneImpl: async (_entity, _where, callCount) =>
          callCount === 1 ? targetForDbRace : null,
        flushImpl: async () => {
          throw new UniqueConstraintViolationException(
            Object.assign(new Error('duplicate key'), {
              code: '23505',
              constraint: 'enrollments_username_active_unique',
            }),
          );
        },
      });
      const dbRaceSvc = new EnrollmentsService(
        {} as RedisService,
        createMockAppConfigService() as AppConfigService,
        dbRaceEm.em,
        new EnrollmentStateMachineService(),
        {} as StorageService,
      );

      let serviceConflictError: unknown;
      let dbRaceError: unknown;

      // Act
      try {
        await serviceConflictSvc.setNationalCode(targetForServiceCheck.publicId, '0013520849');
        assert.fail('Expected 409 NATIONAL_CODE_TAKEN');
      } catch (error) {
        serviceConflictError = error;
      }

      const resolvedAfterLazyExpire = await lazyExpireSvc.setNationalCode(
        targetForLazyExpire.publicId,
        '0013520849',
      );

      try {
        await dbRaceSvc.setUsername(targetForDbRace.publicId, 'ali_rezaei99');
        assert.fail('Expected 409 USERNAME_TAKEN');
      } catch (error) {
        dbRaceError = error;
      }

      // Assert
      assert.ok(serviceConflictError instanceof AppException);
      assert.equal(serviceConflictError.getStatus(), HttpStatus.CONFLICT);
      assert.equal(serviceConflictError.code, 'NATIONAL_CODE_TAKEN');
      assert.equal(serviceConflictEm.flushMock.mock.callCount(), 0);

      assert.equal(staleConflict.status, EnrollmentStatus.EXPIRED);
      assert.equal(targetForLazyExpire.nationalCode, '0013520849');
      assert.equal(resolvedAfterLazyExpire.currentStep, EnrollmentStep.FULL_NAME);
      assert.equal(lazyExpireEm.flushMock.mock.callCount(), 2);

      assert.ok(dbRaceError instanceof AppException);
      assert.equal(dbRaceError.getStatus(), HttpStatus.CONFLICT);
      assert.equal(dbRaceError.code, 'USERNAME_TAKEN');
    });

    it('setPassword verifies step guard before Argon2id hashing, stores verifiable hash with pepper, and flushes once', async () => {
      // Arrange
      const wrongStepEnrollment = new Enrollment();
      wrongStepEnrollment.id = '20';
      wrongStepEnrollment.publicId = '0195a3d4-7c1b-7000-8000-000000000020';
      wrongStepEnrollment.phoneNumber = '09123456789';
      wrongStepEnrollment.status = EnrollmentStatus.IN_PROGRESS;
      wrongStepEnrollment.currentStep = EnrollmentStep.USERNAME;
      wrongStepEnrollment.expiresAt = new Date(Date.now() + 60_000);
      const wrongStepEm = createMockEntityManager({ existing: wrongStepEnrollment });
      const wrongStepSvc = new EnrollmentsService(
        {} as RedisService,
        createMockAppConfigService() as AppConfigService,
        wrongStepEm.em,
        new EnrollmentStateMachineService(),
        {} as StorageService,
      );

      const readyEnrollment = new Enrollment();
      readyEnrollment.id = '21';
      readyEnrollment.publicId = '0195a3d4-7c1b-7000-8000-000000000021';
      readyEnrollment.phoneNumber = '09123456789';
      readyEnrollment.status = EnrollmentStatus.IN_PROGRESS;
      readyEnrollment.currentStep = EnrollmentStep.PASSWORD;
      readyEnrollment.expiresAt = new Date(Date.now() + 60_000);
      const readyEm = createMockEntityManager({ existing: readyEnrollment });
      const readySvc = new EnrollmentsService(
        {} as RedisService,
        createMockAppConfigService() as AppConfigService,
        readyEm.em,
        new EnrollmentStateMachineService(),
        {} as StorageService,
      );

      let stepError: unknown;

      // Act
      try {
        await wrongStepSvc.setPassword(wrongStepEnrollment.publicId, 'BlueBank2026');
        assert.fail('Expected 409 ENROLLMENT_STEP_NOT_ALLOWED');
      } catch (error) {
        stepError = error;
      }

      const result = await readySvc.setPassword(readyEnrollment.publicId, 'BlueBank2026');

      // Assert
      assert.ok(stepError instanceof AppException);
      assert.equal(stepError.getStatus(), HttpStatus.CONFLICT);
      assert.equal(stepError.code, 'ENROLLMENT_STEP_NOT_ALLOWED');
      assert.equal(wrongStepEnrollment.passwordHash, null);
      assert.equal(wrongStepEm.flushMock.mock.callCount(), 0);

      assert.equal(readyEm.flushMock.mock.callCount(), 1);
      assert.equal(result.currentStep, EnrollmentStep.OCCUPATION);
      assert.ok(readyEnrollment.passwordHash);
      assert.notEqual(readyEnrollment.passwordHash, 'BlueBank2026');
      assert.match(readyEnrollment.passwordHash, /^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
      assert.equal(
        await verifyPassword('BlueBank2026', readyEnrollment.passwordHash, TEST_SECRET),
        true,
      );
    });

    it('listOccupations returns active occupations and setOccupation rejects unknown codes with 422 INVALID_OCCUPATION', async () => {
      // Arrange
      const occupationRow = Object.assign(new Occupation(), {
        id: '9',
        code: 'ENGINEER',
        title: 'مهندس',
        category: 'مشاغل آزاد، تخصصی و فنی',
        sortOrder: 9,
        isActive: true,
      });

      const enrollment = new Enrollment();
      enrollment.id = '30';
      enrollment.publicId = '0195a3d4-7c1b-7000-8000-000000000030';
      enrollment.phoneNumber = '09123456789';
      enrollment.status = EnrollmentStatus.IN_PROGRESS;
      enrollment.currentStep = EnrollmentStep.OCCUPATION;
      enrollment.expiresAt = new Date(Date.now() + 60_000);

      const listEm = createMockEntityManager({
        findImpl: async () => [occupationRow],
      });
      const listService = new EnrollmentsService(
        {} as RedisService,
        createMockAppConfigService() as AppConfigService,
        listEm.em,
        new EnrollmentStateMachineService(),
        {} as StorageService,
      );

      const invalidOccupationEm = createMockEntityManager({
        findOneImpl: async (entity) => (entity === Enrollment ? enrollment : null),
      });
      const invalidOccupationService = new EnrollmentsService(
        {} as RedisService,
        createMockAppConfigService() as AppConfigService,
        invalidOccupationEm.em,
        new EnrollmentStateMachineService(),
        {} as StorageService,
      );

      const validOccupationEm = createMockEntityManager({
        findOneImpl: async (entity) => (entity === Enrollment ? enrollment : occupationRow),
      });
      const validOccupationService = new EnrollmentsService(
        {} as RedisService,
        createMockAppConfigService() as AppConfigService,
        validOccupationEm.em,
        new EnrollmentStateMachineService(),
        {} as StorageService,
      );

      let invalidError: unknown;

      // Act
      const listResult = await listService.listOccupations();
      try {
        await invalidOccupationService.setOccupation(enrollment.publicId, 'CUSTOM_JOB');
        assert.fail('Expected 422 INVALID_OCCUPATION');
      } catch (error) {
        invalidError = error;
      }
      const validResult = await validOccupationService.setOccupation(
        enrollment.publicId,
        'ENGINEER',
      );

      // Assert
      assert.deepEqual(listResult, [
        { code: 'ENGINEER', title: 'مهندس', category: 'مشاغل آزاد، تخصصی و فنی' },
      ]);

      assert.ok(invalidError instanceof AppException);
      assert.equal(invalidError.getStatus(), HttpStatus.UNPROCESSABLE_ENTITY);
      assert.equal(invalidError.code, 'INVALID_OCCUPATION');
      assert.equal(invalidOccupationEm.flushMock.mock.callCount(), 0);

      assert.equal(validResult.currentStep, EnrollmentStep.VIDEO_VERIFICATION);
      assert.equal(enrollment.occupation, occupationRow);
      assert.equal(validOccupationEm.flushMock.mock.callCount(), 1);
    });

    it('uploadVideo checks step guard before reading multipart body and persists key on success', async () => {
      // Arrange
      const notReadyEnrollment = new Enrollment();
      notReadyEnrollment.id = '40';
      notReadyEnrollment.publicId = '0195a3d4-7c1b-7000-8000-000000000040';
      notReadyEnrollment.phoneNumber = '09123456789';
      notReadyEnrollment.status = EnrollmentStatus.IN_PROGRESS;
      notReadyEnrollment.currentStep = EnrollmentStep.OCCUPATION;
      notReadyEnrollment.expiresAt = new Date(Date.now() + 60_000);
      const isMultipartSpy = mock.fn(() => true);
      const notReadyStorageUpload = mock.fn(async () => undefined);
      const notReadySvc = new EnrollmentsService(
        {} as RedisService,
        createMockAppConfigService() as AppConfigService,
        createMockEntityManager({ existing: notReadyEnrollment }).em,
        new EnrollmentStateMachineService(),
        {
          upload: notReadyStorageUpload,
          delete: mock.fn(async () => undefined),
        } as unknown as StorageService,
      );

      const readyEnrollment = new Enrollment();
      readyEnrollment.id = '41';
      readyEnrollment.publicId = '0195a3d4-7c1b-7000-8000-000000000041';
      readyEnrollment.phoneNumber = '09123456789';
      readyEnrollment.status = EnrollmentStatus.IN_PROGRESS;
      readyEnrollment.currentStep = EnrollmentStep.VIDEO_VERIFICATION;
      readyEnrollment.expiresAt = new Date(Date.now() + 60_000);
      const readyEm = createMockEntityManager({ existing: readyEnrollment });
      const uploadCalls: Array<{ key: string; contentType: string; bytes: Buffer }> = [];
      const readySvc = new EnrollmentsService(
        {} as RedisService,
        createMockAppConfigService() as AppConfigService,
        readyEm.em,
        new EnrollmentStateMachineService(),
        {
          upload: mock.fn(async (key: string, stream: Readable, contentType: string) => {
            const chunks: Buffer[] = [];
            for await (const chunk of stream) {
              chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
            }
            uploadCalls.push({ key, contentType, bytes: Buffer.concat(chunks) });
          }),
          delete: mock.fn(async () => undefined),
        } as unknown as StorageService,
      );
      const mp4Payload = Buffer.from([
        0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0x00, 0x00, 0x02,
        0x00,
      ]);
      let stepError: unknown;

      // Act
      try {
        await notReadySvc.uploadVideo(notReadyEnrollment.publicId, {
          isMultipart: isMultipartSpy,
          parts: mock.fn(() => {
            throw new Error('Should not read body');
          }) as never,
        });
        assert.fail('Expected 409 ENROLLMENT_STEP_NOT_ALLOWED');
      } catch (error) {
        stepError = error;
      }

      const result = await readySvc.uploadVideo(readyEnrollment.publicId, {
        isMultipart: () => true,
        parts: async function* () {
          yield {
            type: 'file',
            fieldname: 'video',
            filename: 'misleading.png',
            encoding: '7bit',
            mimetype: 'image/png',
            file: Readable.from([mp4Payload]) as never,
            fields: {},
            toBuffer: async () => mp4Payload,
          };
        },
      });

      // Assert
      assert.ok(stepError instanceof AppException);
      assert.equal(stepError.getStatus(), HttpStatus.CONFLICT);
      assert.equal(stepError.code, 'ENROLLMENT_STEP_NOT_ALLOWED');
      assert.equal(isMultipartSpy.mock.callCount(), 0);
      assert.equal(notReadyStorageUpload.mock.callCount(), 0);

      assert.equal(uploadCalls.length, 1);
      assert.match(
        uploadCalls[0].key,
        /^enrollments\/0195a3d4-7c1b-7000-8000-000000000041\/[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.mp4$/,
      );
      assert.equal(uploadCalls[0].contentType, 'video/mp4');
      assert.deepEqual(uploadCalls[0].bytes, mp4Payload);
      assert.equal(readyEnrollment.videoKey, uploadCalls[0].key);
      assert.equal(readyEnrollment.status, EnrollmentStatus.PENDING_REVIEW);
      assert.equal(readyEnrollment.currentStep, EnrollmentStep.COMPLETED);
      assert.equal(readyEm.flushMock.mock.callCount(), 1);
      assert.equal(result.status, EnrollmentStatus.PENDING_REVIEW);
      assert.equal(result.currentStep, EnrollmentStep.COMPLETED);
    });

    it('uploadVideo deletes uploaded S3 object when flush throws OptimisticLockError or enrollment expires mid-upload', async () => {
      // Arrange
      const lockEnrollment = new Enrollment();
      lockEnrollment.id = '42';
      lockEnrollment.publicId = '0195a3d4-7c1b-7000-8000-000000000042';
      lockEnrollment.phoneNumber = '09123456789';
      lockEnrollment.status = EnrollmentStatus.IN_PROGRESS;
      lockEnrollment.currentStep = EnrollmentStep.VIDEO_VERIFICATION;
      lockEnrollment.expiresAt = new Date(Date.now() + 60_000);
      const lockDeleteMock = mock.fn(async (_key: string) => {
        void _key;
      });
      const lockEm = createMockEntityManager({
        existing: lockEnrollment,
        flushImpl: async () => {
          throw new OptimisticLockError('stale', lockEnrollment);
        },
      });
      const lockSvc = new EnrollmentsService(
        {} as RedisService,
        createMockAppConfigService() as AppConfigService,
        lockEm.em,
        new EnrollmentStateMachineService(),
        {
          upload: mock.fn(async (_k: string, stream: Readable) => {
            for await (const _chunk of stream) {
              void _chunk;
            }
          }),
          delete: lockDeleteMock,
        } as unknown as StorageService,
      );

      const expiringEnrollment = new Enrollment();
      expiringEnrollment.id = '43';
      expiringEnrollment.publicId = '0195a3d4-7c1b-7000-8000-000000000043';
      expiringEnrollment.phoneNumber = '09123456789';
      expiringEnrollment.status = EnrollmentStatus.IN_PROGRESS;
      expiringEnrollment.currentStep = EnrollmentStep.VIDEO_VERIFICATION;
      expiringEnrollment.expiresAt = new Date(Date.now() + 300);
      const expiringDeleteMock = mock.fn(async () => undefined);
      const expiringEm = createMockEntityManager({ existing: expiringEnrollment });
      const expiringSvc = new EnrollmentsService(
        {} as RedisService,
        createMockAppConfigService() as AppConfigService,
        expiringEm.em,
        new EnrollmentStateMachineService(),
        {
          upload: mock.fn(async (_k: string, stream: Readable) => {
            for await (const _chunk of stream) {
              void _chunk;
            }
            await new Promise((resolve) => setTimeout(resolve, 400));
          }),
          delete: expiringDeleteMock,
        } as unknown as StorageService,
      );

      const mp4Payload = Buffer.from([
        0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0x00, 0x00, 0x02,
        0x00,
      ]);
      const makeReq = () => ({
        isMultipart: () => true,
        parts: async function* () {
          yield {
            type: 'file' as const,
            fieldname: 'video',
            filename: 'selfie.mp4',
            encoding: '7bit',
            mimetype: 'video/mp4',
            file: Readable.from([mp4Payload]) as never,
            fields: {},
            toBuffer: async () => mp4Payload,
          };
        },
      });
      let lockError: unknown;
      let expiredError: unknown;

      // Act
      try {
        await lockSvc.uploadVideo(lockEnrollment.publicId, makeReq());
        assert.fail('Expected OptimisticLockError');
      } catch (error) {
        lockError = error;
      }

      try {
        await expiringSvc.uploadVideo(expiringEnrollment.publicId, makeReq());
        assert.fail('Expected ENROLLMENT_EXPIRED');
      } catch (error) {
        expiredError = error;
      }

      // Assert
      assert.ok(lockError instanceof OptimisticLockError);
      assert.equal(lockDeleteMock.mock.callCount(), 1);
      assert.equal(lockDeleteMock.mock.calls[0].arguments[0], lockEnrollment.videoKey);

      assert.ok(expiredError instanceof AppException);
      assert.equal(expiredError.getStatus(), HttpStatus.GONE);
      assert.equal(expiredError.code, 'ENROLLMENT_EXPIRED');
      assert.equal(expiringDeleteMock.mock.callCount(), 1);
      assert.equal(expiringEnrollment.status, EnrollmentStatus.EXPIRED);
      assert.equal(expiringEnrollment.videoKey, null);
      assert.equal(expiringEm.flushMock.mock.callCount(), 1);
    });
  });

  describe('EnrollmentsController', () => {
    it('delegates challenge creation to EnrollmentsService and returns void', async (t) => {
      // Arrange
      const debugLogMock = mock.method(Logger.prototype, 'debug', () => undefined);
      t.after(() => debugLogMock.mock.restore());
      const evalMock = mock.fn(async () => 'OK' as const);
      const setStringMock = mock.fn(async () => undefined);
      const { em } = createMockEntityManager();
      const moduleRef: TestingModule = await Test.createTestingModule({
        controllers: [EnrollmentsController],
        providers: [
          EnrollmentsService,
          EnrollmentStateMachineService,
          {
            provide: RedisService,
            useValue: { eval: evalMock, setString: setStringMock },
          },
          {
            provide: AppConfigService,
            useValue: createMockAppConfigService(),
          },
          {
            provide: EntityManager,
            useValue: em,
          },
          {
            provide: StorageService,
            useValue: {
              upload: mock.fn(async () => undefined),
              delete: mock.fn(async () => undefined),
            },
          },
        ],
      }).compile();
      const controller = moduleRef.get(EnrollmentsController);

      // Act
      const result = await controller.challenge({ phoneNumber: '09123456789' });

      // Assert
      assert.equal(result, undefined);
      assert.equal(evalMock.mock.callCount(), 1);
      const [, keys, args] = evalMock.mock.calls[0].arguments as unknown as [
        string,
        string[],
        Array<string | number>,
      ];
      assert.deepEqual(keys, [
        buildEnrollmentChallengeCooldownKey('09123456789', TEST_SECRET),
        buildEnrollmentChallengeHourlyKey('09123456789', TEST_SECRET),
        buildEnrollmentVerifyHourlyKey('09123456789', TEST_SECRET),
        buildEnrollmentVerifyMissingKey('09123456789', TEST_SECRET),
      ]);
      assert.equal(args[0], 60);
      assert.equal(args[1], 5);
      assert.equal(args[2], 3600);
      assert.equal(args[3], 5);
      assert.equal(args[4], 3600);
      assert.equal(setStringMock.mock.callCount(), 1);
      const [key, otpHash, ttlSeconds] = setStringMock.mock.calls[0].arguments as unknown as [
        string,
        string,
        number,
      ];
      assert.equal(key, buildEnrollmentChallengeKey('09123456789', TEST_SECRET));
      assert.match(otpHash, /^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
      assert.equal(ttlSeconds, 120);
    });

    it('delegates challenge verification to EnrollmentsService and returns EnrollmentStateResponseDto', async () => {
      // Arrange
      const phoneNumber = '09123456789';
      const otp = '482910';
      const key = buildEnrollmentChallengeKey(phoneNumber, TEST_SECRET);
      const verifyHourlyKey = buildEnrollmentVerifyHourlyKey(phoneNumber, TEST_SECRET);
      const verifyInflightKey = buildEnrollmentVerifyInflightKey(phoneNumber, TEST_SECRET);
      const verifyMissingKey = buildEnrollmentVerifyMissingKey(phoneNumber, TEST_SECRET);
      const otpHash = await hashEnrollmentOtp(otp, key, TEST_SECRET);
      const evalMock = mock.fn<
        (script: string, keys: string[], args: Array<string | number>) => Promise<unknown>
      >(async (script) => {
        if (script.includes("redis.call('GET', challengeKey) == expectedValue")) {
          return 120_000;
        }
        return ['OK', otpHash] as const;
      });
      const { em, createMock, flushMock } = createMockEntityManager();
      const moduleRef: TestingModule = await Test.createTestingModule({
        controllers: [EnrollmentsController],
        providers: [
          EnrollmentsService,
          EnrollmentStateMachineService,
          {
            provide: RedisService,
            useValue: { eval: evalMock },
          },
          {
            provide: AppConfigService,
            useValue: createMockAppConfigService(),
          },
          {
            provide: EntityManager,
            useValue: em,
          },
          {
            provide: StorageService,
            useValue: {
              upload: mock.fn(async () => undefined),
              delete: mock.fn(async () => undefined),
            },
          },
        ],
      }).compile();
      const controller = moduleRef.get(EnrollmentsController);

      // Act
      const result = await controller.verify({ phoneNumber, otp });

      // Assert
      assert.deepEqual(result, {
        publicId: '0195a3d4-7c1b-7000-8000-000000000101',
        status: EnrollmentStatus.INITIAL,
        currentStep: EnrollmentStep.NATIONAL_CODE,
        expiresAt: '2026-12-11T12:00:00.000Z',
      });
      assert.equal(evalMock.mock.callCount(), 2);
      assert.deepEqual(evalMock.mock.calls[0].arguments[1], [
        key,
        verifyHourlyKey,
        verifyMissingKey,
        verifyInflightKey,
      ]);
      assert.deepEqual(evalMock.mock.calls[1].arguments[1], [
        key,
        verifyHourlyKey,
        verifyMissingKey,
        verifyInflightKey,
      ]);
      assert.equal(createMock.mock.callCount(), 1);
      assert.deepEqual(createMock.mock.calls[0].arguments, [Enrollment, { phoneNumber }]);
      assert.equal(flushMock.mock.callCount(), 1);
    });
  });
});
