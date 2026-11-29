import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Test, type TestingModule } from '@nestjs/testing';
import { EnrollmentsController } from './enrollments.controller';
import { requestEnrollmentOtpSchema } from './enrollments.schema';
import { EnrollmentsService } from './enrollments.service';

describe('EnrollmentsModule unit tests', () => {
  describe('requestEnrollmentOtpSchema', () => {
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
        requestEnrollmentOtpSchema.safeParse({ phoneNumber }),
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
        requestEnrollmentOtpSchema.safeParse(payload),
      );

      // Assert
      for (const result of results) {
        assert.equal(result.success, false);
      }
    });
  });

  describe('EnrollmentsService', () => {
    it('generates a 6-digit numeric OTP code for the given phone number', () => {
      // Arrange
      const service = new EnrollmentsService();
      const phoneNumber = '09123456789';

      // Act
      const result = service.generateOtp(phoneNumber);

      // Assert
      assert.equal(result.phoneNumber, phoneNumber);
      assert.match(result.otp, /^\d{6}$/);
    });
  });

  describe('EnrollmentsController', () => {
    it('returns the generated 6-digit OTP from EnrollmentsService', async () => {
      // Arrange
      const moduleRef: TestingModule = await Test.createTestingModule({
        controllers: [EnrollmentsController],
        providers: [EnrollmentsService],
      }).compile();
      const controller = moduleRef.get(EnrollmentsController);

      // Act
      const result = controller.requestOtp({ phoneNumber: '09123456789' });

      // Assert
      assert.equal(result.phoneNumber, '09123456789');
      assert.match(result.otp, /^\d{6}$/);
    });
  });
});
