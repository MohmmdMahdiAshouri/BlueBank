import type { RedisService } from '../redis/redis.service';

export type OtpChallengeQuotaResult = 'OK' | 'COOLDOWN' | 'HOURLY_LIMIT' | 'VERIFY_LOCKED';
export type OtpVerifyPrepareStatus = 'OK' | 'MISSING' | 'LOCKED' | 'MISSING_LOCKED';
export type OtpVerifyPrepareResult = [status: OtpVerifyPrepareStatus, storedHash: string];

export interface OtpChallengePolicy {
  cooldownTtlSeconds: number;
  hourlyLimit: number;
  hourlyTtlSeconds: number;
  verifyHourlyLimit: number;
  verifyHourlyTtlSeconds: number;
  verifyMissingLimit: number;
  verifyMissingTtlSeconds: number;
  verifyInflightTtlSeconds: number;
}

export const ACQUIRE_OTP_CHALLENGE_QUOTA_LUA = `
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

export const PREPARE_OTP_VERIFY_ATTEMPT_LUA = `
local challengeKey = KEYS[1]
local verifyHourlyKey = KEYS[2]
local verifyMissingKey = KEYS[3]
local verifyInflightKey = KEYS[4]

local verifyHourlyLimit = tonumber(ARGV[1])
local verifyHourlyTtlSeconds = tonumber(ARGV[2])
local verifyMissingLimit = tonumber(ARGV[3])
local verifyMissingTtlSeconds = tonumber(ARGV[4])
local verifyInflightTtlSeconds = tonumber(ARGV[5])
local attemptMember = ARGV[6]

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

local inflightWindowStartUs = nowUs - (verifyInflightTtlSeconds * 1000000)
redis.call('ZREMRANGEBYSCORE', verifyInflightKey, '-inf', inflightWindowStartUs)
local inflightCount = redis.call('ZCARD', verifyInflightKey)

if (currentFailures + inflightCount) >= verifyHourlyLimit then
  if redis.call('PTTL', verifyInflightKey) == -1 then
    redis.call('EXPIRE', verifyInflightKey, verifyInflightTtlSeconds)
  end
  return { 'LOCKED', '' }
end

redis.call('ZADD', verifyInflightKey, nowUs, attemptMember)
redis.call('EXPIRE', verifyInflightKey, verifyInflightTtlSeconds)

return { 'OK', storedHash }
`;

export const CONSUME_OTP_CHALLENGE_LUA = `
local challengeKey = KEYS[1]
local verifyHourlyKey = KEYS[2]
local verifyMissingKey = KEYS[3]
local verifyInflightKey = KEYS[4]
local expectedValue = ARGV[1]
local attemptMember = ARGV[2]

redis.call('ZREM', verifyInflightKey, attemptMember)

if redis.call('GET', challengeKey) == expectedValue then
  local pttlMs = redis.call('PTTL', challengeKey)
  redis.call('UNLINK', verifyMissingKey)
  redis.call('UNLINK', challengeKey)
  if pttlMs > 0 then
    return pttlMs
  end
  return 1
end

return 0
`;

export const FINALIZE_OTP_VERIFY_FAILURE_LUA = `
local challengeKey = KEYS[1]
local verifyHourlyKey = KEYS[2]
local verifyInflightKey = KEYS[3]
local expectedValue = ARGV[1]
local verifyHourlyLimit = tonumber(ARGV[2])
local verifyHourlyTtlSeconds = tonumber(ARGV[3])
local attemptMember = ARGV[4]

redis.call('ZREM', verifyInflightKey, attemptMember)

local t = redis.call('TIME')
local nowUs = tonumber(t[1]) * 1000000 + tonumber(t[2])
local verifyWindowStartUs = nowUs - (verifyHourlyTtlSeconds * 1000000)

