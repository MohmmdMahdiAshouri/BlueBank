import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpStatus,
  InternalServerErrorException,
  Post,
  Req,
  RequestMethod,
  VersioningType,
} from '@nestjs/common';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import type { FastifyRequest } from 'fastify';
import type Redis from 'ioredis';
import { Logger } from 'nestjs-pino';
import { z } from 'zod';
import { AppModule } from './app.module';
import { Public } from './modules/auth/decorators/public.decorator';
import { AppException } from './common/exceptions/app.exception';
import { ZodValidationPipe } from './common/pipes/zod-validation.pipe';
import { REDIS_CLIENT } from './common/redis/redis.constants';
import { RedisService } from './common/redis/redis.service';
import type { ApiErrorResponse, ApiSuccessResponse } from './common/result/api-result.types';
import { ResultMessage } from './common/result/result.decorators';
import { AppConfigService } from './config/app-config.service';
import { validateEnv, type Env } from './config/env.config';
import type { HealthResponse } from './health.controller';
import { resolveRequestId } from './common/logging/request-id';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const probeBodySchema = z.object({
  fullName: z.string().trim().min(2),
  amount: z.coerce.number().int().positive(),
  currency: z.string().default('IRR'),
});

type ProbeBodyDto = z.infer<typeof probeBodySchema>;

@Public()
@Controller('probe-versioned')
class VersionedTestController {
  @Get()
  getClientIp(@Req() request: FastifyRequest) {
    return { ip: request.ip };
  }
}

@Public()
@Controller('probe-errors')
class ErrorProbeTestController {
  @Post('validate')
  validateBody(@Body(new ZodValidationPipe(probeBodySchema)) body: ProbeBodyDto) {
    return body;
  }

  @Get('custom-message')
  @ResultMessage('Probe custom message')
  returnWithCustomMessage(): { accepted: boolean } {
    return { accepted: true };
  }

  @Get('app-error')
  throwAppError(): never {
    throw new AppException(
      'INSUFFICIENT_FUNDS',
      HttpStatus.UNPROCESSABLE_ENTITY,
      'Account balance is insufficient',
      { available: 100 },
    );
  }

  @Get('http-error')
  throwHttpError(): never {
    throw new ForbiddenException('Operation forbidden');
  }

  @Get('internal-http-error')
  throwInternalHttpError(): never {
    throw new InternalServerErrorException('sensitive-redis-credential-leak');
  }

  @Get('plain-error')
  throwPlainError(): never {
    throw new Error('sensitive-internal-db-password-leak');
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
    REDIS_KEY_PREFIX: `bluebank:e2e-app-${randomUUID()}:`,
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

async function createE2eApp(
  overrides: Partial<Env> = {},
  extraControllers: Array<new () => unknown> = [],
): Promise<NestFastifyApplication> {
  const mockConfig = createMockConfigService(overrides);
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
    controllers: extraControllers,
  })
    .overrideProvider(AppConfigService)
    .useValue(mockConfig)
    .compile();

  const fastifyAdapter = new FastifyAdapter({
    logger: false,
    requestIdHeader: false,
    genReqId: (req: IncomingMessage) => resolveRequestId(req.headers['x-request-id']),
    trustProxy: mockConfig.get('TRUST_PROXY'),
    bodyLimit: mockConfig.get('BODY_LIMIT'),
  });
  const fastify = fastifyAdapter.getInstance();
  fastify.addHook('onRequest', (request, reply, done) => {
    reply.header('x-request-id', request.id);
    done();
  });
  fastify.addHook('onSend', (request, reply, _payload, done) => {
    if (!reply.hasHeader('x-request-id')) {
      reply.header('x-request-id', request.id);
    }
    done();
  });

  const app = moduleRef.createNestApplication<NestFastifyApplication>(fastifyAdapter, {
    bufferLogs: true,
  });

  app.useLogger(app.get(Logger));
  app.setGlobalPrefix('api', {
    exclude: [{ path: 'health', method: RequestMethod.GET }],
  });
  app.enableVersioning({
    type: VersioningType.URI,
    defaultVersion: '1',
  });
  app.enableCors({
    origin: mockConfig.get('CORS_ORIGINS'),
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    credentials: true,
  });

  await app.init();
  await app.getHttpAdapter().getInstance().ready();

  return app;
}

