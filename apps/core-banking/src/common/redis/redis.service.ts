import { Injectable } from '@nestjs/common';
import Redis from 'ioredis';
import { InjectRedis } from './redis.constants';

function assertPositiveIntegerTtl(ttlSeconds: number): void {
  if (!Number.isInteger(ttlSeconds) || ttlSeconds <= 0) {
    throw new RangeError(`Redis TTL must be a positive integer (received: ${ttlSeconds})`);
  }
}

/**
 * Strongly-typed Redis service built directly on top of ioredis.
 */
@Injectable()
export class RedisService {
  constructor(@InjectRedis() private readonly client: Redis) {}

  /**
   * Returns the raw ioredis client for advanced operations (pipelines, Lua scripts,
   * streams, hashes, or connection duplication for Pub/Sub).
   */
  getClient(): Redis {
    return this.client;
  }

  /**
   * Reads a JSON-serialized key and parses it into type T, or returns null if missing.
   */
  async get<T>(key: string): Promise<T | null> {
    const raw = await this.client.get(key);
    if (raw === null) {
      return null;
    }

    return JSON.parse(raw) as T;
  }

  /**
   * Serializes a JSON-compatible value and stores it in Redis with an optional TTL in seconds.
   */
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

  /**
   * Deletes one or more keys and returns the number of keys removed.
   */
  async del(...keys: string[]): Promise<number> {
    if (keys.length === 0) {
      return 0;
    }

    return this.client.del(...keys);
  }

  /**
   * Checks whether the specified key exists in Redis.
   */
  async exists(key: string): Promise<boolean> {
    const count = await this.client.exists(key);
    return count > 0;
  }

  /**
   * Atomically sets a string or number key only if it does not already exist (`SET key value EX ttl NX`).
   * Useful for idempotency guards and lightweight distributed locks.
   */
  async setNx(key: string, value: string | number, ttlSeconds: number): Promise<boolean> {
    assertPositiveIntegerTtl(ttlSeconds);
    const result = await this.client.set(key, value, 'EX', ttlSeconds, 'NX');
    return result === 'OK';
  }
}