redis.call('ZREMRANGEBYSCORE', verifyHourlyKey, '-inf', verifyWindowStartUs)
redis.call('ZADD', verifyHourlyKey, nowUs, attemptMember)
redis.call('EXPIRE', verifyHourlyKey, verifyHourlyTtlSeconds)
local currentFailures = redis.call('ZCARD', verifyHourlyKey)

if currentFailures >= verifyHourlyLimit then
  if redis.call('GET', challengeKey) == expectedValue then
    redis.call('UNLINK', challengeKey)
  end
end

return currentFailures
`;

export const RESTORE_OTP_CHALLENGE_LUA = `
local challengeKey = KEYS[1]
local expectedValue = ARGV[1]
local ttlMs = tonumber(ARGV[2])

if not ttlMs or ttlMs <= 0 then
  return 0
end

local result = redis.call('SET', challengeKey, expectedValue, 'PX', ttlMs, 'NX')
if result then
  return 1
end

return 0
`;

export function acquireOtpChallengeQuota(
  redisService: RedisService,
  keys: {
    cooldownKey: string;
    hourlyKey: string;
    verifyHourlyKey: string;
    verifyMissingKey: string;
  },
  attemptMember: string,
  policy: OtpChallengePolicy,
): Promise<OtpChallengeQuotaResult> {
  return redisService.eval<OtpChallengeQuotaResult>(
    ACQUIRE_OTP_CHALLENGE_QUOTA_LUA,
    [keys.cooldownKey, keys.hourlyKey, keys.verifyHourlyKey, keys.verifyMissingKey],
    [
      policy.cooldownTtlSeconds,
      policy.hourlyLimit,
      policy.hourlyTtlSeconds,
      policy.verifyHourlyLimit,
      policy.verifyHourlyTtlSeconds,
      attemptMember,
    ],
  );
}

export function prepareOtpVerifyAttempt(
  redisService: RedisService,
  keys: {
    challengeKey: string;
    verifyHourlyKey: string;
    verifyMissingKey: string;
    verifyInflightKey: string;
  },
  attemptMember: string,
  policy: OtpChallengePolicy,
): Promise<OtpVerifyPrepareResult> {
  return redisService.eval<OtpVerifyPrepareResult>(
    PREPARE_OTP_VERIFY_ATTEMPT_LUA,
    [keys.challengeKey, keys.verifyHourlyKey, keys.verifyMissingKey, keys.verifyInflightKey],
    [
      policy.verifyHourlyLimit,
      policy.verifyHourlyTtlSeconds,
      policy.verifyMissingLimit,
      policy.verifyMissingTtlSeconds,
      policy.verifyInflightTtlSeconds,
      attemptMember,
    ],
  );
}

export function consumeOtpChallenge(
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
  return redisService.eval<number>(
    CONSUME_OTP_CHALLENGE_LUA,
    [keys.challengeKey, keys.verifyHourlyKey, keys.verifyMissingKey, keys.verifyInflightKey],
    [storedHash, attemptMember],
  );
}

export function finalizeOtpVerifyFailure(
  redisService: RedisService,
  keys: {
    challengeKey: string;
    verifyHourlyKey: string;
    verifyInflightKey: string;
  },
  storedHash: string,
  attemptMember: string,
  policy: OtpChallengePolicy,
): Promise<number> {
  return redisService.eval<number>(
    FINALIZE_OTP_VERIFY_FAILURE_LUA,
    [keys.challengeKey, keys.verifyHourlyKey, keys.verifyInflightKey],
    [storedHash, policy.verifyHourlyLimit, policy.verifyHourlyTtlSeconds, attemptMember],
  );
}

export function restoreOtpChallenge(
  redisService: RedisService,
  keys: { challengeKey: string },
  storedHash: string,
  ttlMs: number,
): Promise<number> {
  return redisService.eval<number>(
    RESTORE_OTP_CHALLENGE_LUA,
    [keys.challengeKey],
    [storedHash, Math.floor(ttlMs)],
  );
}
