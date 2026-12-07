import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildEnrollmentChallengeCooldownKey,
  buildEnrollmentChallengeHourlyKey,
  buildEnrollmentChallengeKey,
  buildEnrollmentVerifyHourlyKey,
  buildEnrollmentVerifyMissingKey,
  DUMMY_ENROLLMENT_OTP_HASH,
  ENROLLMENT_CHALLENGE_COOLDOWN_KEY_PREFIX,
  ENROLLMENT_CHALLENGE_HOURLY_KEY_PREFIX,
  ENROLLMENT_CHALLENGE_KEY_PREFIX,
  ENROLLMENT_VERIFY_HOURLY_KEY_PREFIX,
  ENROLLMENT_VERIFY_MISSING_KEY_PREFIX,
  hashEnrollmentOtp,
  verifyEnrollmentOtp,
} from './enrollment-challenge.crypto';

const TEST_SECRET = 'bluebank-unit-test-enrollment-secret-32chars!';
const OTHER_SECRET = 'bluebank-other-unit-test-enrollment-secret-32!';

describe('enrollment-challenge.crypto', () => {
  it('derives deterministic HMAC-SHA256 Redis keys without exposing the phone number', () => {
    // Arrange
    const phone = '09123456789';
    const otherPhone = '09120000000';

    // Act
    const key1 = buildEnrollmentChallengeKey(phone, TEST_SECRET);
    const key2 = buildEnrollmentChallengeKey(phone, TEST_SECRET);
    const otherKey = buildEnrollmentChallengeKey(otherPhone, TEST_SECRET);
    const rotatedSecretKey = buildEnrollmentChallengeKey(phone, OTHER_SECRET);

    // Assert
    assert.equal(key1, key2);
    assert.ok(key1.startsWith(ENROLLMENT_CHALLENGE_KEY_PREFIX));
    assert.match(key1, /^enrollments:challenge:[0-9a-f]{64}$/);
    assert.equal(key1.includes(phone), false);
    assert.equal(key1.includes('9123456789'), false);
    assert.notEqual(key1, otherKey);
    assert.notEqual(key1, rotatedSecretKey);
  });

  it('derives domain-separated HMAC-SHA256 cooldown keys distinct from challenge keys', () => {
    // Arrange
    const phone = '09123456789';

    // Act
    const challengeKey = buildEnrollmentChallengeKey(phone, TEST_SECRET);
    const cooldownKey = buildEnrollmentChallengeCooldownKey(phone, TEST_SECRET);
    const cooldownKeyAgain = buildEnrollmentChallengeCooldownKey(phone, TEST_SECRET);
    const rotatedSecretCooldownKey = buildEnrollmentChallengeCooldownKey(phone, OTHER_SECRET);

    // Assert
    assert.equal(cooldownKey, cooldownKeyAgain);
    assert.ok(cooldownKey.startsWith(ENROLLMENT_CHALLENGE_COOLDOWN_KEY_PREFIX));
    assert.match(cooldownKey, /^enrollments:challenge:cooldown:[0-9a-f]{64}$/);
    assert.equal(cooldownKey.includes(phone), false);
    assert.equal(cooldownKey.includes('9123456789'), false);
    assert.notEqual(
      cooldownKey.slice(ENROLLMENT_CHALLENGE_COOLDOWN_KEY_PREFIX.length),
      challengeKey.slice(ENROLLMENT_CHALLENGE_KEY_PREFIX.length),
    );
    assert.notEqual(cooldownKey, rotatedSecretCooldownKey);
  });

  it('derives domain-separated HMAC-SHA256 hourly limit keys distinct from challenge and cooldown keys', () => {
    // Arrange
    const phone = '09123456789';

    // Act
    const challengeKey = buildEnrollmentChallengeKey(phone, TEST_SECRET);
    const cooldownKey = buildEnrollmentChallengeCooldownKey(phone, TEST_SECRET);
    const hourlyKey = buildEnrollmentChallengeHourlyKey(phone, TEST_SECRET);
    const hourlyKeyAgain = buildEnrollmentChallengeHourlyKey(phone, TEST_SECRET);
    const rotatedSecretHourlyKey = buildEnrollmentChallengeHourlyKey(phone, OTHER_SECRET);

    // Assert
    assert.equal(hourlyKey, hourlyKeyAgain);
    assert.ok(hourlyKey.startsWith(ENROLLMENT_CHALLENGE_HOURLY_KEY_PREFIX));
    assert.match(hourlyKey, /^enrollments:challenge:hourly:[0-9a-f]{64}$/);
    assert.equal(hourlyKey.includes(phone), false);
    assert.equal(hourlyKey.includes('9123456789'), false);
    assert.notEqual(
      hourlyKey.slice(ENROLLMENT_CHALLENGE_HOURLY_KEY_PREFIX.length),
      challengeKey.slice(ENROLLMENT_CHALLENGE_KEY_PREFIX.length),
    );
    assert.notEqual(
      hourlyKey.slice(ENROLLMENT_CHALLENGE_HOURLY_KEY_PREFIX.length),
      cooldownKey.slice(ENROLLMENT_CHALLENGE_COOLDOWN_KEY_PREFIX.length),
    );
    assert.notEqual(hourlyKey, rotatedSecretHourlyKey);
  });

  it('derives domain-separated HMAC-SHA256 verify hourly and missing keys distinct from all other enrollment keys', () => {
    // Arrange
    const phone = '09123456789';

    // Act
    const challengeKey = buildEnrollmentChallengeKey(phone, TEST_SECRET);
    const cooldownKey = buildEnrollmentChallengeCooldownKey(phone, TEST_SECRET);
    const challengeHourlyKey = buildEnrollmentChallengeHourlyKey(phone, TEST_SECRET);
    const verifyHourlyKey = buildEnrollmentVerifyHourlyKey(phone, TEST_SECRET);
    const verifyMissingKey = buildEnrollmentVerifyMissingKey(phone, TEST_SECRET);
    const rotatedSecretVerifyHourlyKey = buildEnrollmentVerifyHourlyKey(phone, OTHER_SECRET);

    // Assert
    assert.ok(verifyHourlyKey.startsWith(ENROLLMENT_VERIFY_HOURLY_KEY_PREFIX));
    assert.match(verifyHourlyKey, /^enrollments:verify:hourly:[0-9a-f]{64}$/);
    assert.ok(verifyMissingKey.startsWith(ENROLLMENT_VERIFY_MISSING_KEY_PREFIX));
    assert.match(verifyMissingKey, /^enrollments:verify:missing:[0-9a-f]{64}$/);
    assert.equal(verifyHourlyKey.includes(phone), false);
    assert.equal(verifyMissingKey.includes(phone), false);

    const digests = [
      challengeKey.slice(ENROLLMENT_CHALLENGE_KEY_PREFIX.length),
      cooldownKey.slice(ENROLLMENT_CHALLENGE_COOLDOWN_KEY_PREFIX.length),
      challengeHourlyKey.slice(ENROLLMENT_CHALLENGE_HOURLY_KEY_PREFIX.length),
      verifyHourlyKey.slice(ENROLLMENT_VERIFY_HOURLY_KEY_PREFIX.length),
      verifyMissingKey.slice(ENROLLMENT_VERIFY_MISSING_KEY_PREFIX.length),
    ];
    assert.equal(new Set(digests).size, 5);
    assert.notEqual(verifyHourlyKey, rotatedSecretVerifyHourlyKey);
  });

  it('hashes OTP with Node.js native Argon2id, random salt, pepper, and key association', async () => {
    // Arrange
    const phoneKey = buildEnrollmentChallengeKey('09123456789', TEST_SECRET);
    const otherPhoneKey = buildEnrollmentChallengeKey('09351112233', TEST_SECRET);
    const otp = '482910';

    // Act
    const hash1 = await hashEnrollmentOtp(otp, phoneKey, TEST_SECRET);
    const hash2 = await hashEnrollmentOtp(otp, phoneKey, TEST_SECRET);
    const validFirst = await verifyEnrollmentOtp(otp, hash1, phoneKey, TEST_SECRET);
    const validSecond = await verifyEnrollmentOtp(otp, hash2, phoneKey, TEST_SECRET);
    const wrongOtp = await verifyEnrollmentOtp('111111', hash1, phoneKey, TEST_SECRET);
    const wrongPhoneKey = await verifyEnrollmentOtp(otp, hash1, otherPhoneKey, TEST_SECRET);
    const wrongSecret = await verifyEnrollmentOtp(otp, hash1, phoneKey, OTHER_SECRET);

    // Assert
    assert.match(hash1, /^\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+/]+\$[A-Za-z0-9+/]+$/);
    assert.notEqual(hash1, hash2);
    assert.equal(hash1.includes(otp), false);
    assert.equal(validFirst, true);
    assert.equal(validSecond, true);
    assert.equal(wrongOtp, false);
    assert.equal(wrongPhoneKey, false);
    assert.equal(wrongSecret, false);
  });

  it('rejects malformed, tampered, or out-of-bounds Argon2id PHC strings safely', async () => {
    // Arrange
    const phoneKey = buildEnrollmentChallengeKey('09123456789', TEST_SECRET);
    const malformedHashes = [
      '',
      '482910',
      '$argon2i$v=19$m=19456,t=2,p=1$aaaaaaaaaaaaaaaaaaaaaa$aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      '$argon2id$v=18$m=19456,t=2,p=1$aaaaaaaaaaaaaaaaaaaaaa$aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      '$argon2id$v=19$m=999999999,t=2,p=1$aaaaaaaaaaaaaaaaaaaaaa$aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      '$argon2id$v=19$m=19456,t=2,p=1$short$aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      '$argon2id$v=19$m=19456,t=2,p=1$invalid!base64$aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    ];

    // Act
    const results = await Promise.all(
      malformedHashes.map((candidate) =>
        verifyEnrollmentOtp('482910', candidate, phoneKey, TEST_SECRET),
      ),
    );

    // Assert
    for (const result of results) {
      assert.equal(result, false);
    }
  });

  it('provides a valid dummy Argon2id PHC hash for constant-time missing-challenge checks', async () => {
    // Arrange
    const phoneKey = buildEnrollmentChallengeKey('09123456789', TEST_SECRET);

    // Act
    const verified = await verifyEnrollmentOtp(
      '482910',
      DUMMY_ENROLLMENT_OTP_HASH,
      phoneKey,
      TEST_SECRET,
    );

    // Assert
    assert.match(
      DUMMY_ENROLLMENT_OTP_HASH,
      /^\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+/]+\$[A-Za-z0-9+/]+$/,
    );
    assert.equal(verified, false);
  });
});
