import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { enrollmentFullNameSchema } from './enrollment-full-name.schema';
import {
  createEnrollmentBirthDateSchema,
  enrollmentBirthDateSchema,
  getTehranDateParts,
} from './enrollment-birth-date.schema';
import { enrollmentNationalCodeSchema } from './enrollment-national-code.schema';
import { enrollmentOccupationSchema } from './enrollment-occupation.schema';
import { enrollmentPasswordSchema } from './enrollment-password.schema';
import { enrollmentPublicIdParamSchema } from './enrollment-public-id.schema';
import { enrollmentReferralCodeSchema } from './enrollment-referral-code.schema';
import { enrollmentUsernameSchema } from './enrollment-username.schema';

describe('Enrollment step & param Zod schemas', () => {
  describe('enrollmentPublicIdParamSchema', () => {
    it('accepts valid UUIDs and normalizes uppercase hex to lowercase', () => {
      // Arrange
      const inputs = [
        { publicId: '0195a3d4-7c1b-7000-8000-000000000001' },
        { publicId: '550E8400-E29B-41D4-A716-446655440000' },
        { publicId: '00000000-0000-0000-0000-000000000000' },
      ];

      // Act
      const results = inputs.map((input) => enrollmentPublicIdParamSchema.safeParse(input));

      // Assert
      assert.equal(results[0].success, true);
      if (results[0].success) {
        assert.equal(results[0].data.publicId, '0195a3d4-7c1b-7000-8000-000000000001');
      }
      assert.equal(results[1].success, true);
      if (results[1].success) {
        assert.equal(results[1].data.publicId, '550e8400-e29b-41d4-a716-446655440000');
      }
      assert.equal(results[2].success, true);
    });

    it('rejects malformed, empty, missing, or non-string publicId values', () => {
      // Arrange
      const invalidInputs: unknown[] = [
        {},
        { publicId: '' },
        { publicId: 'me' },
        { publicId: 'not-a-uuid' },
        { publicId: ' 0195a3d4-7c1b-7000-8000-000000000001 ' },
        { publicId: 12345 },
      ];

      // Act
      const results = invalidInputs.map((input) => enrollmentPublicIdParamSchema.safeParse(input));

      // Assert
      for (const result of results) {
        assert.equal(result.success, false);
      }
    });
  });

  describe('enrollmentNationalCodeSchema', () => {
    it('accepts valid Iranian national codes and normalizes Persian/Arabic digits and whitespace', () => {
      // Arrange
      // 0020000030 has remainder 0 -> check digit 0; 0030000051 has remainder 1 -> check digit 1
      const inputs = [
        { nationalCode: '0013520849' },
        { nationalCode: '  0084575948  ' },
        { nationalCode: '۰۴۹۹۳۷۰۸۹۹' },
        { nationalCode: '٠٠٢٠٠٠٠٠٣٠' },
        { nationalCode: '۰۰۳۰۰۰۰۰۵۱' },
      ];

      // Act
      const results = inputs.map((input) => enrollmentNationalCodeSchema.safeParse(input));

      // Assert
      assert.equal(results[0].success, true);
      if (results[0].success) assert.equal(results[0].data.nationalCode, '0013520849');
      assert.equal(results[1].success, true);
      if (results[1].success) assert.equal(results[1].data.nationalCode, '0084575948');
      assert.equal(results[2].success, true);
      if (results[2].success) assert.equal(results[2].data.nationalCode, '0499370899');
      assert.equal(results[3].success, true);
      if (results[3].success) assert.equal(results[3].data.nationalCode, '0020000030');
      assert.equal(results[4].success, true);
      if (results[4].success) assert.equal(results[4].data.nationalCode, '0030000051');
    });

    it('rejects invalid checksums, repeated digits, wrong lengths, and non-digit inputs', () => {
      // Arrange
      const invalidInputs: unknown[] = [
        {},
        { nationalCode: '' },
        { nationalCode: '0013520848' }, // bad checksum
        { nationalCode: '0000000000' }, // all zeros
        { nationalCode: '1111111111' }, // all ones (passes raw mod-11 if not guarded)
        { nationalCode: '9999999999' },
        { nationalCode: '001352084' }, // 9 digits
        { nationalCode: '00135208490' }, // 11 digits
        { nationalCode: '00135-20849' },
        { nationalCode: '00135a0849' },
        { nationalCode: 13520849 },
      ];

      // Act
      const results = invalidInputs.map((input) => enrollmentNationalCodeSchema.safeParse(input));

      // Assert
      for (const result of results) {
        assert.equal(result.success, false);
      }
    });
  });

  describe('enrollmentFullNameSchema', () => {
    it('accepts Persian names with spaces, trims whitespace, and normalizes Arabic ي/ك', () => {
      // Arrange
      const inputs = [
        { firstName: '  علي  ', lastName: 'كريمي' },
        { firstName: 'آرش', lastName: 'محمد رضا پور' },
        { firstName: 'فائزه', lastName: 'مؤمن\u200cپور' },
        { firstName: 'محمد\u200cرضا', lastName: 'می\u200cبدی' },
        { firstName: 'اب', lastName: 'ا'.repeat(50) },
      ];

      // Act
      const results = inputs.map((input) => enrollmentFullNameSchema.safeParse(input));

      // Assert
      assert.equal(results[0].success, true);
      if (results[0].success) {
        assert.deepEqual(results[0].data, { firstName: 'علی', lastName: 'کریمی' });
      }
      assert.equal(results[1].success, true);
      if (results[1].success) {
        assert.deepEqual(results[1].data, { firstName: 'آرش', lastName: 'محمد رضا پور' });
      }
      assert.equal(results[2].success, true);
      assert.equal(results[3].success, true);
      assert.equal(results[4].success, true);
    });

    it('rejects non-Persian characters, digits, symbols, invalid ZWNJ, and out-of-range lengths', () => {
      // Arrange
      const invalidInputs: unknown[] = [
        {},
        { firstName: 'علی' },
        { firstName: '   ', lastName: 'رضایی' },
        { firstName: '  ا  ', lastName: 'رضایی' },
        { firstName: 'ا'.repeat(51), lastName: 'رضایی' },
        { firstName: 'Ali', lastName: 'رضایی' },
        { firstName: 'علی12', lastName: 'رضایی' },
        { firstName: 'علی!', lastName: 'رضایی' },
        { firstName: '\u200cعلی', lastName: 'رضایی' },
        { firstName: 'علی\u200c', lastName: 'رضایی' },
        { firstName: 'علی\u200c\u200cرضا', lastName: 'رضایی' },
        { firstName: 'علی \u200cرضا', lastName: 'رضایی' },
        { firstName: 'علی', lastName: 'ا'.repeat(51) },
        { firstName: 123, lastName: 'رضایی' },
      ];

      // Act
      const results = invalidInputs.map((input) => enrollmentFullNameSchema.safeParse(input));

      // Assert
      for (const result of results) {
        assert.equal(result.success, false);
      }
    });
  });

  describe('enrollmentBirthDateSchema (Asia/Tehran 18-year boundary)', () => {
    it('computes age >= 18 using Asia/Tehran calendar date across UTC midnight boundary', () => {
      // Arrange
      // Tehran is UTC+03:30:
      // 2026-12-13T20:29:59.999Z -> 2026-12-13 23:59:59.999 in Asia/Tehran
      // 2026-12-13T20:30:00.000Z -> 2026-12-14 00:00:00.000 in Asia/Tehran
      const beforeTehranMidnight = new Date('2026-12-13T20:29:59.999Z');
      const atTehranMidnight = new Date('2026-12-13T20:30:00.000Z');
      const schemaBeforeMidnight = createEnrollmentBirthDateSchema(() => beforeTehranMidnight);
      const schemaAtMidnight = createEnrollmentBirthDateSchema(() => atTehranMidnight);

      // Act
      const tehranBefore = getTehranDateParts(beforeTehranMidnight);
      const tehranAt = getTehranDateParts(atTehranMidnight);
      const exact18BeforeMidnight = schemaBeforeMidnight.safeParse({ birthDate: '2008-12-13' });
      const oneDayTooYoungBeforeMidnight = schemaBeforeMidnight.safeParse({
        birthDate: '2008-12-14',
      });
      const turns18AtTehranMidnight = schemaAtMidnight.safeParse({ birthDate: '2008-12-14' });
      const stillTooYoungAtTehranMidnight = schemaAtMidnight.safeParse({ birthDate: '2008-12-15' });
      const futureInTehranBeforeMidnight = schemaBeforeMidnight.safeParse({
        birthDate: '2026-12-14',
      });

      // Assert
      assert.deepEqual(tehranBefore, { year: 2026, month: 12, day: 13 });
      assert.deepEqual(tehranAt, { year: 2026, month: 12, day: 14 });
      assert.equal(exact18BeforeMidnight.success, true);
      assert.equal(oneDayTooYoungBeforeMidnight.success, false);
      assert.equal(turns18AtTehranMidnight.success, true);
      assert.equal(stillTooYoungAtTehranMidnight.success, false);
      assert.equal(futureInTehranBeforeMidnight.success, false);
    });

    it('handles leap-day births accurately and rejects invalid formats, impossible calendar dates, and future dates', () => {
      // Arrange
      const feb28TehranSchema = createEnrollmentBirthDateSchema(
        () => new Date('2026-02-28T10:00:00.000Z'),
      );
      const mar01TehranSchema = createEnrollmentBirthDateSchema(
        () => new Date('2026-03-01T10:00:00.000Z'),
      );
      const invalidInputs: unknown[] = [
        {},
        { birthDate: '' },
        { birthDate: '1998/05/14' },
        { birthDate: '14-05-1998' },
        { birthDate: '1998-5-14' },
        { birthDate: ' 1998-05-14 ' },
        { birthDate: '2023-02-29' },
        { birthDate: '2000-04-31' },
        { birthDate: '2000-13-01' },
        { birthDate: '2000-00-10' },
        { birthDate: '0001-01-01' },
        { birthDate: '1850-05-05' },
        { birthDate: '2099-01-01' },
        { birthDate: 19980514 },
      ];

      // Act
      const leapBefore = feb28TehranSchema.safeParse({ birthDate: '2008-02-29' });
      const leapAfter = mar01TehranSchema.safeParse({ birthDate: '2008-02-29' });
      const validDefault = enrollmentBirthDateSchema.safeParse({ birthDate: '1995-03-21' });
      const invalidResults = invalidInputs.map((input) =>
        enrollmentBirthDateSchema.safeParse(input),
      );

      // Assert
      assert.equal(leapBefore.success, false);
      assert.equal(leapAfter.success, true);
      assert.equal(validDefault.success, true);
      for (const result of invalidResults) {
        assert.equal(result.success, false);
      }
    });
  });

  describe('enrollmentReferralCodeSchema', () => {
    it('accepts uppercase alphanumeric codes (6-20 chars) and null for skipping', () => {
      // Arrange
      const inputs = [
        { referralCode: 'BLUE2026' },
        { referralCode: 'ABCDEF' },
        { referralCode: 'A1B2C3D4E5F6G7H8I9J0' },
        { referralCode: null },
      ];

      // Act
      const results = inputs.map((input) => enrollmentReferralCodeSchema.safeParse(input));

      // Assert
      assert.equal(results[0].success, true);
      if (results[0].success) assert.equal(results[0].data.referralCode, 'BLUE2026');
      assert.equal(results[1].success, true);
      assert.equal(results[2].success, true);
      assert.equal(results[3].success, true);
      if (results[3].success) assert.equal(results[3].data.referralCode, null);
    });

    it('rejects lowercase, wrong length, symbols, whitespace, missing field, or non-string values', () => {
      // Arrange
      const invalidInputs: unknown[] = [
        {},
        { referralCode: '' },
        { referralCode: 'blue2026' },
        { referralCode: 'ABC12' },
        { referralCode: 'A'.repeat(21) },
        { referralCode: 'BLUE-26' },
        { referralCode: ' BLUE2026 ' },
        { referralCode: 123456 },
      ];

      // Act
      const results = invalidInputs.map((input) => enrollmentReferralCodeSchema.safeParse(input));

      // Assert
      for (const result of results) {
        assert.equal(result.success, false);
      }
    });
  });

  describe('enrollmentUsernameSchema', () => {
    it('accepts valid usernames (4-30 chars starting with a letter), trims, and lowercases them', () => {
      // Arrange
      const inputs = [
        { username: 'ali_rezaei99' },
        { username: '  Ali_Rezaei99  ' },
        { username: 'a123' },
        { username: `Z${'a'.repeat(29)}` },
      ];

      // Act
      const results = inputs.map((input) => enrollmentUsernameSchema.safeParse(input));

      // Assert
      assert.equal(results[0].success, true);
      if (results[0].success) assert.equal(results[0].data.username, 'ali_rezaei99');
      assert.equal(results[1].success, true);
      if (results[1].success) assert.equal(results[1].data.username, 'ali_rezaei99');
      assert.equal(results[2].success, true);
      if (results[2].success) assert.equal(results[2].data.username, 'a123');
      assert.equal(results[3].success, true);
      if (results[3].success) assert.equal(results[3].data.username, `z${'a'.repeat(29)}`);
    });

    it('rejects usernames with invalid start character, disallowed symbols, or wrong length', () => {
      // Arrange
      const invalidInputs: unknown[] = [
        {},
        { username: '' },
        { username: 'abc' },
        { username: `a${'1'.repeat(30)}` },
        { username: '1abc' },
        { username: '_abc' },
        { username: 'ali-reza' },
        { username: 'ali.reza' },
        { username: 'علی_رضا' },
        { username: 1234 },
      ];

      // Act
      const results = invalidInputs.map((input) => enrollmentUsernameSchema.safeParse(input));

      // Assert
      for (const result of results) {
        assert.equal(result.success, false);
      }
    });
  });

  describe('enrollmentPasswordSchema', () => {
    it('accepts 8-64 char passwords containing at least one letter and one digit without trimming', () => {
      // Arrange
      const inputs = [
        { password: 'abcd1234' },
        { password: 'BlueBank2026!' },
        { password: '  pass12  ' },
        { password: `${'a'.repeat(63)}1` },
      ];

      // Act
      const results = inputs.map((input) => enrollmentPasswordSchema.safeParse(input));

      // Assert
      for (const [index, input] of inputs.entries()) {
        const result = results[index];
        assert.ok(result);
        assert.equal(result.success, true);
        if (result.success) {
          assert.equal(result.data.password, input.password);
        }
      }
    });

    it('rejects passwords without letters, without digits, or outside 8-64 characters', () => {
      // Arrange
      const invalidInputs: unknown[] = [
        {},
        { password: '' },
        { password: 'abc1234' }, // 7 chars
        { password: `${'a'.repeat(64)}1` }, // 65 chars
        { password: '12345678' }, // digits only
        { password: 'abcdefgh' }, // letters only
        { password: '!@#$1234' }, // no letter
        { password: '!@#$abcd' }, // no digit
        { password: 12345678 },
      ];

      // Act
      const results = invalidInputs.map((input) => enrollmentPasswordSchema.safeParse(input));

      // Assert
      for (const result of results) {
        assert.equal(result.success, false);
      }
    });
  });

  describe('enrollmentOccupationSchema', () => {
    it('accepts and trims valid uppercase occupation codes', () => {
      // Arrange
      const inputs = [
        { occupationCode: '  SOFTWARE_IT_SPECIALIST  ' },
        { occupationCode: 'ENGINEER' },
        { occupationCode: 'OTHER' },
      ];

      // Act
      const results = inputs.map((input) => enrollmentOccupationSchema.safeParse(input));

      // Assert
      assert.equal(results[0].success, true);
      if (results[0].success) {
        assert.equal(results[0].data.occupationCode, 'SOFTWARE_IT_SPECIALIST');
      }
      assert.equal(results[1].success, true);
      if (results[1].success) assert.equal(results[1].data.occupationCode, 'ENGINEER');
      assert.equal(results[2].success, true);
    });

    it('rejects free-text Persian titles, lowercase codes, wrong lengths, or missing values', () => {
      // Arrange
      const invalidInputs: unknown[] = [
        {},
        { occupation: 'مهندس' },
        { occupationCode: '' },
        { occupationCode: '   ' },
        { occupationCode: 'A' },
        { occupationCode: 'engineer' },
        { occupationCode: 'مهندس نرم‌افزار' },
        { occupationCode: 'A'.repeat(65) },
        { occupationCode: 42 },
      ];

      // Act
      const results = invalidInputs.map((input) => enrollmentOccupationSchema.safeParse(input));

      // Assert
      for (const result of results) {
        assert.equal(result.success, false);
      }
    });
  });
});
