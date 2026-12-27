import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  createBirthDateSchema,
  fullNameSchema,
  jobSchema,
  nationalIdSchema,
  otpSchema,
  passwordSchema,
  phoneSchema,
  referralSchema,
  usernameSchema,
} from './enrollment-schemas.ts';

describe('enrollment schemas', () => {
  describe('phoneSchema', () => {
    it('accepts valid Iranian mobile formats (+98, 0098, 98, Persian digits) and normalizes to 09...', () => {
      // Arrange
      const inputs = ['۰۹۱۲۳۴۵۶۷۸۹', '+98 912 345 6789', '00989123456789', '989123456789'];

      // Act
      const results = inputs.map((phone) => phoneSchema.safeParse({ phone }));

      // Assert
      for (const result of results) {
        assert.equal(result.success, true);
        if (result.success) {
          assert.equal(result.data.phone, '09123456789');
        }
      }
    });

    it('rejects an incomplete or invalid phone number', () => {
      // Arrange
      const input = { phone: '0999123' };

      // Act
      const result = phoneSchema.safeParse(input);

      // Assert
      assert.equal(result.success, false);
      if (!result.success) {
        assert.equal(result.error.issues[0]?.message, 'شماره تلفن همراه معتبر نیست.');
      }
    });
  });

  describe('otpSchema', () => {
    it('normalizes Persian digits and accepts a 6-digit OTP', () => {
      // Arrange
      const input = { code: '۱۲۳۴۵۶' };

      // Act
      const result = otpSchema.safeParse(input);

      // Assert
      assert.equal(result.success, true);
      if (result.success) {
        assert.equal(result.data.code, '123456');
      }
    });

    it('rejects codes shorter than 6 digits', () => {
      // Arrange
      const input = { code: '123' };

      // Act
      const result = otpSchema.safeParse(input);

      // Assert
      assert.equal(result.success, false);
    });
  });

  describe('nationalIdSchema', () => {
    it('accepts a valid Iranian national ID', () => {
      // Arrange
      const input = { nationalId: '1234567891' };

      // Act
      const result = nationalIdSchema.safeParse(input);

      // Assert
      assert.equal(result.success, true);
      if (result.success) {
        assert.equal(result.data.nationalId, '1234567891');
      }
    });

    it('rejects a national ID with an invalid checksum', () => {
      // Arrange
      const input = { nationalId: '1234567890' };

      // Act
      const result = nationalIdSchema.safeParse(input);

      // Assert
      assert.equal(result.success, false);
      if (!result.success) {
        assert.equal(result.error.issues[0]?.message, 'کد ملی معتبر نیست.');
      }
    });
  });

  describe('fullNameSchema', () => {
    it('accepts Persian firstName and lastName, normalizes Arabic ي/ك, and supports valid ZWNJ', () => {
      // Arrange
      const input = { firstName: '  علي‌رضا  ', lastName: 'كريمي' };

      // Act
      const result = fullNameSchema.safeParse(input);

      // Assert
      assert.equal(result.success, true);
      if (result.success) {
        assert.equal(result.data.firstName, 'علی\u200cرضا');
        assert.equal(result.data.lastName, 'کریمی');
      }
    });

    it('rejects Latin letters, too-short names, and invalid ZWNJ sequences', () => {
      // Arrange
      const cases = [
        { firstName: 'Zahra', lastName: 'محمدی' },
        { firstName: 'ز', lastName: 'محمدی' },
        { firstName: '\u200cزهرا', lastName: 'محمدی' },
        { firstName: 'زهرا', lastName: 'م \u200cحمدی' },
      ];

      // Act / Assert
      for (const input of cases) {
        assert.equal(fullNameSchema.safeParse(input).success, false);
      }
    });
  });

  describe('birthDateSchema', () => {
    it('accepts a Jalali date at least 18 years old', () => {
      // Arrange
      const schema = createBirthDateSchema(new Date('2026-04-01T12:00:00Z'));
      const input = { birthDate: '1380/01/01' };

      // Act
      const result = schema.safeParse(input);

      // Assert
      assert.equal(result.success, true);
    });

    it('rejects a user younger than 18 years old', () => {
      // Arrange
      const schema = createBirthDateSchema(new Date('2026-04-01T12:00:00Z'));
      const input = { birthDate: '1395/01/01' };

      // Act
      const result = schema.safeParse(input);

      // Assert
      assert.equal(result.success, false);
      if (!result.success) {
        assert.equal(result.error.issues[0]?.message, 'باید حداقل ۱۸ سال داشته باشید.');
      }
    });

    it('rejects an invalid calendar day such as 1380/12/30 in a non-leap year', () => {
      // Arrange
      const schema = createBirthDateSchema(new Date('2026-04-01T12:00:00Z'));
      const input = { birthDate: '1380/12/30' };

      // Act
      const result = schema.safeParse(input);

      // Assert
      assert.equal(result.success, false);
      if (!result.success) {
        assert.equal(result.error.issues[0]?.message, 'تاریخ تولد معتبر نیست.');
      }
    });
  });

  describe('referralSchema', () => {
    it('accepts an empty optional referral code', () => {
      // Arrange
      const input = { referralCode: '' };

      // Act
      const result = referralSchema.safeParse(input);

      // Assert
      assert.equal(result.success, true);
    });

    it('uppercases a valid referral code and rejects invalid characters or short/hyphenated codes', () => {
      // Arrange
      const validInput = { referralCode: 'blu7q2' };
      const shortInput = { referralCode: 'AB12' };
      const hyphenInput = { referralCode: 'BLUE-12' };
      const invalidInput = { referralCode: '@@' };

      // Act
      const validResult = referralSchema.safeParse(validInput);
      const shortResult = referralSchema.safeParse(shortInput);
      const hyphenResult = referralSchema.safeParse(hyphenInput);
      const invalidResult = referralSchema.safeParse(invalidInput);

      // Assert
      assert.equal(validResult.success, true);
      if (validResult.success) {
        assert.equal(validResult.data.referralCode, 'BLU7Q2');
      }
      assert.equal(shortResult.success, false);
      assert.equal(hyphenResult.success, false);
      assert.equal(invalidResult.success, false);
    });
  });

  describe('usernameSchema', () => {
    it('accepts a valid username (4-30 chars) and lowercases it', () => {
      // Arrange
      const input = { username: '  Zahra_1  ' };

      // Act
      const result = usernameSchema.safeParse(input);

      // Assert
      assert.equal(result.success, true);
      if (result.success) {
        assert.equal(result.data.username, 'zahra_1');
      }
    });

    it('rejects usernames shorter than 4 chars, starting with a digit, or containing dots', () => {
      // Arrange
      const shortInput = { username: 'abc' };
      const digitStartInput = { username: '1zahra' };
      const dotInput = { username: 'zahra.m' };

      // Act
      const shortResult = usernameSchema.safeParse(shortInput);
      const digitResult = usernameSchema.safeParse(digitStartInput);
      const dotResult = usernameSchema.safeParse(dotInput);

      // Assert
      assert.equal(shortResult.success, false);
      assert.equal(digitResult.success, false);
      assert.equal(dotResult.success, false);
    });
  });

  describe('passwordSchema', () => {
    it('accepts a password with 8-64 chars, at least one letter, and at least one digit without trimming', () => {
      // Arrange
      const lowerOnly = { password: 'blubank2026' };
      const padded = { password: '  pass12  ' };

      // Act
      const r1 = passwordSchema.safeParse(lowerOnly);
      const r2 = passwordSchema.safeParse(padded);

      // Assert
      assert.equal(r1.success, true);
      assert.equal(r2.success, true);
      if (r2.success) {
        assert.equal(r2.data.password, '  pass12  ');
      }
    });

    it('rejects passwords missing a letter, missing a digit, shorter than 8, or longer than 64 chars', () => {
      // Arrange
      const noDigit = { password: 'BlubankPassword' };
      const noLetter = { password: '12345678' };
      const tooShort = { password: 'Bb1' };
      const tooLong = { password: `a1${'x'.repeat(63)}` };

      // Act
      const r1 = passwordSchema.safeParse(noDigit);
      const r2 = passwordSchema.safeParse(noLetter);
      const r3 = passwordSchema.safeParse(tooShort);
      const r4 = passwordSchema.safeParse(tooLong);

      // Assert
      assert.equal(r1.success, false);
      assert.equal(r2.success, false);
      assert.equal(r3.success, false);
      assert.equal(r4.success, false);
    });
  });

  describe('jobSchema', () => {
    it('requires a valid backend occupationCode', () => {
      // Arrange
      const emptyInput = { occupationCode: '' };
      const lowercaseInput = { occupationCode: 'engineer' };
      const validInput = { occupationCode: 'SOFTWARE_IT_SPECIALIST' };

      // Act
      const emptyResult = jobSchema.safeParse(emptyInput);
      const lowercaseResult = jobSchema.safeParse(lowercaseInput);
      const validResult = jobSchema.safeParse(validInput);

      // Assert
      assert.equal(emptyResult.success, false);
      assert.equal(lowercaseResult.success, false);
      assert.equal(validResult.success, true);
    });
  });
});
