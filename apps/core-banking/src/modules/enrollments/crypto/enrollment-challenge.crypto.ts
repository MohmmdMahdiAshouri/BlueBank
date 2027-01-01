import {
  buildHmacRedisKey,
  DUMMY_ARGON2ID_HASH,
  hashArgon2id,
  verifyArgon2id,
} from '../../../common/crypto/argon2id.crypto';

export const ENROLLMENT_CHALLENGE_KEY_PREFIX = 'enrollments:challenge:';
export const ENROLLMENT_CHALLENGE_COOLDOWN_KEY_PREFIX = 'enrollments:challenge:cooldown:';
export const ENROLLMENT_CHALLENGE_HOURLY_KEY_PREFIX = 'enrollments:challenge:hourly:';
export const ENROLLMENT_VERIFY_HOURLY_KEY_PREFIX = 'enrollments:verify:hourly:';
export const ENROLLMENT_VERIFY_MISSING_KEY_PREFIX = 'enrollments:verify:missing:';
export const ENROLLMENT_VERIFY_INFLIGHT_KEY_PREFIX = 'enrollments:verify:inflight:';
const PHONE_HMAC_DOMAIN = 'enrollments:challenge:phone:';
const COOLDOWN_HMAC_DOMAIN = 'enrollments:challenge:cooldown:phone:';
const HOURLY_HMAC_DOMAIN = 'enrollments:challenge:hourly:phone:';
const VERIFY_HOURLY_HMAC_DOMAIN = 'enrollments:verify:hourly:phone:';
const VERIFY_MISSING_HMAC_DOMAIN = 'enrollments:verify:missing:phone:';
const VERIFY_INFLIGHT_HMAC_DOMAIN = 'enrollments:verify:inflight:phone:';

export function buildEnrollmentChallengeKey(phoneNumber: string, secret: string): string {
  return buildHmacRedisKey(ENROLLMENT_CHALLENGE_KEY_PREFIX, PHONE_HMAC_DOMAIN, phoneNumber, secret);
}

export function buildEnrollmentChallengeCooldownKey(phoneNumber: string, secret: string): string {
  return buildHmacRedisKey(
    ENROLLMENT_CHALLENGE_COOLDOWN_KEY_PREFIX,
    COOLDOWN_HMAC_DOMAIN,
    phoneNumber,
    secret,
  );
}

export function buildEnrollmentChallengeHourlyKey(phoneNumber: string, secret: string): string {
  return buildHmacRedisKey(
    ENROLLMENT_CHALLENGE_HOURLY_KEY_PREFIX,
    HOURLY_HMAC_DOMAIN,
    phoneNumber,
    secret,
  );
}

export function buildEnrollmentVerifyHourlyKey(phoneNumber: string, secret: string): string {
  return buildHmacRedisKey(
    ENROLLMENT_VERIFY_HOURLY_KEY_PREFIX,
    VERIFY_HOURLY_HMAC_DOMAIN,
    phoneNumber,
    secret,
  );
}

export function buildEnrollmentVerifyMissingKey(phoneNumber: string, secret: string): string {
  return buildHmacRedisKey(
    ENROLLMENT_VERIFY_MISSING_KEY_PREFIX,
    VERIFY_MISSING_HMAC_DOMAIN,
    phoneNumber,
    secret,
  );
}

export function buildEnrollmentVerifyInflightKey(phoneNumber: string, secret: string): string {
  return buildHmacRedisKey(
    ENROLLMENT_VERIFY_INFLIGHT_KEY_PREFIX,
    VERIFY_INFLIGHT_HMAC_DOMAIN,
    phoneNumber,
    secret,
  );
}

export const DUMMY_ENROLLMENT_OTP_HASH = DUMMY_ARGON2ID_HASH;

export async function hashEnrollmentOtp(
  otp: string,
  challengeKey: string,
  secret: string,
): Promise<string> {
  return hashArgon2id(otp, challengeKey, secret);
}

export async function verifyEnrollmentOtp(
  otp: string,
  encodedHash: string,
  challengeKey: string,
  secret: string,
): Promise<boolean> {
  return verifyArgon2id(otp, encodedHash, challengeKey, secret);
}
