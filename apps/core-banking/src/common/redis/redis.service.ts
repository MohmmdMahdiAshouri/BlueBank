import { Injectable } from '@nestjs/common';
import Redis from 'ioredis';
import { InjectRedis } from './redis.constants';

const SCAN_BATCH_SIZE = 100;
const COMPARE_AND_UNLINK_SCRIPT = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('UNLINK', KEYS[1])
end
return 0
`;
const GET_AND_UNLINK_SCRIPT = `
local val = redis.call('GET', KEYS[1])
if val then
  redis.call('UNLINK', KEYS[1])
  return val
end
return nil
`;

function assertPositiveIntegerTtl(ttlSeconds: number): void {
  if (!Number.isInteger(ttlSeconds) || ttlSeconds <= 0) {
    throw new RangeError(`Redis TTL must be a positive integer (received: ${ttlSeconds})`);
  }
}

@Injectable()
export class RedisService {
  constructor(@InjectRedis() private readonly client: Redis) {}

  getClient(): Redis {
    return this.client;
  }

  async getString(key: string): Promise<string | null> {
    return this.client.get(key);
  }

  async getDelString(key: string): Promise<string | null> {
    const result = await this.client.eval(GET_AND_UNLINK_SCRIPT, 1, key);
    return typeof result === 'string' ? result : null;
  }

  async setString(key: string, value: string, ttlSeconds?: number): Promise<void> {
    if (typeof value !== 'string') {
      throw new TypeError(`Value for Redis string key "${key}" must be a string`);
    }

    if (ttlSeconds !== undefined) {
      assertPositiveIntegerTtl(ttlSeconds);
      await this.client.set(key, value, 'EX', ttlSeconds);
      return;
    }

    await this.client.set(key, value);
  }

  async get<T>(key: string): Promise<T | null> {
    const raw = await this.client.get(key);
    if (raw === null) {
      return null;
    }

    return JSON.parse(raw) as T;
  }

  async set(key: string, value: unknown, ttlSeconds?: number): Promise<void> {
    if (value === undefined) {
      throw new TypeError(`Cannot serialize undefined value for Redis key "${key}"`);
    }

    const serialized = JSON.stringify(value);
    if (serialized === undefined) {
      throw new TypeError(`Value for Redis key "${key}" is not JSON-serializable`);
    }

    if (ttlSeconds !== undefined) {
      assertPositiveIntegerTtl(ttlSeconds);
      await this.client.set(key, serialized, 'EX', ttlSeconds);
      return;
    }

    await this.client.set(key, serialized);
  }

  async del(...keys: string[]): Promise<number> {
    if (!keys.length) {
      return 0;
    }

    return this.client.unlink(...keys);
  }

  async delByPattern(pattern: string): Promise<number> {
    if (!pattern) {
      return 0;
    }

    const keyPrefix = this.client.options?.keyPrefix ?? '';
    const match = keyPrefix ? `${keyPrefix}${pattern}` : pattern;
    const stream = this.client.scanStream({ match, count: SCAN_BATCH_SIZE });
    let deletedCount = 0;

    try {
      for await (const keys of stream as AsyncIterable<string[]>) {
        if (!keys.length) {
          continue;
        }

        const keysToUnlink = keyPrefix
          ? keys.map((key) => (key.startsWith(keyPrefix) ? key.slice(keyPrefix.length) : key))
          : keys;

        const pipeline = this.client.pipeline();
        pipeline.unlink(keysToUnlink);
        const results = await pipeline.exec();

        for (const [error, unlinked] of results ?? []) {
          if (error) {
            throw error;
          }

          if (typeof unlinked === 'number') {
            deletedCount += unlinked;
          }
        }
      }
    } finally {
      if (typeof stream.close === 'function') {
        stream.close();
      }
    }

    return deletedCount;
  }

  async exists(key: string): Promise<boolean> {
    const count = await this.client.exists(key);
    return count > 0;
  }

  async setNx(key: string, value: string | number, ttlSeconds: number): Promise<boolean> {
    assertPositiveIntegerTtl(ttlSeconds);
    const result = await this.client.set(key, value, 'EX', ttlSeconds, 'NX');
    return result === 'OK';
  }

  async unlinkIfEquals(key: string, expectedValue: string): Promise<boolean> {
    if (typeof expectedValue !== 'string') {
      throw new TypeError(`Expected value for Redis key "${key}" must be a string`);
    }

    const result = await this.client.eval(COMPARE_AND_UNLINK_SCRIPT, 1, key, expectedValue);
    return Number(result) === 1;
  }

  async eval<T = unknown>(
    script: string,
    keys: readonly string[],
    args: readonly (string | number)[] = [],
  ): Promise<T> {
    return (await this.client.eval(script, keys.length, ...keys, ...args)) as T;
  }

  async zrem(key: string, ...members: string[]): Promise<number> {
    if (!members.length) {
      return 0;
    }

    return this.client.zrem(key, ...members);
  }
}
