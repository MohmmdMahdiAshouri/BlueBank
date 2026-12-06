import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { HttpStatus, Logger } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { AppException } from '../common/exceptions/app.exception';
import { RedisService } from '../common/redis/redis.service';
import { AppConfigService } from '../config/app-config.service';
import type { Env } from '../config/env.config';
import {
  buildEnrollmentChallengeCooldownKey,
  buildEnrollmentChallengeKey,
  hashEnrollmentOtp,
} from './enrollment-challenge.crypto';
import { enrollmentVerifySchema } from './enrollment-verify.schema';
import { EnrollmentsController } from './enrollments.controller';
import { enrollmentChallengeSchema } from './enrollments.schema';
import {
  ENROLLMENT_CHALLENGE_COOLDOWN_TTL_SECONDS,
  ENROLLMENT_CHALLENGE_TTL_SECONDS,
  EnrollmentsService,
} from './enrollments.service';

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
    it('acquires an HMAC-hashed NX cooldown lock before hashing OTP with Argon2id and storing challenge for 2 minutes', async (t) => {
      // Arrange
      const debugLogMock = mock.method(Logger.prototype, 'debug', () => undefined);
      t.after(() => debugLogMock.mock.restore());
      const callOrder: string[] = [];
      const setNxMock = mock.fn(async () => {
        callOrder.push('setNx');
        return true;
      });
      const setStringMock = mock.fn(async () => {
        callOrder.push('setString');
      });
      const mockRedisService = {
        setNx: setNxMock,
        setString: setStringMock,
      } as unknown as RedisService;
      const devService = new EnrollmentsService(
        mockRedisService,
        createMockAppConfigService('development') as AppConfigService,
      );
      const prodService = new EnrollmentsService(
        mockRedisService,
        createMockAppConfigService('production') as AppConfigService,
      );
      const phoneNumber = '09123456789';

      // Act
      await devService.createChallenge(phoneNumber);
      await prodService.createChallenge(phoneNumber);

      // Assert
      assert.equal(ENROLLMENT_CHALLENGE_COOLDOWN_TTL_SECONDS, 60);
      assert.equal(ENROLLMENT_CHALLENGE_TTL_SECONDS, 120);
      assert.deepEqual(callOrder, ['setNx', 'setString', 'setNx', 'setString']);
      assert.equal(setNxMock.mock.callCount(), 2);
      assert.equal(setStringMock.mock.callCount(), 2);

      const [cooldownKey, lockValue, cooldownTtl] = setNxMock.mock.calls[0]
        .arguments as unknown as [string, string, number];
      assert.equal(cooldownKey, buildEnrollmentChallengeCooldownKey(phoneNumber, TEST_SECRET));
      assert.equal(cooldownKey.includes(phoneNumber), false);
      assert.match(cooldownKey, /^enrollments:challenge:cooldown:[0-9a-f]{64}$/);
      assert.equal(lockValue, '1');
      assert.equal(cooldownTtl, 60);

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

    it('throws 429 CHALLENGE_COOLDOWN_ACTIVE without running challenge write or logging OTP when cooldown setNx returns false', async (t) => {
      // Arrange
      const debugLogMock = mock.method(Logger.prototype, 'debug', () => undefined);
      t.after(() => debugLogMock.mock.restore());
      const setNxMock = mock.fn(async () => false);
      const setStringMock = mock.fn(async () => undefined);
      const delMock = mock.fn(async () => 0);
      const service = new EnrollmentsService(
        {
          setNx: setNxMock,
          setString: setStringMock,
          del: delMock,
        } as unknown as RedisService,
        createMockAppConfigService('development') as AppConfigService,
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
      assert.equal(setNxMock.mock.callCount(), 1);
      assert.equal(setStringMock.mock.callCount(), 0);
      assert.equal(delMock.mock.callCount(), 0);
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

    it('releases the cooldown lock on challenge persistence failure without masking the original error', async (t) => {
      // Arrange
      const debugLogMock = mock.method(Logger.prototype, 'debug', () => undefined);
      const warnLogMock = mock.method(Logger.prototype, 'warn', () => undefined);
      t.after(() => {
        debugLogMock.mock.restore();
        warnLogMock.mock.restore();
      });
      const phoneNumber = '09123456789';
      const expectedCooldownKey = buildEnrollmentChallengeCooldownKey(phoneNumber, TEST_SECRET);
      const writeError = new Error('REDIS_WRITE_FAILED');
      const cleanupError = new Error('REDIS_DEL_FAILED');

      const rollbackSuccessDelMock = mock.fn(async () => 1);
      const rollbackSuccessService = new EnrollmentsService(
        {
          setNx: mock.fn(async () => true),
          setString: mock.fn(async () => {
            throw writeError;
          }),
          del: rollbackSuccessDelMock,
        } as unknown as RedisService,
        createMockAppConfigService('development') as AppConfigService,
      );

      const rollbackFailDelMock = mock.fn(async () => {
        throw cleanupError;
      });
      const rollbackFailService = new EnrollmentsService(
        {
          setNx: mock.fn(async () => true),
          setString: mock.fn(async () => {
            throw writeError;
          }),
          del: rollbackFailDelMock,
        } as unknown as RedisService,
        createMockAppConfigService('development') as AppConfigService,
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
      assert.equal(secondCaught, writeError);
      assert.equal(rollbackFailDelMock.mock.callCount(), 1);
      assert.equal(warnLogMock.mock.callCount(), 1);
      assert.equal(debugLogMock.mock.callCount(), 0);
    });

    it('verifies a matching OTP and atomically unlinks the Redis challenge key via unlinkIfEquals on success', async () => {
      // Arrange
      const phoneNumber = '09123456789';
      const otp = '482910';
      const key = buildEnrollmentChallengeKey(phoneNumber, TEST_SECRET);
      const otpHash = await hashEnrollmentOtp(otp, key, TEST_SECRET);
      const getStringMock = mock.fn<(redisKey: string) => Promise<string | null>>(
        async () => otpHash,
      );
      const unlinkIfEqualsMock = mock.fn<
        (redisKey: string, expectedValue: string) => Promise<boolean>
      >(async () => true);
      const service = new EnrollmentsService(
        { getString: getStringMock, unlinkIfEquals: unlinkIfEqualsMock } as unknown as RedisService,
        createMockAppConfigService() as AppConfigService,
      );

      // Act
      await service.verifyChallenge(phoneNumber, otp);

      // Assert
      assert.equal(getStringMock.mock.callCount(), 1);
      assert.equal(getStringMock.mock.calls[0].arguments[0], key);
      assert.equal(unlinkIfEqualsMock.mock.callCount(), 1);
      assert.deepEqual(unlinkIfEqualsMock.mock.calls[0].arguments, [key, otpHash]);
    });

    it('throws uniform Persian AppException without details when challenge is missing, OTP mismatches, hash is corrupted, or already consumed', async () => {
      // Arrange
      const phoneNumber = '09123456789';
      const key = buildEnrollmentChallengeKey(phoneNumber, TEST_SECRET);
      const validHash = await hashEnrollmentOtp('482910', key, TEST_SECRET);
      const scenarios = [
        { storedHash: null, submittedOtp: '482910', unlinkReturn: false, expectUnlinkCall: false },
        {
          storedHash: validHash,
          submittedOtp: '999999',
          unlinkReturn: false,
          expectUnlinkCall: false,
        },
        {
          storedHash: 'corrupted-hash',
          submittedOtp: '482910',
          unlinkReturn: false,
          expectUnlinkCall: false,
        },
        {
          storedHash: validHash,
          submittedOtp: '482910',
          unlinkReturn: false,
          expectUnlinkCall: true,
        },
      ];
      const capturedErrors: unknown[] = [];
      const unlinkCallCounts: number[] = [];

      // Act
      for (const scenario of scenarios) {
        const getStringMock = mock.fn(async () => scenario.storedHash);
        const unlinkIfEqualsMock = mock.fn(async () => scenario.unlinkReturn);
        const service = new EnrollmentsService(
          {
            getString: getStringMock,
            unlinkIfEquals: unlinkIfEqualsMock,
          } as unknown as RedisService,
          createMockAppConfigService() as AppConfigService,
        );

        try {
          await service.verifyChallenge(phoneNumber, scenario.submittedOtp);
          assert.fail('Expected verifyChallenge to throw AppException');
        } catch (error) {
          capturedErrors.push(error);
          unlinkCallCounts.push(unlinkIfEqualsMock.mock.callCount());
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
        assert.equal(unlinkCallCounts[i], scenarios[i].expectUnlinkCall ? 1 : 0);
      }
    });
  });

  describe('EnrollmentsController', () => {
    it('delegates challenge creation to EnrollmentsService and returns void', async (t) => {
      // Arrange
      const debugLogMock = mock.method(Logger.prototype, 'debug', () => undefined);
      t.after(() => debugLogMock.mock.restore());
      const setNxMock = mock.fn(async () => true);
      const setStringMock = mock.fn(async () => undefined);
      const moduleRef: TestingModule = await Test.createTestingModule({
        controllers: [EnrollmentsController],
        providers: [
          EnrollmentsService,
          {
            provide: RedisService,
            useValue: { setNx: setNxMock, setString: setStringMock },
          },
          {
            provide: AppConfigService,
            useValue: createMockAppConfigService(),
          },
        ],
      }).compile();
      const controller = moduleRef.get(EnrollmentsController);

      // Act
      const result = await controller.challenge({ phoneNumber: '09123456789' });

      // Assert
      assert.equal(result, undefined);
      assert.equal(setNxMock.mock.callCount(), 1);
      assert.deepEqual(setNxMock.mock.calls[0].arguments, [
        buildEnrollmentChallengeCooldownKey('09123456789', TEST_SECRET),
        '1',
        60,
      ]);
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

    it('delegates challenge verification to EnrollmentsService and returns void', async () => {
      // Arrange
      const phoneNumber = '09123456789';
      const otp = '482910';
      const key = buildEnrollmentChallengeKey(phoneNumber, TEST_SECRET);
      const otpHash = await hashEnrollmentOtp(otp, key, TEST_SECRET);
      const getStringMock = mock.fn<(redisKey: string) => Promise<string | null>>(
        async () => otpHash,
      );
      const unlinkIfEqualsMock = mock.fn<
        (redisKey: string, expectedValue: string) => Promise<boolean>
      >(async () => true);
      const moduleRef: TestingModule = await Test.createTestingModule({
        controllers: [EnrollmentsController],
        providers: [
          EnrollmentsService,
          {
            provide: RedisService,
            useValue: { getString: getStringMock, unlinkIfEquals: unlinkIfEqualsMock },
          },
          {
            provide: AppConfigService,
            useValue: createMockAppConfigService(),
          },
        ],
      }).compile();
      const controller = moduleRef.get(EnrollmentsController);

      // Act
      const result = await controller.verify({ phoneNumber, otp });

      // Assert
      assert.equal(result, undefined);
      assert.equal(getStringMock.mock.callCount(), 1);
      assert.equal(unlinkIfEqualsMock.mock.callCount(), 1);
      assert.deepEqual(unlinkIfEqualsMock.mock.calls[0].arguments, [key, otpHash]);
    });
  });
});
