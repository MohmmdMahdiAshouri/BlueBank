import {
  ACQUIRE_OTP_CHALLENGE_QUOTA_LUA,
  acquireOtpChallengeQuota,
  CONSUME_OTP_CHALLENGE_LUA,
  consumeOtpChallenge,
  FINALIZE_OTP_VERIFY_FAILURE_LUA,
  finalizeOtpVerifyFailure,
  type OtpChallengePolicy,
  type OtpChallengeQuotaResult,
  type OtpVerifyPrepareResult,
  type OtpVerifyPrepareStatus,
  PREPARE_OTP_VERIFY_ATTEMPT_LUA,
  prepareOtpVerifyAttempt,
  RESTORE_OTP_CHALLENGE_LUA,
  restoreOtpChallenge,
} from '../../common/otp/otp-challenge.redis-scripts';
import type { RedisService } from '../../common/redis/redis.service';

export const ENROLLMENT_CHALLENGE_TTL_SECONDS = 120;
export const ENROLLMENT_CHALLENGE_COOLDOWN_TTL_SECONDS = 60;
export const ENROLLMENT_CHALLENGE_HOURLY_LIMIT = 5;
export const ENROLLMENT_CHALLENGE_HOURLY_TTL_SECONDS = 3600;
export const ENROLLMENT_VERIFY_HOURLY_LIMIT = 5;
export const ENROLLMENT_VERIFY_HOURLY_TTL_SECONDS = 3600;
export const ENROLLMENT_VERIFY_MISSING_LIMIT = 5;
export const ENROLLMENT_VERIFY_MISSING_TTL_SECONDS = 300;
export const ENROLLMENT_VERIFY_INFLIGHT_TTL_SECONDS = 30;

export const ENROLLMENT_OTP_POLICY: OtpChallengePolicy = {
  cooldownTtlSeconds: ENROLLMENT_CHALLENGE_COOLDOWN_TTL_SECONDS,
  hourlyLimit: ENROLLMENT_CHALLENGE_HOURLY_LIMIT,
  hourlyTtlSeconds: ENROLLMENT_CHALLENGE_HOURLY_TTL_SECONDS,
  verifyHourlyLimit: ENROLLMENT_VERIFY_HOURLY_LIMIT,
  verifyHourlyTtlSeconds: ENROLLMENT_VERIFY_HOURLY_TTL_SECONDS,
  verifyMissingLimit: ENROLLMENT_VERIFY_MISSING_LIMIT,
  verifyMissingTtlSeconds: ENROLLMENT_VERIFY_MISSING_TTL_SECONDS,
  verifyInflightTtlSeconds: ENROLLMENT_VERIFY_INFLIGHT_TTL_SECONDS,
};

export type ChallengeQuotaResult = OtpChallengeQuotaResult;
export type VerifyPrepareStatus = OtpVerifyPrepareStatus;
export type VerifyPrepareResult = OtpVerifyPrepareResult;

export const ACQUIRE_CHALLENGE_QUOTA_LUA = ACQUIRE_OTP_CHALLENGE_QUOTA_LUA;
export const PREPARE_VERIFY_ATTEMPT_LUA = PREPARE_OTP_VERIFY_ATTEMPT_LUA;
export const CONSUME_CHALLENGE_LUA = CONSUME_OTP_CHALLENGE_LUA;
export const FINALIZE_VERIFY_FAILURE_LUA = FINALIZE_OTP_VERIFY_FAILURE_LUA;
export const RESTORE_CHALLENGE_LUA = RESTORE_OTP_CHALLENGE_LUA;

export function acquireChallengeQuota(
  redisService: RedisService,
  keys: {
    cooldownKey: string;
    hourlyKey: string;
    verifyHourlyKey: string;
    verifyMissingKey: string;
  },
  attemptMember: string,
): Promise<ChallengeQuotaResult> {
  return acquireOtpChallengeQuota(redisService, keys, attemptMember, ENROLLMENT_OTP_POLICY);
}

export function prepareVerifyAttempt(
  redisService: RedisService,
  keys: {
    challengeKey: string;
    verifyHourlyKey: string;
    verifyMissingKey: string;
    verifyInflightKey: string;
  },
  attemptMember: string,
): Promise<VerifyPrepareResult> {
  return prepareOtpVerifyAttempt(redisService, keys, attemptMember, ENROLLMENT_OTP_POLICY);
}

export function consumeEnrollmentChallenge(
  redisService: RedisService,
  keys: {
    challengeKey: string;
    verifyHourlyKey: string;
    verifyMissingKey: string;
    verifyInflightKey: string;
  },
  storedHash: string,
  attemptMember: string,
): Promise<number> {
  return consumeOtpChallenge(redisService, keys, storedHash, attemptMember);
}

export function finalizeVerifyFailure(
  redisService: RedisService,
  keys: {
    challengeKey: string;
    verifyHourlyKey: string;
    verifyInflightKey: string;
  },
  storedHash: string,
  attemptMember: string,
): Promise<number> {
  return finalizeOtpVerifyFailure(
    redisService,
    keys,
    storedHash,
    attemptMember,
    ENROLLMENT_OTP_POLICY,
  );
}

export function restoreEnrollmentChallenge(
  redisService: RedisService,
  keys: { challengeKey: string },
  storedHash: string,
  ttlMs: number,
): Promise<number> {
  return restoreOtpChallenge(redisService, keys, storedHash, ttlMs);
}
