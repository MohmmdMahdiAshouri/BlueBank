import { Logger } from '@nestjs/common';
import type { ThrottlerStorage } from '@nestjs/throttler';
import type Redis from 'ioredis';

type ThrottlerStorageRecord = Awaited<ReturnType<ThrottlerStorage['increment']>>;

const GCRA_RATE_LIMIT_LUA_SCRIPT = `
local key = KEYS[1]
local ttlMs = tonumber(ARGV[1])
local limit = tonumber(ARGV[2])
local blockDurationMs = tonumber(ARGV[3])

local timeParts = redis.call('TIME')
local nowUs = tonumber(timeParts[1]) * 1000000 + tonumber(timeParts[2])

if limit <= 0 then
  local resetSec = math.max(1, math.ceil((blockDurationMs > 0 and blockDurationMs or ttlMs) / 1000))
  return { 1, resetSec, 1, resetSec }
end

local raw = redis.call('GET', key)
local tat = nowUs
local blockedUntil = 0
if raw then
  local tatStr, blockStr = string.match(raw, '^(%d+):(%d+)$')
  if tatStr then
    tat = tonumber(tatStr)
    blockedUntil = tonumber(blockStr)
  end
end

if blockedUntil > nowUs then
  local remainingBlockUs = blockedUntil - nowUs
  local timeToBlockExpire = math.max(1, math.ceil(remainingBlockUs / 1000000))
  local resetAfterUs = math.max(remainingBlockUs, tat - nowUs)
  local timeToExpire = math.max(timeToBlockExpire, math.ceil(resetAfterUs / 1000000))
  return { limit + 1, timeToExpire, 1, timeToBlockExpire }
end

if tat < nowUs then
  tat = nowUs
end

local ttlUs = ttlMs * 1000
local emission = math.floor(ttlUs / limit)
if emission < 1 then
  emission = 1
end
local burstWindow = emission * limit

local newTat = tat + emission
local diff = newTat - nowUs

if diff > burstWindow then
  if blockDurationMs > 0 then
    local newBlockedUntil = nowUs + (blockDurationMs * 1000)
    local remainingTatMs = math.max(0, math.ceil((tat - nowUs) / 1000))
    local expireMs = math.max(1, blockDurationMs, remainingTatMs)
    redis.call('SET', key, string.format('%.0f:%.0f', tat, newBlockedUntil), 'PX', expireMs)
    local timeToBlockExpire = math.max(1, math.ceil(blockDurationMs / 1000))
    local timeToExpire = math.max(timeToBlockExpire, math.ceil(math.max(0, tat - nowUs) / 1000000))
    return { limit + 1, timeToExpire, 1, timeToBlockExpire }
  end

  local retryAfterUs = diff - burstWindow
  local resetAfterUs = tat - nowUs
  local timeToBlockExpire = math.max(1, math.ceil(retryAfterUs / 1000000))
  local timeToExpire = math.max(timeToBlockExpire, math.ceil(resetAfterUs / 1000000))
  return { limit + 1, timeToExpire, 1, timeToBlockExpire }
end

local ttlNewMs = math.max(1, math.ceil(diff / 1000))
redis.call('SET', key, string.format('%.0f:0', newTat), 'PX', ttlNewMs)

local totalHits = math.min(limit, math.max(1, math.ceil(diff / emission)))
local timeToExpire = math.max(1, math.ceil(diff / 1000000))

return { totalHits, timeToExpire, 0, 0 }
`;

export const THROTTLER_KEY_PREFIX = 'throttle';

function parseLuaNumber(value: unknown): number {
  if (typeof value === 'number') {
    if (Number.isFinite(value)) {
      return value;
    }
    throw new Error('Non-finite numeric value returned from Redis rate-limit Lua script');
  }

  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }

  throw new Error('Non-numeric values returned from Redis rate-limit Lua script');
}

function parseLuaRecord(rawResult: unknown): ThrottlerStorageRecord {
  if (!Array.isArray(rawResult) || rawResult.length !== 4) {
    throw new Error('Unexpected response from Redis rate-limit Lua script');
  }

  const totalHits = parseLuaNumber(rawResult[0]);
  const timeToExpire = parseLuaNumber(rawResult[1]);
  const isBlockedFlag = parseLuaNumber(rawResult[2]);
  const timeToBlockExpire = parseLuaNumber(rawResult[3]);

  return {
    totalHits,
    timeToExpire,
    isBlocked: isBlockedFlag === 1,
    timeToBlockExpire,
  };
}

export class RedisThrottlerStorage implements ThrottlerStorage {
  private readonly logger = new Logger(RedisThrottlerStorage.name);

  constructor(private readonly redisClient: Redis) {}

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottlerStorageRecord> {
    const ttlMs = Math.ceil(ttl);
    const maxHits = Math.floor(limit);
    const blockMs = Math.ceil(blockDuration);

    if (!Number.isFinite(ttlMs) || ttlMs <= 0) {
      throw new RangeError(`Throttle ttl must be a positive number of ms (received: ${ttl})`);
    }
    if (!Number.isFinite(maxHits) || maxHits < 0) {
      throw new RangeError(`Throttle limit must be a non-negative integer (received: ${limit})`);
    }
    if (!Number.isFinite(blockMs) || blockMs < 0) {
      throw new RangeError(
        `Throttle blockDuration must be a non-negative number of ms (received: ${blockDuration})`,
      );
    }

    const normalizedName = throttlerName || 'default';
    const redisKey = `${THROTTLER_KEY_PREFIX}:${normalizedName}:${key}`;

    try {
      const rawResult = await this.redisClient.eval(
        GCRA_RATE_LIMIT_LUA_SCRIPT,
        1,
        redisKey,
        ttlMs,
        maxHits,
        blockMs,
      );
      return parseLuaRecord(rawResult);
    } catch (error) {
      this.logger.error(
        `Redis rate-limit storage failed for throttler "${normalizedName}": ${error instanceof Error ? error.message : String(error)}`,
        error instanceof Error ? error.stack : undefined,
      );
      throw error;
    }
  }
}
