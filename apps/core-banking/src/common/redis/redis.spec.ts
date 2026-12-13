import { afterEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { Injectable, Logger, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type Redis from 'ioredis';
import type { RedisStatus, ScanStreamOptions } from 'ioredis';
import { AppConfigModule } from '../../config/app-config.module';
import { AppConfigService } from '../../config/app-config.service';
import { validateEnv, type Env } from '../../config/env.config';
import { InjectRedis, REDIS_CLIENT } from './redis.constants';
import { createRedisRetryStrategy, RedisModule } from './redis.module';
import { RedisService } from './redis.service';

type PipelineExecResult = [error: Error | null, result: unknown][] | null;

interface MockRedisPipeline {
  unlink: ReturnType<typeof mock.fn<(keys: string[]) => MockRedisPipeline>>;
  exec: ReturnType<typeof mock.fn<() => Promise<PipelineExecResult>>>;
}

interface MockRedisClient extends EventEmitter {
  status: RedisStatus;
  options: { keyPrefix?: string };
  get: ReturnType<typeof mock.fn<(key: string) => Promise<string | null>>>;
  set: ReturnType<typeof mock.fn<(...args: unknown[]) => Promise<'OK' | null>>>;
  del: ReturnType<typeof mock.fn<(...keys: string[]) => Promise<number>>>;
  unlink: ReturnType<typeof mock.fn<(...keys: string[]) => Promise<number>>>;
  exists: ReturnType<typeof mock.fn<(key: string) => Promise<number>>>;
  eval: ReturnType<typeof mock.fn<(...args: unknown[]) => Promise<unknown>>>;
  zrem: ReturnType<typeof mock.fn<(key: string, ...members: string[]) => Promise<number>>>;
  scanStream: ReturnType<typeof mock.fn<(options?: ScanStreamOptions) => Readable>>;
  pipeline: ReturnType<typeof mock.fn<() => MockRedisPipeline>>;
  quit: ReturnType<typeof mock.fn<() => Promise<'OK'>>>;
  disconnect: ReturnType<typeof mock.fn<() => void>>;
}

function createMockRedisPipeline(
  execImpl?: (queuedKeys: string[][]) => Promise<PipelineExecResult>,
): MockRedisPipeline {
  const queuedKeys: string[][] = [];
  const pipeline: MockRedisPipeline = {
    unlink: mock.fn((keys: string[]) => {
      queuedKeys.push(keys);
      return pipeline;
    }),
    exec: mock.fn(async () => {
      if (execImpl) {
        return execImpl(queuedKeys);
      }
      return queuedKeys.map((keys) => [null, keys.length] as [null, number]);
    }),
  };
  return pipeline;
}

function createMockRedisClient(
  status: RedisStatus = 'ready',
  keyPrefix = '',
): {
  mockClient: MockRedisClient;
  asRedis: Redis;
} {
  const emitter = new EventEmitter();
  const mockClient = Object.assign(emitter, {
    status,
    options: { keyPrefix },
    get: mock.fn(async () => null),
    set: mock.fn(async () => 'OK' as const),
    del: mock.fn(async () => 0),
    unlink: mock.fn(async () => 0),
    exists: mock.fn(async () => 0),
    eval: mock.fn(async () => 0),
    zrem: mock.fn(async () => 0),
    scanStream: mock.fn(() => Readable.from([])),
    pipeline: mock.fn(() => createMockRedisPipeline()),
    quit: mock.fn(async () => {
      mockClient.status = 'end';
      queueMicrotask(() => {
        mockClient.emit('end');
      });
      return 'OK' as const;
    }),
    disconnect: mock.fn(() => {
      mockClient.status = 'end';
    }),
  }) as MockRedisClient;

  return {
    mockClient,
    asRedis: mockClient as unknown as Redis,
  };
}

function createMockAppConfigService(overrides: Partial<Env> = {}): {
  get: <K extends keyof Env>(key: K) => Env[K];
} {
  const values: Env = {
    ...validateEnv({}),
    NODE_ENV: 'development',
    HOST: '127.0.0.1',
    PORT: 4000,
    CLIENT_URL: 'http://localhost:3000',
    PANEL_URL: 'http://localhost:3001',
    CORS_ORIGINS: [],
    TRUST_PROXY: false,
    BODY_LIMIT: 1024 * 1024,
    LOG_LEVEL: 'silent',
    DATABASE_URL: 'postgresql://bluebank:bluebank@localhost:5432/bluebank',
    REDIS_HOST: '127.0.0.1',
    REDIS_PORT: 6380,
    REDIS_PASSWORD: undefined,
    REDIS_DB: 0,
    REDIS_KEY_PREFIX: 'bluebank:',
    THROTTLE_SHORT_TTL_SECONDS: 1,
    THROTTLE_SHORT_LIMIT: 10,
    THROTTLE_SHORT_BLOCK_SECONDS: 300,
    THROTTLE_LONG_TTL_MINUTES: 1,
    THROTTLE_LONG_LIMIT: 100,
    THROTTLE_LONG_BLOCK_SECONDS: 3600,
    ENROLLMENT_CHALLENGE_SECRET: 'bluebank-test-enrollment-challenge-secret-32chars',
    ...overrides,
  };

  return {
    get: <K extends keyof Env>(key: K): Env[K] => values[key],
  };
}

@Injectable()
class GlobalConsumerService {
  constructor(
    @InjectRedis() readonly rawClient: Redis,
    readonly redisService: RedisService,
  ) {}
}

@Module({
  providers: [GlobalConsumerService],
})
class ConsumerModule {}

describe('RedisModule and RedisService', () => {
  afterEach(() => {
    mock.restoreAll();
  });

  describe('REDIS_CLIENT and @InjectRedis()', () => {
    it('exports a unique Symbol token and injects it globally across modules', async () => {
      // Arrange
      const { asRedis } = createMockRedisClient('end');
      const moduleRef = await Test.createTestingModule({
        imports: [AppConfigModule, RedisModule, ConsumerModule],
      })
        .overrideProvider(REDIS_CLIENT)
        .useValue(asRedis)
        .compile();

      // Act
      const consumer = moduleRef.get(GlobalConsumerService);

      // Assert
      assert.equal(typeof REDIS_CLIENT, 'symbol');
      assert.equal(REDIS_CLIENT.description, 'REDIS_CLIENT');
      assert.equal(consumer.rawClient, asRedis);
      assert.equal(consumer.redisService.getClient(), asRedis);

      await moduleRef.close();
    });
  });

  describe('createRedisRetryStrategy and AppConfigService wiring', () => {
    it('computes exponential backoff capped at 2000ms', () => {
      // Arrange
      const retryStrategy = createRedisRetryStrategy();
      const attempts = [1, 2, 3, 4, 5, 6, 7, 25, 5000];

      // Act
      const delays = attempts.map((attempt) => retryStrategy(attempt));

      // Assert
      assert.deepEqual(delays, [50, 100, 200, 400, 800, 1600, 2000, 2000, 2000]);
    });

    it('configures ioredis client from AppConfigService with resiliency options', async () => {
      // Arrange
      mock.method(Logger.prototype, 'log', () => undefined);
      mock.method(Logger.prototype, 'warn', () => undefined);
      mock.method(Logger.prototype, 'error', () => undefined);
      const mockAppConfig = createMockAppConfigService({
        REDIS_HOST: '127.0.0.1',
        REDIS_PORT: 6380,
        REDIS_PASSWORD: 'secret-password',
        REDIS_DB: 3,
        REDIS_KEY_PREFIX: 'bb:',
      });
      const moduleRef = await Test.createTestingModule({
        imports: [AppConfigModule, RedisModule],
      })
        .overrideProvider(AppConfigService)
        .useValue(mockAppConfig)
        .compile();

      // Act
      const client = moduleRef.get<Redis>(REDIS_CLIENT);
      await moduleRef.close();

      // Assert
      assert.equal(client.options.host, '127.0.0.1');
      assert.equal(client.options.port, 6380);
      assert.equal(client.options.password, 'secret-password');
      assert.equal(client.options.db, 3);
      assert.equal(client.options.keyPrefix, 'bb:');
      assert.equal(client.options.maxRetriesPerRequest, 3);
      assert.equal(client.options.enableReadyCheck, true);
      assert.equal(typeof client.options.retryStrategy, 'function');
    });

    it('logs connect, ready, error, close, and reconnecting lifecycle events via NestJS Logger', async () => {
      // Arrange
      const logSpy = mock.method(Logger.prototype, 'log', () => undefined);
      const warnSpy = mock.method(Logger.prototype, 'warn', () => undefined);
      const errorSpy = mock.method(Logger.prototype, 'error', () => undefined);
      const mockAppConfig = createMockAppConfigService({
        REDIS_HOST: '127.0.0.1',
        REDIS_PORT: 6380,
      });
      const moduleRef = await Test.createTestingModule({
        imports: [AppConfigModule, RedisModule],
      })
        .overrideProvider(AppConfigService)
        .useValue(mockAppConfig)
        .compile();
      const client = moduleRef.get<Redis>(REDIS_CLIENT);
      await moduleRef.close();
      logSpy.mock.resetCalls();
      warnSpy.mock.resetCalls();
      errorSpy.mock.resetCalls();
      const connectionError = new Error('ECONNREFUSED');

      // Act
      client.emit('connect');
      client.emit('ready');
      client.emit('error', connectionError);
      client.emit('close');
      client.emit('reconnecting', 200);

      // Assert
      assert.equal(logSpy.mock.callCount(), 2);
      assert.match(String(logSpy.mock.calls[0].arguments[0]), /Connecting/);
      assert.match(String(logSpy.mock.calls[1].arguments[0]), /ready/);
      assert.equal(errorSpy.mock.callCount(), 1);
      assert.match(String(errorSpy.mock.calls[0].arguments[0]), /ECONNREFUSED/);
      assert.equal(warnSpy.mock.callCount(), 2);
      assert.match(String(warnSpy.mock.calls[0].arguments[0]), /closed/);
      assert.match(String(warnSpy.mock.calls[1].arguments[0]), /200ms/);
    });
  });

  describe('RedisModule.onApplicationShutdown', () => {
    it('calls client.quit() when connection is open', async () => {
      // Arrange
      const { mockClient, asRedis } = createMockRedisClient('ready');
      const moduleInstance = new RedisModule(asRedis);

      // Act
      await moduleInstance.onApplicationShutdown('SIGTERM');

      // Assert
      assert.equal(mockClient.quit.mock.callCount(), 1);
      assert.equal(mockClient.disconnect.mock.callCount(), 0);
    });

    it('falls back to client.disconnect() immediately when connection is closed, ended, or wait', async () => {
      // Arrange
      const { mockClient: endedClient, asRedis: endedRedis } = createMockRedisClient('end');
      const { mockClient: closedClient, asRedis: closedRedis } = createMockRedisClient('close');
      const { mockClient: waitClient, asRedis: waitRedis } = createMockRedisClient('wait');
      const endedModule = new RedisModule(endedRedis);
      const closedModule = new RedisModule(closedRedis);
      const waitModule = new RedisModule(waitRedis);

      // Act
      await endedModule.onApplicationShutdown();
      await closedModule.onApplicationShutdown();
      await waitModule.onApplicationShutdown();

      // Assert
      assert.equal(endedClient.quit.mock.callCount(), 0);
      assert.equal(endedClient.disconnect.mock.callCount(), 1);
      assert.equal(closedClient.quit.mock.callCount(), 0);
      assert.equal(closedClient.disconnect.mock.callCount(), 1);
      assert.equal(waitClient.quit.mock.callCount(), 0);
      assert.equal(waitClient.disconnect.mock.callCount(), 1);
    });

    it('falls back to client.disconnect() if client.quit() rejects', async () => {
      // Arrange
      const { mockClient, asRedis } = createMockRedisClient('ready');
      mockClient.quit.mock.mockImplementation(async () => {
        throw new Error('Socket already destroyed');
      });
      const moduleInstance = new RedisModule(asRedis);
      mock.method(Logger.prototype, 'warn', () => undefined);

      // Act
      await moduleInstance.onApplicationShutdown('SIGINT');

      // Assert
      assert.equal(mockClient.quit.mock.callCount(), 1);
      assert.equal(mockClient.disconnect.mock.callCount(), 1);
    });
  });

  describe('RedisService', () => {
    it('serializes values with optional TTL on set and deserializes typed values on get', async () => {
      // Arrange
      const { mockClient, asRedis } = createMockRedisClient();
      const service = new RedisService(asRedis);
      const payload = { accountId: 'acc_123', balance: 500000 };
      mockClient.get.mock.mockImplementation(async (key: string) =>
        key === 'account:123' ? JSON.stringify(payload) : null,
      );

      // Act
      await service.set('account:123', payload, 60);
      await service.set('account:permanent', payload);
      const found = await service.get<typeof payload>('account:123');
      const missing = await service.get<typeof payload>('account:missing');

      // Assert
      assert.deepEqual(mockClient.set.mock.calls[0].arguments, [
        'account:123',
        JSON.stringify(payload),
        'EX',
        60,
      ]);
      assert.deepEqual(mockClient.set.mock.calls[1].arguments, [
        'account:permanent',
        JSON.stringify(payload),
      ]);
      assert.deepEqual(found, payload);
      assert.equal(missing, null);
    });

    it('stores and retrieves raw string values with optional TTL via setString and getString', async () => {
      // Arrange
      const { mockClient, asRedis } = createMockRedisClient();
      const service = new RedisService(asRedis);
      mockClient.get.mock.mockImplementation(async (key: string) =>
        key === 'enrollments:challenge:09123456789' ? '482910' : null,
      );

      // Act
      await service.setString('enrollments:challenge:09123456789', '482910', 120);
      await service.setString('enrollments:challenge:permanent', '654321');
      const found = await service.getString('enrollments:challenge:09123456789');
      const missing = await service.getString('enrollments:challenge:missing');

      // Assert
      assert.deepEqual(mockClient.set.mock.calls[0].arguments, [
        'enrollments:challenge:09123456789',
        '482910',
        'EX',
        120,
      ]);
      assert.deepEqual(mockClient.set.mock.calls[1].arguments, [
        'enrollments:challenge:permanent',
        '654321',
      ]);
      assert.equal(found, '482910');
      assert.equal(missing, null);
    });

    it('throws explicit errors on non-string values in setString and invalid TTLs', async () => {
      // Arrange
      const { asRedis } = createMockRedisClient();
      const service = new RedisService(asRedis);
      const captureError = async (action: () => Promise<unknown>): Promise<unknown> => {
        try {
          await action();
          return undefined;
        } catch (error) {
          return error;
        }
      };

      // Act
      const nonStringError = await captureError(() =>
        service.setString('bad:str', 123456 as unknown as string, 120),
      );
      const invalidTtlError = await captureError(() => service.setString('bad:ttl', '482910', 0));

      // Assert
      assert.ok(nonStringError instanceof TypeError);
      assert.ok(invalidTtlError instanceof RangeError);
    });

    it('throws explicit errors on undefined values, invalid JSON, and invalid TTLs', async () => {
      // Arrange
      const { mockClient, asRedis } = createMockRedisClient();
      const service = new RedisService(asRedis);
      mockClient.get.mock.mockImplementation(async () => '{corrupt-json');
      const captureError = async (action: () => Promise<unknown>): Promise<unknown> => {
        try {
          await action();
          return undefined;
        } catch (error) {
          return error;
        }
      };

      // Act
      const undefinedError = await captureError(() => service.set('bad:undef', undefined));
      const zeroTtlError = await captureError(() => service.set('bad:ttl:zero', { ok: true }, 0));
      const floatTtlError = await captureError(() =>
        service.set('bad:ttl:float', { ok: true }, 1.5),
      );
      const negativeLockTtlError = await captureError(() => service.setNx('bad:lock', '1', -10));
      const corruptJsonError = await captureError(() => service.get('bad:json'));

      // Assert
      assert.ok(undefinedError instanceof TypeError);
      assert.ok(zeroTtlError instanceof RangeError);
      assert.ok(floatTtlError instanceof RangeError);
      assert.ok(negativeLockTtlError instanceof RangeError);
      assert.ok(corruptJsonError instanceof SyntaxError);
    });

    it('uses non-blocking unlink for del and supports exists and atomic setNx locks/idempotency', async () => {
      // Arrange
      const { mockClient, asRedis } = createMockRedisClient();
      const service = new RedisService(asRedis);
      mockClient.unlink.mock.mockImplementation(async (...keys: string[]) => keys.length);
      mockClient.exists.mock.mockImplementation(async (key: string) => (key === 'present' ? 1 : 0));
      mockClient.set.mock.mockImplementation(async (key: unknown) =>
        key === 'lock:acquired' ? 'OK' : null,
      );

      // Act
      const zeroDeleted = await service.del();
      const deletedCount = await service.del('k1', 'k2');
      const isPresent = await service.exists('present');
      const isAbsent = await service.exists('absent');
      const acquired = await service.setNx('lock:acquired', 'worker-1', 30);
      const contended = await service.setNx('lock:held', 42, 30);

      // Assert
      assert.equal(zeroDeleted, 0);
      assert.equal(deletedCount, 2);
      assert.equal(mockClient.del.mock.callCount(), 0);
      assert.equal(mockClient.unlink.mock.callCount(), 1);
      assert.deepEqual(mockClient.unlink.mock.calls[0].arguments, ['k1', 'k2']);
      assert.equal(isPresent, true);
      assert.equal(isAbsent, false);
      assert.equal(acquired, true);
      assert.equal(contended, false);
      assert.deepEqual(mockClient.set.mock.calls[0].arguments, [
        'lock:acquired',
        'worker-1',
        'EX',
        30,
        'NX',
      ]);
      assert.deepEqual(mockClient.set.mock.calls[1].arguments, ['lock:held', 42, 'EX', 30, 'NX']);
    });

    it('deletes matching keys in chunks via scanStream and pipelined unlink without blocking', async () => {
      // Arrange
      const { mockClient, asRedis } = createMockRedisClient();
      const service = new RedisService(asRedis);
      const pipelines: MockRedisPipeline[] = [];
      mockClient.scanStream.mock.mockImplementation(() =>
        Readable.from([['session:1', 'session:2'], [], ['session:3']]),
      );
      mockClient.pipeline.mock.mockImplementation(() => {
        const pipeline = createMockRedisPipeline();
        pipelines.push(pipeline);
        return pipeline;
      });

      // Act
      const deletedCount = await service.delByPattern('session:*');

      // Assert
      assert.equal(deletedCount, 3);
      assert.equal(mockClient.scanStream.mock.callCount(), 1);
      assert.deepEqual(mockClient.scanStream.mock.calls[0].arguments[0], {
        match: 'session:*',
        count: 100,
      });
      assert.equal(mockClient.pipeline.mock.callCount(), 2);
      assert.deepEqual(pipelines[0].unlink.mock.calls[0].arguments[0], ['session:1', 'session:2']);
      assert.deepEqual(pipelines[1].unlink.mock.calls[0].arguments[0], ['session:3']);
      assert.equal(pipelines[0].exec.mock.callCount(), 1);
      assert.equal(pipelines[1].exec.mock.callCount(), 1);
    });

    it('prepends keyPrefix to scanStream match and strips keyPrefix before pipeline.unlink', async () => {
      // Arrange
      const { mockClient, asRedis } = createMockRedisClient('ready', 'bluebank:');
      const service = new RedisService(asRedis);
      const pipelines: MockRedisPipeline[] = [];
      mockClient.scanStream.mock.mockImplementation(() =>
        Readable.from([['bluebank:otp:1', 'bluebank:otp:2']]),
      );
      mockClient.pipeline.mock.mockImplementation(() => {
        const pipeline = createMockRedisPipeline();
        pipelines.push(pipeline);
        return pipeline;
      });

      // Act
      const deletedCount = await service.delByPattern('otp:*');

      // Assert
      assert.equal(deletedCount, 2);
      assert.deepEqual(mockClient.scanStream.mock.calls[0].arguments[0], {
        match: 'bluebank:otp:*',
        count: 100,
      });
      assert.deepEqual(pipelines[0].unlink.mock.calls[0].arguments[0], ['otp:1', 'otp:2']);
    });

    it('returns 0 in delByPattern without scanning when pattern is empty', async () => {
      // Arrange
      const { mockClient, asRedis } = createMockRedisClient('ready', 'bluebank:');
      const service = new RedisService(asRedis);

      // Act
      const deletedCount = await service.delByPattern('');

      // Assert
      assert.equal(deletedCount, 0);
      assert.equal(mockClient.scanStream.mock.callCount(), 0);
      assert.equal(mockClient.pipeline.mock.callCount(), 0);
    });

    it('propagates pipeline command errors and closes scanStream on failure', async () => {
      // Arrange
      const { mockClient, asRedis } = createMockRedisClient('ready', 'bluebank:');
      const service = new RedisService(asRedis);
      const closeSpy = mock.fn(() => undefined);
      const mockStream = Object.assign(Readable.from([['bluebank:otp:1']]), {
        close: closeSpy,
      });
      mockClient.scanStream.mock.mockImplementation(() => mockStream);
      mockClient.pipeline.mock.mockImplementation(() =>
        createMockRedisPipeline(async () => [[new Error('UNLINK failed'), null]]),
      );

      // Act
      let caughtError: unknown;
      try {
        await service.delByPattern('otp:*');
      } catch (error) {
        caughtError = error;
      }

      // Assert
      assert.ok(caughtError instanceof Error);
      assert.equal(caughtError.message, 'UNLINK failed');
      assert.equal(closeSpy.mock.callCount(), 1);
    });

    it('propagates scanStream errors during delByPattern', async () => {
      // Arrange
      const { mockClient, asRedis } = createMockRedisClient();
      const service = new RedisService(asRedis);
      mockClient.scanStream.mock.mockImplementation(
        () =>
          new Readable({
            objectMode: true,
            read() {
              this.destroy(new Error('SCAN stream aborted'));
            },
          }),
      );

      // Act
      let caughtError: unknown;
      try {
        await service.delByPattern('otp:*');
      } catch (error) {
        caughtError = error;
      }

      // Assert
      assert.ok(caughtError instanceof Error);
      assert.equal(caughtError.message, 'SCAN stream aborted');
      assert.equal(mockClient.pipeline.mock.callCount(), 0);
    });

    it('atomically checks and unlinks a key via Lua script in unlinkIfEquals', async () => {
      // Arrange
      const { mockClient, asRedis } = createMockRedisClient();
      const service = new RedisService(asRedis);
      mockClient.eval.mock.mockImplementation(
        async (_script: unknown, _numKeys: unknown, key: unknown, expected: unknown) =>
          key === 'enrollments:challenge:abc' && expected === 'hash-1' ? 1 : 0,
      );

      // Act
      const matched = await service.unlinkIfEquals('enrollments:challenge:abc', 'hash-1');
      const mismatched = await service.unlinkIfEquals('enrollments:challenge:abc', 'hash-2');
      let nonStringError: unknown;
      try {
        await service.unlinkIfEquals('enrollments:challenge:abc', 123 as unknown as string);
      } catch (error) {
        nonStringError = error;
      }

      // Assert
      assert.equal(matched, true);
      assert.equal(mismatched, false);
      assert.ok(nonStringError instanceof TypeError);
      assert.equal(mockClient.eval.mock.callCount(), 2);
      const [script, numKeys, keyArg, expectedArg] = mockClient.eval.mock.calls[0].arguments as [
        string,
        number,
        string,
        string,
      ];
      assert.match(script, /redis\.call\('GET', KEYS\[1\]\) == ARGV\[1\]/);
      assert.match(script, /redis\.call\('UNLINK', KEYS\[1\]\)/);
      assert.equal(numKeys, 1);
      assert.equal(keyArg, 'enrollments:challenge:abc');
      assert.equal(expectedArg, 'hash-1');
    });

    it('forwards script, key count, keys, and arguments to Redis eval', async () => {
      // Arrange
      const { mockClient, asRedis } = createMockRedisClient();
      const service = new RedisService(asRedis);
      mockClient.eval.mock.mockImplementation(async () => 'OK');

      // Act
      const result = await service.eval<string>(
        'return KEYS[1] .. ARGV[1]',
        ['k1', 'k2'],
        [60, 'member-1'],
      );

      // Assert
      assert.equal(result, 'OK');
      assert.equal(mockClient.eval.mock.callCount(), 1);
      assert.deepEqual(mockClient.eval.mock.calls[0].arguments, [
        'return KEYS[1] .. ARGV[1]',
        2,
        'k1',
        'k2',
        60,
        'member-1',
      ]);
    });

    it('removes sorted-set members with zrem and skips empty member lists', async () => {
      // Arrange
      const { mockClient, asRedis } = createMockRedisClient();
      const service = new RedisService(asRedis);
      mockClient.zrem.mock.mockImplementation(async () => 2);

      // Act
      const emptyCount = await service.zrem('enrollments:challenge:hourly:abc');
      const removedCount = await service.zrem(
        'enrollments:challenge:hourly:abc',
        'member-1',
        'member-2',
      );

      // Assert
      assert.equal(emptyCount, 0);
      assert.equal(removedCount, 2);
      assert.equal(mockClient.zrem.mock.callCount(), 1);
      assert.deepEqual(mockClient.zrem.mock.calls[0].arguments, [
        'enrollments:challenge:hourly:abc',
        'member-1',
        'member-2',
      ]);
    });
  });
});