describe('HTTP conventions, unified Result pattern, error format, and request IDs (e2e)', () => {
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

  it('serves GET /health outside the global api prefix wrapped in unified Result envelope', async () => {
    // Arrange
    const app = await createE2eApp();
    apps.push(app);

    // Act
    const healthRes = await app.inject({ method: 'GET', url: '/health' });
    const prefixedHealthRes = await app.inject({
      method: 'GET',
      url: '/api/v1/health',
    });

    // Assert
    assert.equal(healthRes.statusCode, 200);
    const body = healthRes.json<ApiSuccessResponse<HealthResponse>>();
    assert.equal(body.success, true);
    assert.equal(body.statusCode, 200);
    assert.equal(body.error, null);
    assert.equal(body.path, '/health');
    assert.equal(body.data.status, 'ok');
    assert.equal(body.data.database, 'up');
    assert.ok(!Number.isNaN(Date.parse(body.data.timestamp)));
    assert.ok(!Number.isNaN(Date.parse(body.timestamp)));
    assert.equal(prefixedHealthRes.statusCode, 404);
  });

  it('maps versioned routes under /api/v1 and returns unified 404 for unknown /api/v1 routes', async () => {
    // Arrange
    const app = await createE2eApp({}, [VersionedTestController]);
    apps.push(app);

    // Act
    const versionedRes = await app.inject({
      method: 'GET',
      url: '/api/v1/probe-versioned',
    });
    const unprefixedRes = await app.inject({
      method: 'GET',
      url: '/probe-versioned',
    });
    const unknownRes = await app.inject({
      method: 'GET',
      url: '/api/v1/does-not-exist',
    });

    // Assert
    assert.equal(versionedRes.statusCode, 200);
    assert.equal(unprefixedRes.statusCode, 404);
    assert.equal(unknownRes.statusCode, 404);
    const unknownBody = unknownRes.json<ApiErrorResponse>();
    assert.equal(unknownBody.success, false);
    assert.equal(unknownBody.statusCode, 404);
    assert.equal(unknownBody.data, null);
    assert.equal(unknownBody.error.code, 'NOT_FOUND');
  });

  it('sets Access-Control-Allow-Origin for an allowed origin and omits it for another', async () => {
    // Arrange
    const app = await createE2eApp({
      CORS_ORIGINS: ['https://allowed.example'],
    });
    apps.push(app);

    // Act
    const allowedRes = await app.inject({
      method: 'GET',
      url: '/health',
      headers: { origin: 'https://allowed.example' },
    });
    const blockedRes = await app.inject({
      method: 'GET',
      url: '/health',
      headers: { origin: 'https://blocked.example' },
    });

    // Assert
    assert.equal(allowedRes.statusCode, 200);
    assert.equal(allowedRes.headers['access-control-allow-origin'], 'https://allowed.example');
    assert.equal(blockedRes.statusCode, 200);
    assert.equal(blockedRes.headers['access-control-allow-origin'], undefined);
  });

  it('configures Fastify bodyLimit from BODY_LIMIT and applies TRUST_PROXY to request.ip', async () => {
    // Arrange
    const untrustedApp = await createE2eApp({ TRUST_PROXY: false, BODY_LIMIT: 512 * 1024 }, [
      VersionedTestController,
    ]);
    const trustedApp = await createE2eApp({ TRUST_PROXY: 'loopback' }, [VersionedTestController]);
    apps.push(untrustedApp, trustedApp);

    // Act
    const untrustedIpRes = await untrustedApp.inject({
      method: 'GET',
      url: '/api/v1/probe-versioned',
      headers: { 'x-forwarded-for': '203.0.113.42' },
    });
    const trustedIpRes = await trustedApp.inject({
      method: 'GET',
      url: '/api/v1/probe-versioned',
      headers: { 'x-forwarded-for': '203.0.113.42' },
    });
    const customConfig = untrustedApp.getHttpAdapter().getInstance().initialConfig as {
      bodyLimit?: number;
    };
    const defaultConfig = trustedApp.getHttpAdapter().getInstance().initialConfig as {
      bodyLimit?: number;
    };

    // Assert
    assert.equal(customConfig.bodyLimit, 512 * 1024);
    assert.equal(defaultConfig.bodyLimit, 1024 * 1024);
    assert.notEqual(
      untrustedIpRes.json<ApiSuccessResponse<{ ip: string }>>().data.ip,
      '203.0.113.42',
    );
    assert.equal(trustedIpRes.json<ApiSuccessResponse<{ ip: string }>>().data.ip, '203.0.113.42');
  });

  it('wraps valid ZodValidationPipe output in ApiSuccessResponse and returns unified VALIDATION_FAILED on invalid body', async () => {
    // Arrange
    const app = await createE2eApp({}, [ErrorProbeTestController]);
    apps.push(app);

    // Act
    const validRes = await app.inject({
      method: 'POST',
      url: '/api/v1/probe-errors/validate',
      payload: {
        fullName: '  Sara Mohammadi  ',
        amount: '15000',
        ignoredField: true,
      },
    });
    const invalidRes = await app.inject({
      method: 'POST',
      url: '/api/v1/probe-errors/validate',
      payload: {
        fullName: 'A',
        amount: -10,
      },
    });
    const malformedRes = await app.inject({
      method: 'POST',
      url: '/api/v1/probe-errors/validate',
      headers: { 'content-type': 'application/json' },
      payload: '{invalid-json',
    });

    // Assert
    assert.equal(validRes.statusCode, 201);
    const validBody = validRes.json<ApiSuccessResponse<ProbeBodyDto>>();
    assert.equal(validBody.success, true);
    assert.equal(validBody.statusCode, 201);
    assert.equal(validBody.error, null);
    assert.equal(validBody.path, '/api/v1/probe-errors/validate');
    assert.deepEqual(validBody.data, {
      fullName: 'Sara Mohammadi',
      amount: 15000,
      currency: 'IRR',
    });

    assert.equal(invalidRes.statusCode, 400);
    const errorBody = invalidRes.json<ApiErrorResponse>();
    assert.equal(errorBody.success, false);
    assert.equal(errorBody.statusCode, 400);
    assert.equal(errorBody.data, null);
    assert.equal(errorBody.error.code, 'VALIDATION_FAILED');
    assert.equal(errorBody.message, 'Validation failed');
    assert.equal(errorBody.path, '/api/v1/probe-errors/validate');
    assert.ok(!Number.isNaN(Date.parse(errorBody.timestamp)));
    assert.ok(Array.isArray(errorBody.error.details));
    const details = errorBody.error.details as Array<{ path: string; message: string }>;
    assert.equal(details.length, 2);
    assert.equal(details[0].path, 'fullName');
    assert.equal(details[1].path, 'amount');

    assert.equal(malformedRes.statusCode, 400);
    const malformedBody = malformedRes.json<ApiErrorResponse>();
    assert.equal(malformedBody.success, false);
    assert.equal(malformedBody.error.code, 'BAD_REQUEST');
    assert.equal(malformedBody.message, 'Invalid JSON request body');
  });

  it('unifies @ResultMessage success, AppException, client HttpException, and non-exposed server exceptions', async () => {
    // Arrange
    const app = await createE2eApp({}, [ErrorProbeTestController]);
    apps.push(app);

    // Act
    const customMsgRes = await app.inject({
      method: 'GET',
      url: '/api/v1/probe-errors/custom-message',
    });
    const appErrorRes = await app.inject({
      method: 'GET',
      url: '/api/v1/probe-errors/app-error',
    });
    const httpErrorRes = await app.inject({
      method: 'GET',
      url: '/api/v1/probe-errors/http-error',
    });
    const internalHttpErrorRes = await app.inject({
      method: 'GET',
      url: '/api/v1/probe-errors/internal-http-error',
    });
    const plainErrorRes = await app.inject({
      method: 'GET',
      url: '/api/v1/probe-errors/plain-error',
    });

    // Assert
    assert.equal(customMsgRes.statusCode, HttpStatus.OK);
    const customMsgBody = customMsgRes.json<ApiSuccessResponse<{ accepted: boolean }>>();
    assert.equal(customMsgBody.success, true);
    assert.equal(customMsgBody.statusCode, HttpStatus.OK);
    assert.equal(customMsgBody.message, 'Probe custom message');
    assert.deepEqual(customMsgBody.data, { accepted: true });
    assert.equal(customMsgBody.error, null);

    assert.equal(appErrorRes.statusCode, HttpStatus.UNPROCESSABLE_ENTITY);
    const appBody = appErrorRes.json<ApiErrorResponse>();
    assert.equal(appBody.success, false);
    assert.equal(appBody.statusCode, HttpStatus.UNPROCESSABLE_ENTITY);
    assert.equal(appBody.error.code, 'INSUFFICIENT_FUNDS');
    assert.equal(appBody.message, 'Account balance is insufficient');
    assert.deepEqual(appBody.error.details, { available: 100 });
    assert.equal(appBody.data, null);
    assert.equal(appBody.path, '/api/v1/probe-errors/app-error');
    assert.ok(!Number.isNaN(Date.parse(appBody.timestamp)));

    assert.equal(httpErrorRes.statusCode, HttpStatus.FORBIDDEN);
    const httpBody = httpErrorRes.json<ApiErrorResponse>();
    assert.equal(httpBody.success, false);
    assert.equal(httpBody.statusCode, HttpStatus.FORBIDDEN);
    assert.equal(httpBody.error.code, 'FORBIDDEN');
    assert.equal(httpBody.message, 'Operation forbidden');
    assert.equal(httpBody.data, null);
    assert.equal(httpBody.path, '/api/v1/probe-errors/http-error');

    assert.equal(internalHttpErrorRes.statusCode, HttpStatus.INTERNAL_SERVER_ERROR);
    const internalHttpBody = internalHttpErrorRes.json<ApiErrorResponse>();
    assert.equal(internalHttpBody.success, false);
    assert.equal(internalHttpBody.error.code, 'INTERNAL_ERROR');
    assert.equal(internalHttpBody.message, 'Server error occurred');
    assert.equal(internalHttpBody.data, null);
    assert.equal(internalHttpErrorRes.body.includes('sensitive-redis-credential-leak'), false);

    assert.equal(plainErrorRes.statusCode, HttpStatus.INTERNAL_SERVER_ERROR);
    const plainBody = plainErrorRes.json<ApiErrorResponse>();
    assert.equal(plainBody.success, false);
    assert.equal(plainBody.statusCode, HttpStatus.INTERNAL_SERVER_ERROR);
    assert.equal(plainBody.error.code, 'INTERNAL_ERROR');
    assert.equal(plainBody.message, 'Server error occurred');
    assert.equal(plainBody.data, null);
    assert.equal('details' in plainBody.error, false);
    assert.equal(plainBody.path, '/api/v1/probe-errors/plain-error');
    assert.equal(plainErrorRes.body.includes('sensitive-internal-db-password-leak'), false);
    assert.equal(plainErrorRes.body.includes('ErrorProbeTestController'), false);
  });

  it('generates x-request-id, echoes safe incoming x-request-id, rejects unsafe ones, and returns x-request-id on errors', async () => {
    // Arrange
    const app = await createE2eApp({}, [ErrorProbeTestController]);
    apps.push(app);
    const incomingId = 'client-req_987.v1';
    const unsafeId = 'invalid id with spaces and /slashes';
    const tooLongId = 'x'.repeat(65);

    // Act
    const generatedRes = await app.inject({ method: 'GET', url: '/health' });
    const echoedRes = await app.inject({
      method: 'GET',
      url: '/health',
      headers: { 'x-request-id': incomingId },
    });
    const unsafeRes = await app.inject({
      method: 'GET',
      url: '/health',
      headers: { 'x-request-id': unsafeId },
    });
    const tooLongRes = await app.inject({
      method: 'GET',
      url: '/health',
      headers: { 'x-request-id': tooLongId },
    });
    const echoedErrorRes = await app.inject({
      method: 'GET',
      url: '/api/v1/probe-errors/app-error',
      headers: { 'x-request-id': incomingId },
    });
    const generatedErrorRes = await app.inject({
      method: 'GET',
      url: '/api/v1/probe-errors/plain-error',
    });

    // Assert
    assert.match(String(generatedRes.headers['x-request-id']), UUID_REGEX);
    assert.equal(echoedRes.headers['x-request-id'], incomingId);
    assert.match(String(unsafeRes.headers['x-request-id']), UUID_REGEX);
    assert.notEqual(unsafeRes.headers['x-request-id'], unsafeId);
    assert.match(String(tooLongRes.headers['x-request-id']), UUID_REGEX);
    assert.notEqual(tooLongRes.headers['x-request-id'], tooLongId);

    assert.equal(echoedErrorRes.headers['x-request-id'], incomingId);
    assert.equal(echoedErrorRes.json<ApiErrorResponse>().error.code, 'INSUFFICIENT_FUNDS');

    const generatedErrorHeaderId = String(generatedErrorRes.headers['x-request-id']);
    assert.match(generatedErrorHeaderId, UUID_REGEX);
    assert.equal(generatedErrorRes.json<ApiErrorResponse>().error.code, 'INTERNAL_ERROR');
  });
});
