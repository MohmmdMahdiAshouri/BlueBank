import { afterEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { Logger } from '@nestjs/common';
import type Redis from 'ioredis';
import { RedisThrottlerStorage, THROTTLER_KEY_PREFIX } from './redis-throttler.storage';

function createMockRedisForEval(evalImpl: (...args: unknown[]) => Promise<unknown>): {
  client: Redis;
  evalMock: ReturnType<typeof mock.fn<(...args: unknown[]) => Promise<unknown>>>;
  incrMock: ReturnType<typeof mock.fn<(...args: unknown[]) => Promise<number>>>;
  expireMock: ReturnType<typeof mock.fn<(...args: unknown[]) => Promise<number>>>;
  pexpireMock: ReturnType<typeof mock.fn<(...args: unknown[]) => Promise<number>>>;
} {
  const evalMock = mock.fn(evalImpl);
  const incrMock = mock.fn(async () => 0);
  const expireMock = mock.fn(async () => 0);
  const pexpireMock = mock.fn(async () => 0);

  const client = {
    eval: evalMock,
    incr: incrMock,
    expire: expireMock,
    pexpire: pexpireMock,
  } as unknown as Redis;

  return { client, evalMock, incrMock, expireMock, pexpireMock };
}

describe('RedisThrottlerStorage', () => {
  afterEach(() => {
    mock.restoreAll();
  });

  it('executes a single atomic GCRA Lua script with one throttle-prefixed key and returns parsed ThrottlerStorageRecord', async () => {
    // Arrange
    const { client, evalMock, incrMock, expireMock, pexpireMock } = createMockRedisForEval(
      async () => [3, 1, 0, 0],
    );
    const storage = new RedisThrottlerStorage(client);

    // Act
    const record = await storage.increment('client-hash-1', 1000, 10, 300_000, 'short');

    // Assert
    assert.deepEqual(record, {
      totalHits: 3,
      timeToExpire: 1,
      isBlocked: false,
      timeToBlockExpire: 0,
    });
    assert.equal(evalMock.mock.callCount(), 1);
    assert.equal(incrMock.mock.callCount(), 0);
    assert.equal(expireMock.mock.callCount(), 0);
    assert.equal(pexpireMock.mock.callCount(), 0);

    const args = evalMock.mock.calls[0].arguments;
    assert.equal(typeof args[0], 'string');
    assert.match(String(args[0]), /TIME/);
    assert.match(String(args[0]), /SET/);
    assert.equal(args[1], 1);
    assert.equal(args[2], `${THROTTLER_KEY_PREFIX}:short:client-hash-1`);
    assert.equal(args[3], 1000);
    assert.equal(args[4], 10);
    assert.equal(args[5], 300_000);
  });

  it('maps blocked GCRA Lua tuples to isBlocked=true and falls back empty throttlerName to "default"', async () => {
    // Arrange
    const { client, evalMock } = createMockRedisForEval(async () => [101, 60, 1, 1]);
    const storage = new RedisThrottlerStorage(client);

    // Act
    const record = await storage.increment('client-hash-2', 60_000, 100, 60_000, '');

    // Assert
    assert.deepEqual(record, {
      totalHits: 101,
      timeToExpire: 60,
      isBlocked: true,
      timeToBlockExpire: 1,
    });
    assert.equal(
      evalMock.mock.calls[0].arguments[2],
      `${THROTTLER_KEY_PREFIX}:default:client-hash-2`,
    );
  });

  it('accepts limit=0 boundary and rejects invalid numeric bounds or malformed/non-numeric Lua responses', async () => {
    // Arrange
    const luaResponses: unknown[] = [
      [1, 1, 1, 1],
      ['invalid'],
      ['abc', 1, 0, 0],
      [null, 1, 0, 0],
      [Number.POSITIVE_INFINITY, 1, 0, 0],
    ];
    let callIndex = 0;
    const { client } = createMockRedisForEval(async () => luaResponses[callIndex++]);
    const storage = new RedisThrottlerStorage(client);
    mock.method(Logger.prototype, 'error', () => undefined);

    // Act
    const zeroLimitRecord = await storage.increment('k-zero', 1000, 0, 0, 'short');

    // Assert
    assert.deepEqual(zeroLimitRecord, {
      totalHits: 1,
      timeToExpire: 1,
      isBlocked: true,
      timeToBlockExpire: 1,
    });
    await assert.rejects(() => storage.increment('k', 0, 10, 1000, 'short'), RangeError);
    await assert.rejects(() => storage.increment('k', Number.NaN, 10, 1000, 'short'), RangeError);
    await assert.rejects(
      () => storage.increment('k', 1000, Number.POSITIVE_INFINITY, 1000, 'short'),
      RangeError,
    );
    await assert.rejects(() => storage.increment('k', 1000, -1, 1000, 'short'), RangeError);
    await assert.rejects(() => storage.increment('k', 1000, 10, -1, 'short'), RangeError);
    await assert.rejects(
      () => storage.increment('k', 1000, 10, 1000, 'short'),
      /Unexpected response/,
    );
    await assert.rejects(
      () => storage.increment('k', 1000, 10, 1000, 'short'),
      /Non-numeric values/,
    );
    await assert.rejects(
      () => storage.increment('k', 1000, 10, 1000, 'short'),
      /Non-numeric values/,
    );
    await assert.rejects(
      () => storage.increment('k', 1000, 10, 1000, 'short'),
      /Non-finite numeric value/,
    );
  });

  it('logs clearly and rethrows when Redis fails instead of falling back to in-memory storage', async () => {
    // Arrange
    const redisError = new Error('ECONNREFUSED 127.0.0.1:6379');
    const { client } = createMockRedisForEval(async () => {
      throw redisError;
    });
    const errorLogMock = mock.method(Logger.prototype, 'error', () => undefined);
    const storage = new RedisThrottlerStorage(client);

    // Act & Assert
    await assert.rejects(
      () => storage.increment('client-hash-err', 1000, 10, 1000, 'short'),
      (err: unknown) => err === redisError,
    );
    assert.equal(errorLogMock.mock.callCount(), 1);
    assert.match(String(errorLogMock.mock.calls[0].arguments[0]), /throttler "short"/);
    assert.match(String(errorLogMock.mock.calls[0].arguments[0]), /ECONNREFUSED/);
  });
});
