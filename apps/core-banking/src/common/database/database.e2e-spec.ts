import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Controller, Get, RequestMethod, VersioningType } from '@nestjs/common';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { RequestContext } from '@mikro-orm/core';
import { EntityManager, MikroORM } from '@mikro-orm/postgresql';
import type Redis from 'ioredis';
import { Logger } from 'nestjs-pino';
import { AppModule } from '../../app.module';
import { Public } from '../../modules/auth/decorators/public.decorator';
import { AppConfigService } from '../../config/app-config.service';
import { validateEnv, type Env } from '../../config/env.config';
import type { HealthResponse } from '../../health.controller';
import { REDIS_CLIENT } from '../redis/redis.constants';
import { RedisService } from '../redis/redis.service';
import type { ApiErrorResponse, ApiSuccessResponse } from '../result/api-result.types';
import { DatabaseService } from './database.service';

@Public()
@Controller('probe-db-context')
class DbContextProbeController {
  constructor(
    private readonly orm: MikroORM,
    private readonly em: EntityManager,
  ) {}

  @Get()
  async inspectRequestContext(): Promise<{
    hasContext: boolean;
    usesGlobalEm: boolean;
    isForkFromGlobal: boolean;
    injectedEmId: number;
    requestContextEmId: number | null;
  }> {
    await Promise.resolve();

    const currentEm = RequestContext.getEntityManager();
    const activeEm = currentEm ?? null;

    return {
      hasContext: activeEm !== null,
      usesGlobalEm: activeEm === this.orm.em,
      isForkFromGlobal: activeEm !== null && activeEm !== this.orm.em,
      injectedEmId: this.em.id,
      requestContextEmId: activeEm ? activeEm.id : null,
    };
  }
}

function createMockConfigService(overrides: Partial<Env> = {}): {
  get: <K extends keyof Env>(key: K) => Env[K];
} {
  const values: Env = {
    ...validateEnv({}),
    NODE_ENV: 'development',
    HOST: '127.0.0.1',
    PORT: 4000,
    CLIENT_URL: 'http://localhost:3000',
    PANEL_URL: 'http://localhost:3001',
    CORS_ORIGINS: ['https://allowed.example'],
    TRUST_PROXY: false,
    BODY_LIMIT: 1024 * 1024,
    LOG_LEVEL: 'silent',
    DATABASE_URL: 'postgresql://bluebank:bluebank@localhost:5432/bluebank',
    REDIS_HOST: 'localhost',
    REDIS_PORT: 6379,
    REDIS_PASSWORD: undefined,
    REDIS_DB: 0,
    REDIS_KEY_PREFIX: `bluebank:e2e-db-${randomUUID()}:`,
    THROTTLE_SHORT_TTL_SECONDS: 1,
    THROTTLE_SHORT_LIMIT: 100,
    THROTTLE_SHORT_BLOCK_SECONDS: 300,
    THROTTLE_LONG_TTL_MINUTES: 1,
    THROTTLE_LONG_LIMIT: 1000,
    THROTTLE_LONG_BLOCK_SECONDS: 3600,
    ENROLLMENT_CHALLENGE_SECRET: 'bluebank-test-enrollment-challenge-secret-32chars',
    ...overrides,
  };

  return {
    get: <K extends keyof Env>(key: K): Env[K] => values[key],
  };
}

async function createDbE2eApp(options?: {
  databaseServiceOverride?: Pick<DatabaseService, 'verifyConnection' | 'checkHealth'>;
}): Promise<NestFastifyApplication> {
  const mockConfig = createMockConfigService();
  const builder = Test.createTestingModule({
    imports: [AppModule],
    controllers: [DbContextProbeController],
  })
    .overrideProvider(AppConfigService)
    .useValue(mockConfig);

  if (options?.databaseServiceOverride) {
    builder.overrideProvider(DatabaseService).useValue(options.databaseServiceOverride);
  }

  const moduleRef = await builder.compile();

  const app = moduleRef.createNestApplication<NestFastifyApplication>(
    new FastifyAdapter({ logger: false }),
    { bufferLogs: true },
  );

  app.useLogger(app.get(Logger));
  app.setGlobalPrefix('api', {
    exclude: [{ path: 'health', method: RequestMethod.GET }],
  });
  app.enableVersioning({
    type: VersioningType.URI,
    defaultVersion: '1',
  });

  await app.init();
  await app.getHttpAdapter().getInstance().ready();

  return app;
}

