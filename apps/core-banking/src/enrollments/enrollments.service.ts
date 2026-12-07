import { randomInt, randomUUID } from 'node:crypto';
import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { AppException } from '../common/exceptions/app.exception';
import { RedisService } from '../common/redis/redis.service';
import { AppConfigService } from '../config/app-config.service';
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

const OTP_MIN = 100_000;
const OTP_MAX = 1_000_000;

export const ENROLLMENT_CHALLENGE_TTL_SECONDS = 120;
export const ENROLLMENT_CHALLENGE_COOLDOWN_TTL_SECONDS = 60;
export const ENROLLMENT_CHALLENGE_HOURLY_LIMIT = 5;
export const ENROLLMENT_CHALLENGE_HOURLY_TTL_SECONDS = 3600;
export const ENROLLMENT_VERIFY_HOURLY_LIMIT = 5;
export const ENROLLMENT_VERIFY_HOURLY_TTL_SECONDS = 3600;
export const ENROLLMENT_VERIFY_MISSING_LIMIT = 5;
export const ENROLLMENT_VERIFY_MISSING_TTL_SECONDS = 300;
export {
  ENROLLMENT_CHALLENGE_COOLDOWN_KEY_PREFIX,
  ENROLLMENT_CHALLENGE_HOURLY_KEY_PREFIX,
  ENROLLMENT_CHALLENGE_KEY_PREFIX,
  ENROLLMENT_VERIFY_HOURLY_KEY_PREFIX,
  ENROLLMENT_VERIFY_MISSING_KEY_PREFIX,
};

type ChallengeQuotaResult = 'OK' | 'COOLDOWN' | 'HOURLY_LIMIT' | 'VERIFY_LOCKED';
type VerifyPrepareStatus = 'OK' | 'MISSING' | 'LOCKED' | 'MISSING_LOCKED';
type VerifyPrepareResult = [status: VerifyPrepareStatus, storedHash: string];

const ACQUIRE_CHALLENGE_QUOTA_LUA = `
local cooldownKey = KEYS[1]
local hourlyKey = KEYS[2]
local verifyHourlyKey = KEYS[3]
local verifyMissingKey = KEYS[4]

local cooldownTtlSeconds = tonumber(ARGV[1])
local hourlyLimit = tonumber(ARGV[2])
local hourlyTtlSeconds = tonumber(ARGV[3])
local verifyHourlyLimit = tonumber(ARGV[4])
local verifyHourlyTtlSeconds = tonumber(ARGV[5])
local attemptMember = ARGV[6]

local cooldownPttl = redis.call('PTTL', cooldownKey)
if cooldownPttl > 0 then
  return 'COOLDOWN'
elseif cooldownPttl == -1 then
  redis.call('UNLINK', cooldownKey)
end

local t = redis.call('TIME')
local nowUs = tonumber(t[1]) * 1000000 + tonumber(t[2])

local verifyWindowStartUs = nowUs - (verifyHourlyTtlSeconds * 1000000)
redis.call('ZREMRANGEBYSCORE', verifyHourlyKey, '-inf', verifyWindowStartUs)
local verifyFailures = redis.call('ZCARD', verifyHourlyKey)

if verifyFailures >= verifyHourlyLimit then
  if redis.call('PTTL', verifyHourlyKey) == -1 then
    redis.call('EXPIRE', verifyHourlyKey, verifyHourlyTtlSeconds)
  end
  return 'VERIFY_LOCKED'
end

local windowStartUs = nowUs - (hourlyTtlSeconds * 1000000)
redis.call('ZREMRANGEBYSCORE', hourlyKey, '-inf', windowStartUs)
local currentCount = redis.call('ZCARD', hourlyKey)

if currentCount >= hourlyLimit then
  if redis.call('PTTL', hourlyKey) == -1 then
    redis.call('EXPIRE', hourlyKey, hourlyTtlSeconds)
  end
  return 'HOURLY_LIMIT'
end

redis.call('ZADD', hourlyKey, nowUs, attemptMember)
redis.call('EXPIRE', hourlyKey, hourlyTtlSeconds)
redis.call('SET', cooldownKey, '1', 'EX', cooldownTtlSeconds)
redis.call('UNLINK', verifyMissingKey)

return 'OK'
`;

