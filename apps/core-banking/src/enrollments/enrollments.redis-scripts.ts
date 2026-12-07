import type { RedisService } from '../common/redis/redis.service';

export const ENROLLMENT_CHALLENGE_TTL_SECONDS = 120;
export const ENROLLMENT_CHALLENGE_COOLDOWN_TTL_SECONDS = 60;
export const ENROLLMENT_CHALLENGE_HOURLY_LIMIT = 5;
export const ENROLLMENT_CHALLENGE_HOURLY_TTL_SECONDS = 3600;
export const ENROLLMENT_VERIFY_HOURLY_LIMIT = 5;
export const ENROLLMENT_VERIFY_HOURLY_TTL_SECONDS = 3600;
export const ENROLLMENT_VERIFY_MISSING_LIMIT = 5;
export const ENROLLMENT_VERIFY_MISSING_TTL_SECONDS = 300;

export type ChallengeQuotaResult = 'OK' | 'COOLDOWN' | 'HOURLY_LIMIT' | 'VERIFY_LOCKED';
export type VerifyPrepareStatus = 'OK' | 'MISSING' | 'LOCKED' | 'MISSING_LOCKED';
export type VerifyPrepareResult = [status: VerifyPrepareStatus, storedHash: string];

export const ACQUIRE_CHALLENGE_QUOTA_LUA = `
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

export const PREPARE_VERIFY_ATTEMPT_LUA = `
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

export const CONSUME_CHALLENGE_LUA = `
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

export const FINALIZE_VERIFY_FAILURE_LUA = `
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
  return redisService.eval<ChallengeQuotaResult>(
    ACQUIRE_CHALLENGE_QUOTA_LUA,
    [keys.cooldownKey, keys.hourlyKey, keys.verifyHourlyKey, keys.verifyMissingKey],
    [
      ENROLLMENT_CHALLENGE_COOLDOWN_TTL_SECONDS,
      ENROLLMENT_CHALLENGE_HOURLY_LIMIT,
      ENROLLMENT_CHALLENGE_HOURLY_TTL_SECONDS,
      ENROLLMENT_VERIFY_HOURLY_LIMIT,
      ENROLLMENT_VERIFY_HOURLY_TTL_SECONDS,
      attemptMember,
    ],
  );
}

export function prepareVerifyAttempt(
  redisService: RedisService,
  keys: {
    challengeKey: string;
    verifyHourlyKey: string;
    verifyMissingKey: string;
  },
  attemptMember: string,
): Promise<VerifyPrepareResult> {
  return redisService.eval<VerifyPrepareResult>(
    PREPARE_VERIFY_ATTEMPT_LUA,
    [keys.challengeKey, keys.verifyHourlyKey, keys.verifyMissingKey],
    [
      ENROLLMENT_VERIFY_HOURLY_LIMIT,
      ENROLLMENT_VERIFY_HOURLY_TTL_SECONDS,
      ENROLLMENT_VERIFY_MISSING_LIMIT,
      ENROLLMENT_VERIFY_MISSING_TTL_SECONDS,
      attemptMember,
    ],
  );
}

export function consumeEnrollmentChallenge(
  redisService: RedisService,
  keys: {
    challengeKey: string;
    verifyHourlyKey: string;
    verifyMissingKey: string;
  },
  storedHash: string,
  attemptMember: string,
): Promise<number> {
  return redisService.eval<number>(
    CONSUME_CHALLENGE_LUA,
    [keys.challengeKey, keys.verifyHourlyKey, keys.verifyMissingKey],
    [storedHash, attemptMember],
  );
}

export function finalizeVerifyFailure(
  redisService: RedisService,
  keys: {
    challengeKey: string;
    verifyHourlyKey: string;
  },
  storedHash: string,
): Promise<number> {
  return redisService.eval<number>(
    FINALIZE_VERIFY_FAILURE_LUA,
    [keys.challengeKey, keys.verifyHourlyKey],
    [storedHash, ENROLLMENT_VERIFY_HOURLY_LIMIT, ENROLLMENT_VERIFY_HOURLY_TTL_SECONDS],
  );
}