describe('DatabaseModule, MikroORM Fastify RequestContext, and /health DB check (e2e)', () => {
  const apps: NestFastifyApplication[] = [];

  afterEach(async () => {
    while (apps.length > 0) {
      const app = apps.pop();
      if (app) {
        const redisClient = app.get<Redis>(REDIS_CLIENT);
        if (redisClient.status === 'ready') {
          await app.get(RedisService).delByPattern('throttle:*');
        }
        await app.close();
      }
    }
  });

  it('boots AppModule with zero entities, connects to PostgreSQL, and serves healthy GET /health', async () => {
    // Arrange
    const app = await createDbE2eApp();
    apps.push(app);
    const orm = app.get(MikroORM);

    // Act
    const connected = await orm.isConnected();
    const healthRes = await app.inject({ method: 'GET', url: '/health' });

    // Assert
    assert.equal(connected, true);
    assert.equal(healthRes.statusCode, 200);
    const body = healthRes.json<ApiSuccessResponse<HealthResponse>>();
    assert.equal(body.success, true);
    assert.equal(body.data.status, 'ok');
    assert.equal(body.data.database, 'up');
    assert.ok(!Number.isNaN(Date.parse(body.data.timestamp)));
  });

  it('creates an isolated per-request EntityManager fork for concurrent Fastify requests', async () => {
    // Arrange
    const app = await createDbE2eApp();
    apps.push(app);

    // Act
    const outsideRequestEm = RequestContext.getEntityManager();
    const [res1, res2] = await Promise.all([
      app.inject({ method: 'GET', url: '/api/v1/probe-db-context' }),
      app.inject({ method: 'GET', url: '/api/v1/probe-db-context' }),
    ]);

    // Assert
    assert.equal(outsideRequestEm, undefined);
    assert.equal(res1.statusCode, 200);
    assert.equal(res2.statusCode, 200);

    const payload1 = res1.json<
      ApiSuccessResponse<{
        hasContext: boolean;
        usesGlobalEm: boolean;
        isForkFromGlobal: boolean;
        injectedEmId: number;
        requestContextEmId: number | null;
      }>
    >().data;
    const payload2 = res2.json<
      ApiSuccessResponse<{
        hasContext: boolean;
        usesGlobalEm: boolean;
        isForkFromGlobal: boolean;
        injectedEmId: number;
        requestContextEmId: number | null;
      }>
    >().data;

    assert.equal(payload1.hasContext, true);
    assert.equal(payload1.usesGlobalEm, false);
    assert.equal(payload1.isForkFromGlobal, true);
    assert.equal(payload1.injectedEmId, payload1.requestContextEmId);

    assert.equal(payload2.hasContext, true);
    assert.equal(payload2.usesGlobalEm, false);
    assert.equal(payload2.isForkFromGlobal, true);
    assert.equal(payload2.injectedEmId, payload2.requestContextEmId);

    assert.notEqual(payload1.requestContextEmId, null);
    assert.notEqual(payload2.requestContextEmId, null);
    assert.notEqual(payload1.requestContextEmId, payload2.requestContextEmId);
  });

  it('returns 503 DATABASE_UNAVAILABLE from GET /health when PostgreSQL health check fails', async () => {
    // Arrange
    const app = await createDbE2eApp({
      databaseServiceOverride: {
        verifyConnection: async () => false,
        checkHealth: async () => false,
      },
    });
    apps.push(app);

    // Act
    const healthRes = await app.inject({ method: 'GET', url: '/health' });

    // Assert
    assert.equal(healthRes.statusCode, 503);
    const body = healthRes.json<ApiErrorResponse>();
    assert.equal(body.success, false);
    assert.equal(body.statusCode, 503);
    assert.equal(body.data, null);
    assert.equal(body.error.code, 'DATABASE_UNAVAILABLE');
    assert.equal(body.message, 'ارتباط با پایگاه داده برقرار نیست');
    assert.equal(body.path, '/health');
  });
});