const PREPARE_VERIFY_ATTEMPT_LUA = `
local challengeKey = KEYS[1]
local verifyHourlyKey = KEYS[2]
local verifyMissingKey = KEYS[3]

local verifyHourlyLimit = tonumber(ARGV[1])
local verifyHourlyTtlSeconds = tonumber(ARGV[2])
local verifyMissingLimit = tonumber(ARGV[3])
local verifyMissingTtlSeconds = tonumber(ARGV[4])
local attemptMember = ARGV[5]

local t = redis.call('TIME')
local nowUs = tonumber(t[1]) * 1000000 + tonumber(t[2])

local verifyWindowStartUs = nowUs - (verifyHourlyTtlSeconds * 1000000)
redis.call('ZREMRANGEBYSCORE', verifyHourlyKey, '-inf', verifyWindowStartUs)
local currentFailures = redis.call('ZCARD', verifyHourlyKey)

if currentFailures >= verifyHourlyLimit then
  redis.call('UNLINK', challengeKey)
  if redis.call('PTTL', verifyHourlyKey) == -1 then
    redis.call('EXPIRE', verifyHourlyKey, verifyHourlyTtlSeconds)
  end
  return { 'LOCKED', '' }
end

local storedHash = redis.call('GET', challengeKey)
if not storedHash then
  local missingWindowStartUs = nowUs - (verifyMissingTtlSeconds * 1000000)
  redis.call('ZREMRANGEBYSCORE', verifyMissingKey, '-inf', missingWindowStartUs)
  local missingProbes = redis.call('ZCARD', verifyMissingKey)

  if missingProbes >= verifyMissingLimit then
    if redis.call('PTTL', verifyMissingKey) == -1 then
      redis.call('EXPIRE', verifyMissingKey, verifyMissingTtlSeconds)
    end
    return { 'MISSING_LOCKED', '' }
  end

  redis.call('ZADD', verifyMissingKey, nowUs, attemptMember)
  redis.call('EXPIRE', verifyMissingKey, verifyMissingTtlSeconds)
  return { 'MISSING', '' }
end

redis.call('ZADD', verifyHourlyKey, nowUs, attemptMember)
redis.call('EXPIRE', verifyHourlyKey, verifyHourlyTtlSeconds)

return { 'OK', storedHash }
`;

const CONSUME_CHALLENGE_LUA = `
local challengeKey = KEYS[1]
local verifyHourlyKey = KEYS[2]
local verifyMissingKey = KEYS[3]
local expectedValue = ARGV[1]
local attemptMember = ARGV[2]

redis.call('ZREM', verifyHourlyKey, attemptMember)

if redis.call('GET', challengeKey) == expectedValue then
  redis.call('UNLINK', verifyMissingKey)
  return redis.call('UNLINK', challengeKey)
end

return 0
`;

const FINALIZE_VERIFY_FAILURE_LUA = `
local challengeKey = KEYS[1]
local verifyHourlyKey = KEYS[2]
local expectedValue = ARGV[1]
local verifyHourlyLimit = tonumber(ARGV[2])
local verifyHourlyTtlSeconds = tonumber(ARGV[3])

local t = redis.call('TIME')
local nowUs = tonumber(t[1]) * 1000000 + tonumber(t[2])
local verifyWindowStartUs = nowUs - (verifyHourlyTtlSeconds * 1000000)

redis.call('ZREMRANGEBYSCORE', verifyHourlyKey, '-inf', verifyWindowStartUs)
local currentFailures = redis.call('ZCARD', verifyHourlyKey)

if currentFailures > 0 then
  redis.call('EXPIRE', verifyHourlyKey, verifyHourlyTtlSeconds)
end

if currentFailures >= verifyHourlyLimit then
  if redis.call('GET', challengeKey) == expectedValue then
    redis.call('UNLINK', challengeKey)
  end
end

return currentFailures
`;

@Injectable()
export class EnrollmentsService {
  private readonly logger = new Logger(EnrollmentsService.name);

  constructor(
    private readonly redisService: RedisService,
    private readonly appConfigService: AppConfigService,
  ) {}

