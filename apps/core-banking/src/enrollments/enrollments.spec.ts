import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { Test, type TestingModule } from '@nestjs/testing';
import { RedisService } from '../common/redis/redis.service';
import { AppConfigService } from '../config/app-config.service';
import { buildEnrollmentChallengeKey } from './enrollment-challenge.crypto';
import { EnrollmentsController } from './enrollments.controller';
import { enrollmentChallengeSchema } from './enrollments.schema';
import { ENROLLMENT_CHALLENGE_TTL_SECONDS, EnrollmentsService } from './enrollments.service';

const TEST_SECRET = 'bluebank-test-enrollment-challenge-secret-32chars';

function createMockAppConfigService(): Pick<AppConfigService, 'get'> {
  return {
    get: (() => TEST_SECRET) as AppConfigService['get'],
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

  describe('EnrollmentsService', () => {
    it('stores an Argon2id-hashed OTP under an HMAC-hashed phone key in Redis with 2-minute TTL', async () => {
      // Arrange
      const setStringMock = mock.fn(async () => undefined);
      const mockRedisService = {
        setString: setStringMock,
      } as unknown as RedisService;
      const service = new EnrollmentsService(
        mockRedisService,
        createMockAppConfigService() as AppConfigService,
      );
      const phoneNumber = '09123456789';

      // Act
      await service.createChallenge(phoneNumber);

      // Assert
      assert.equal(ENROLLMENT_CHALLENGE_TTL_SECONDS, 120);
      assert.equal(setStringMock.mock.callCount(), 1);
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
    });
  });

  describe('EnrollmentsController', () => {
    it('delegates challenge creation to EnrollmentsService and returns void', async () => {
      // Arrange
      const setStringMock = mock.fn(async () => undefined);
      const moduleRef: TestingModule = await Test.createTestingModule({
        controllers: [EnrollmentsController],
        providers: [
          EnrollmentsService,
          {
            provide: RedisService,
            useValue: { setString: setStringMock },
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
  });
});