  async createChallenge(phoneNumber: string): Promise<void> {
    const secret = this.appConfigService.get('ENROLLMENT_CHALLENGE_SECRET');
    const cooldownKey = buildEnrollmentChallengeCooldownKey(phoneNumber, secret);
    const hourlyKey = buildEnrollmentChallengeHourlyKey(phoneNumber, secret);
    const verifyHourlyKey = buildEnrollmentVerifyHourlyKey(phoneNumber, secret);
    const verifyMissingKey = buildEnrollmentVerifyMissingKey(phoneNumber, secret);
    const attemptMember = randomUUID();

    const quotaResult = await this.redisService.eval<ChallengeQuotaResult>(
      ACQUIRE_CHALLENGE_QUOTA_LUA,
      [cooldownKey, hourlyKey, verifyHourlyKey, verifyMissingKey],
      [
        ENROLLMENT_CHALLENGE_COOLDOWN_TTL_SECONDS,
        ENROLLMENT_CHALLENGE_HOURLY_LIMIT,
        ENROLLMENT_CHALLENGE_HOURLY_TTL_SECONDS,
        ENROLLMENT_VERIFY_HOURLY_LIMIT,
        ENROLLMENT_VERIFY_HOURLY_TTL_SECONDS,
        attemptMember,
      ],
    );

    if (quotaResult === 'COOLDOWN') {
      throw new AppException(
        'CHALLENGE_COOLDOWN_ACTIVE',
        HttpStatus.TOO_MANY_REQUESTS,
        'کد تایید اخیراً برای این شماره ارسال شده است؛ لطفاً کمی بعد دوباره تلاش کنید',
      );
    }

    if (quotaResult === 'VERIFY_LOCKED') {
      throw new AppException(
        'OTP_VERIFY_ATTEMPTS_EXCEEDED',
        HttpStatus.TOO_MANY_REQUESTS,
        'به دلیل تعداد بالای تلاش‌های ناموفق تایید کد، امکان ارسال مجدد کد تا یک ساعت وجود ندارد',
      );
    }

    if (quotaResult === 'HOURLY_LIMIT') {
      throw new AppException(
        'CHALLENGE_HOURLY_LIMIT_EXCEEDED',
        HttpStatus.TOO_MANY_REQUESTS,
        'تعداد درخواست‌های کد تایید برای این شماره به سقف مجاز ساعتی رسیده است؛ لطفاً یک ساعت دیگر تلاش کنید',
      );
    }

    const key = buildEnrollmentChallengeKey(phoneNumber, secret);
    const otp = randomInt(OTP_MIN, OTP_MAX).toString();

    try {
      const otpHash = await hashEnrollmentOtp(otp, key, secret);
      await this.redisService.setString(key, otpHash, ENROLLMENT_CHALLENGE_TTL_SECONDS);
    } catch (error) {
      try {
        await Promise.all([
          this.redisService.del(cooldownKey),
          this.redisService.zrem(hourlyKey, attemptMember),
        ]);
      } catch (cleanupError) {
        this.logger.warn(
          `Failed to release enrollment quota reservation after challenge creation error: ${cleanupError instanceof Error ? cleanupError.message : String(cleanupError)}`,
        );
      }
      throw error;
    }

    if (this.appConfigService.get('NODE_ENV') === 'development') {
      this.logger.debug(`Enrollment OTP for ${phoneNumber}: ${otp}`);
    }
  }

  async verifyChallenge(phoneNumber: string, otp: string): Promise<void> {
    const secret = this.appConfigService.get('ENROLLMENT_CHALLENGE_SECRET');
    const key = buildEnrollmentChallengeKey(phoneNumber, secret);
    const verifyHourlyKey = buildEnrollmentVerifyHourlyKey(phoneNumber, secret);
    const verifyMissingKey = buildEnrollmentVerifyMissingKey(phoneNumber, secret);
    const attemptMember = randomUUID();

    const [prepareStatus, storedHash] = await this.redisService.eval<VerifyPrepareResult>(
      PREPARE_VERIFY_ATTEMPT_LUA,
      [key, verifyHourlyKey, verifyMissingKey],
      [
        ENROLLMENT_VERIFY_HOURLY_LIMIT,
        ENROLLMENT_VERIFY_HOURLY_TTL_SECONDS,
        ENROLLMENT_VERIFY_MISSING_LIMIT,
        ENROLLMENT_VERIFY_MISSING_TTL_SECONDS,
        attemptMember,
      ],
    );

    if (prepareStatus === 'LOCKED' || prepareStatus === 'MISSING_LOCKED') {
      throw new AppException(
        'OTP_VERIFY_ATTEMPTS_EXCEEDED',
        HttpStatus.TOO_MANY_REQUESTS,
        'تعداد تلاش‌های ناموفق برای تایید کد بیش از حد مجاز بوده است؛ لطفاً کمی بعد دوباره تلاش کنید',
      );
    }

    const candidateHash = prepareStatus === 'OK' ? storedHash : DUMMY_ENROLLMENT_OTP_HASH;
    let isOtpValid: boolean;

    try {
      isOtpValid = await verifyEnrollmentOtp(otp, candidateHash, key, secret);
    } catch (error) {
      const targetKey = prepareStatus === 'OK' ? verifyHourlyKey : verifyMissingKey;
      try {
        await this.redisService.zrem(targetKey, attemptMember);
      } catch (cleanupError) {
        this.logger.warn(
          `Failed to release verify attempt reservation after OTP check error: ${cleanupError instanceof Error ? cleanupError.message : String(cleanupError)}`,
        );
      }
      throw error;
    }

    if (prepareStatus === 'OK' && isOtpValid) {
      const consumed = await this.redisService.eval<number>(
        CONSUME_CHALLENGE_LUA,
        [key, verifyHourlyKey, verifyMissingKey],
        [storedHash, attemptMember],
      );
      if (Number(consumed) === 1) {
        return;
      }
    } else if (prepareStatus === 'OK') {
      await this.redisService.eval<number>(
        FINALIZE_VERIFY_FAILURE_LUA,
        [key, verifyHourlyKey],
        [storedHash, ENROLLMENT_VERIFY_HOURLY_LIMIT, ENROLLMENT_VERIFY_HOURLY_TTL_SECONDS],
      );
    }

    throw new AppException(
      'INVALID_OR_EXPIRED_OTP',
      HttpStatus.UNPROCESSABLE_ENTITY,
      'کد وارد شده صحیح نیست یا منقضی شده است',
    );
  }
}
