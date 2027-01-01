import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { RequestMethod, VersioningType } from '@nestjs/common';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { OpenAPIObject, ParameterObject, ResponseObject, SchemaObject } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { Logger } from 'nestjs-pino';
import { AppModule } from '../app.module';
import { AppConfigService } from '../config/app-config.service';
import { validateEnv, type Env } from '../config/env.config';
import { OPENAPI_COMPONENT_SCHEMAS, setupApiDocs } from './openapi';

function createMockConfigService(): {
  get: <K extends keyof Env>(key: K) => Env[K];
} {
  const values: Env = {
    ...validateEnv({}),
    NODE_ENV: 'development',
    HOST: '127.0.0.1',
    PORT: 4000,
    CLIENT_URL: 'http://localhost:3000',
    PANEL_URL: 'http://localhost:3001',
    CORS_ORIGINS: ['http://localhost:3000'],
    TRUST_PROXY: false,
    BODY_LIMIT: 1024 * 1024,
    LOG_LEVEL: 'silent',
    DATABASE_URL: 'postgresql://bluebank:bluebank@localhost:5432/bluebank',
    REDIS_HOST: 'localhost',
    REDIS_PORT: 6379,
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
  };

  return {
    get: <K extends keyof Env>(key: K): Env[K] => values[key],
  };
}

async function createDocsE2eApp(): Promise<NestFastifyApplication> {
  const mockConfig = createMockConfigService();
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  })
    .overrideProvider(AppConfigService)
    .useValue(mockConfig)
    .compile();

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
  setupApiDocs(app);

  await app.init();
  await app.getHttpAdapter().getInstance().ready();

  return app;
}

describe('OpenAPI & Scalar API Reference (e2e)', () => {
  const apps: NestFastifyApplication[] = [];

  afterEach(async () => {
    while (apps.length > 0) {
      const app = apps.pop();
      if (app) {
        await app.close();
      }
    }
  });

  it('serves the OpenAPI 3.0 specification with Health and Enrollments challenge route at GET /openapi.json', async () => {
    // Arrange
    const app = await createDocsE2eApp();
    apps.push(app);

    // Act
    const response = await app.inject({ method: 'GET', url: '/openapi.json' });

    // Assert
    assert.equal(response.statusCode, 200);
    const spec = response.json<OpenAPIObject>();
    const healthGet = spec.paths['/health']?.get;
    const challengePost = spec.paths['/api/v1/enrollments/challenge']?.post;
    const challenge200 = challengePost?.responses['200'] as ResponseObject | undefined;
    const challenge400 = challengePost?.responses['400'] as ResponseObject | undefined;
    const challenge429 = challengePost?.responses['429'] as ResponseObject | undefined;
    const challenge500 = challengePost?.responses['500'] as ResponseObject | undefined;
    const challenge200Schema = challenge200?.content?.['application/json']?.schema as
      SchemaObject | undefined;
    const verifyPost = spec.paths['/api/v1/enrollments/verify']?.post;
    const verify200 = verifyPost?.responses['200'] as ResponseObject | undefined;
    const verify400 = verifyPost?.responses['400'] as ResponseObject | undefined;
    const verify422 = verifyPost?.responses['422'] as ResponseObject | undefined;
    const verify500 = verifyPost?.responses['500'] as ResponseObject | undefined;
    const stateGet = spec.paths['/api/v1/enrollments/{publicId}']?.get;
    const occupationsGet = spec.paths['/api/v1/enrollments/occupations']?.get;
    const nationalCodePut = spec.paths['/api/v1/enrollments/{publicId}/national-code']?.put;
    const fullNamePut = spec.paths['/api/v1/enrollments/{publicId}/full-name']?.put;
    const birthDatePut = spec.paths['/api/v1/enrollments/{publicId}/birth-date']?.put;
    const referralCodePut = spec.paths['/api/v1/enrollments/{publicId}/referral-code']?.put;
    const usernamePut = spec.paths['/api/v1/enrollments/{publicId}/username']?.put;
    const passwordPut = spec.paths['/api/v1/enrollments/{publicId}/password']?.put;
    const occupationPut = spec.paths['/api/v1/enrollments/{publicId}/occupation']?.put;
    const videoPut = spec.paths['/api/v1/enrollments/{publicId}/video']?.put;

    const assertErrorCodeEnum = (
      response: ResponseObject | undefined,
      baseComponentName: string,
      expectedCodes: string[],
    ) => {
      assert.deepEqual(response?.content?.['application/json']?.schema, {
        allOf: [
          { $ref: `#/components/schemas/${baseComponentName}` },
          {
            type: 'object',
            properties: {
              error: {
                type: 'object',
                properties: {
                  code: { type: 'string', enum: expectedCodes },
                },
                required: ['code'],
              },
            },
            required: ['error'],
          },
        ],
      });
    };

    assert.equal(spec.info.title, 'BlueBank Core Banking API');
    assert.ok(spec.components?.schemas?.[OPENAPI_COMPONENT_SCHEMAS.API_ERROR_RESPONSE]);
    assert.ok(spec.components?.schemas?.[OPENAPI_COMPONENT_SCHEMAS.VALIDATION_ERROR_RESPONSE]);
    assert.ok(spec.components?.schemas?.EnrollmentState);
    assert.ok(spec.components?.schemas?.EnrollmentOccupationList);
    assert.ok(spec.components?.schemas?.LoginResponse);
    assert.ok(spec.components?.schemas?.AuthMeResponse);
    assert.ok(spec.components?.securitySchemes?.bearer);
    assert.ok(spec.paths['/api/v1/auth/login']?.post);
    assert.ok(spec.paths['/api/v1/auth/me']?.get);
    assert.deepEqual(spec.paths['/api/v1/auth/me']?.get?.security, [{ bearer: [] }]);
    assert.deepEqual(
      (verify200?.content?.['application/json']?.schema as SchemaObject | undefined)?.properties
        ?.data,
      { $ref: '#/components/schemas/EnrollmentState' },
    );
    assert.deepEqual(
      (spec.components?.schemas?.[OPENAPI_COMPONENT_SCHEMAS.API_ERROR_CODE] as SchemaObject)?.enum,
      [
        'AUTH_TOKEN_INVALID',
        'BAD_REQUEST',
        'CHALLENGE_COOLDOWN_ACTIVE',
        'CHALLENGE_HOURLY_LIMIT_EXCEEDED',
        'DATABASE_UNAVAILABLE',
        'ENROLLMENT_ALREADY_ACTIVE',
        'ENROLLMENT_CHANGED',
        'ENROLLMENT_EXPIRED',
        'ENROLLMENT_LOCKED',
        'ENROLLMENT_NOT_FOUND',
        'ENROLLMENT_STEP_NOT_ALLOWED',
        'INTERNAL_ERROR',
        'INVALID_CREDENTIALS',
        'INVALID_OCCUPATION',
        'INVALID_OR_EXPIRED_OTP',
        'NATIONAL_CODE_TAKEN',
        'OTP_VERIFY_ATTEMPTS_EXCEEDED',
        'PAYLOAD_TOO_LARGE',
        'RATE_LIMITED',
        'UNSUPPORTED_MEDIA_TYPE',
        'USERNAME_TAKEN',
        'USER_DISABLED',
        'USER_NOT_FOUND',
        'VALIDATION_FAILED',
        'VIDEO_REQUIRED',
        'VIDEO_TOO_LARGE',
        'VIDEO_TYPE_NOT_ALLOWED',
      ],
    );
    assert.ok(healthGet?.responses['200']);
    assert.equal(healthGet?.responses['400'], undefined);
    assert.ok(healthGet?.responses['500']);
    assertErrorCodeEnum(
      healthGet?.responses['503'] as ResponseObject | undefined,
      OPENAPI_COMPONENT_SCHEMAS.API_ERROR_RESPONSE,
      ['DATABASE_UNAVAILABLE'],
    );
    assert.equal(spec.paths['/api/v1/enrollments/otp'], undefined);
    assert.ok(challengePost?.requestBody);
    assert.ok(challenge200);
    assert.deepEqual(challenge200Schema?.required, [
      'success',
      'statusCode',
      'message',
      'data',
      'error',
      'path',
      'timestamp',
    ]);
    assertErrorCodeEnum(challenge400, OPENAPI_COMPONENT_SCHEMAS.VALIDATION_ERROR_RESPONSE, [
      'VALIDATION_FAILED',
    ]);
    assertErrorCodeEnum(challenge429, OPENAPI_COMPONENT_SCHEMAS.API_ERROR_RESPONSE, [
      'RATE_LIMITED',
      'CHALLENGE_COOLDOWN_ACTIVE',
      'OTP_VERIFY_ATTEMPTS_EXCEEDED',
      'CHALLENGE_HOURLY_LIMIT_EXCEEDED',
    ]);
    assert.ok(challenge429?.headers?.['x-request-id']);
    assert.deepEqual(challenge500?.content?.['application/json']?.schema, {
      $ref: `#/components/schemas/${OPENAPI_COMPONENT_SCHEMAS.API_ERROR_RESPONSE}`,
    });
    assert.ok(challenge500?.headers?.['x-request-id']);
    assert.ok(verifyPost?.requestBody);
    assert.ok(verify200);
    assertErrorCodeEnum(verify400, OPENAPI_COMPONENT_SCHEMAS.VALIDATION_ERROR_RESPONSE, [
      'VALIDATION_FAILED',
    ]);
    assertErrorCodeEnum(
      verifyPost?.responses['409'] as ResponseObject | undefined,
      OPENAPI_COMPONENT_SCHEMAS.API_ERROR_RESPONSE,
      ['ENROLLMENT_ALREADY_ACTIVE'],
    );
    assertErrorCodeEnum(verify422, OPENAPI_COMPONENT_SCHEMAS.API_ERROR_RESPONSE, [
      'INVALID_OR_EXPIRED_OTP',
    ]);
    assertErrorCodeEnum(
      verifyPost?.responses['429'] as ResponseObject | undefined,
      OPENAPI_COMPONENT_SCHEMAS.API_ERROR_RESPONSE,
      ['RATE_LIMITED', 'OTP_VERIFY_ATTEMPTS_EXCEEDED'],
    );
    assert.deepEqual(verify500?.content?.['application/json']?.schema, {
      $ref: `#/components/schemas/${OPENAPI_COMPONENT_SCHEMAS.API_ERROR_RESPONSE}`,
    });
    assert.ok(verify422?.headers?.['x-request-id']);
    assert.equal(spec.paths['/api/v1/enrollments/me'], undefined);
    assert.ok(occupationsGet?.responses['200']);
    assertErrorCodeEnum(
      occupationsGet?.responses['429'] as ResponseObject | undefined,
      OPENAPI_COMPONENT_SCHEMAS.API_ERROR_RESPONSE,
      ['RATE_LIMITED'],
    );
    assert.ok(stateGet?.responses['200']);
    assertErrorCodeEnum(
      stateGet?.responses['400'] as ResponseObject | undefined,
      OPENAPI_COMPONENT_SCHEMAS.VALIDATION_ERROR_RESPONSE,
      ['VALIDATION_FAILED'],
    );
    assertErrorCodeEnum(
      stateGet?.responses['404'] as ResponseObject | undefined,
      OPENAPI_COMPONENT_SCHEMAS.API_ERROR_RESPONSE,
      ['ENROLLMENT_NOT_FOUND'],
    );
    assertErrorCodeEnum(
      stateGet?.responses['429'] as ResponseObject | undefined,
      OPENAPI_COMPONENT_SCHEMAS.API_ERROR_RESPONSE,
      ['RATE_LIMITED'],
    );
    assert.equal((stateGet?.parameters?.[0] as ParameterObject | undefined)?.name, 'publicId');
    for (const [stepOp, extraConflictCodes] of [
      [nationalCodePut, ['NATIONAL_CODE_TAKEN']],
      [fullNamePut, []],
      [birthDatePut, []],
      [referralCodePut, []],
      [usernamePut, ['USERNAME_TAKEN']],
      [passwordPut, []],
      [occupationPut, []],
    ] as const) {
      assert.ok(stepOp?.requestBody);
      assert.ok(stepOp?.responses['200']);
      assertErrorCodeEnum(
        stepOp?.responses['400'] as ResponseObject | undefined,
        OPENAPI_COMPONENT_SCHEMAS.VALIDATION_ERROR_RESPONSE,
        ['VALIDATION_FAILED'],
      );
      assertErrorCodeEnum(
        stepOp?.responses['404'] as ResponseObject | undefined,
        OPENAPI_COMPONENT_SCHEMAS.API_ERROR_RESPONSE,
        ['ENROLLMENT_NOT_FOUND'],
      );
      assertErrorCodeEnum(
        stepOp?.responses['409'] as ResponseObject | undefined,
        OPENAPI_COMPONENT_SCHEMAS.API_ERROR_RESPONSE,
        [
          ...extraConflictCodes,
          'ENROLLMENT_STEP_NOT_ALLOWED',
          'ENROLLMENT_LOCKED',
          'ENROLLMENT_CHANGED',
        ],
      );
      assertErrorCodeEnum(
        stepOp?.responses['410'] as ResponseObject | undefined,
        OPENAPI_COMPONENT_SCHEMAS.API_ERROR_RESPONSE,
        ['ENROLLMENT_EXPIRED'],
      );
      assertErrorCodeEnum(
        stepOp?.responses['429'] as ResponseObject | undefined,
        OPENAPI_COMPONENT_SCHEMAS.API_ERROR_RESPONSE,
        ['RATE_LIMITED'],
      );
      assert.equal((stepOp?.parameters?.[0] as ParameterObject | undefined)?.name, 'publicId');
    }
    assertErrorCodeEnum(
      occupationPut?.responses['422'] as ResponseObject | undefined,
      OPENAPI_COMPONENT_SCHEMAS.API_ERROR_RESPONSE,
      ['INVALID_OCCUPATION'],
    );

    assert.ok(videoPut?.requestBody);
    const videoRequestBody = videoPut?.requestBody as {
      content?: Record<string, { schema?: SchemaObject }>;
    };
    assert.ok(videoRequestBody.content?.['multipart/form-data']);
    assert.equal(
      (
        videoRequestBody.content?.['multipart/form-data']?.schema?.properties?.video as
          SchemaObject | undefined
      )?.format,
      'binary',
    );
    assert.ok(videoPut?.responses['200']);
    assertErrorCodeEnum(
      videoPut?.responses['400'] as ResponseObject | undefined,
      OPENAPI_COMPONENT_SCHEMAS.API_ERROR_RESPONSE,
      ['VALIDATION_FAILED', 'VIDEO_REQUIRED'],
    );
    assertErrorCodeEnum(
      videoPut?.responses['404'] as ResponseObject | undefined,
      OPENAPI_COMPONENT_SCHEMAS.API_ERROR_RESPONSE,
      ['ENROLLMENT_NOT_FOUND'],
    );
    assertErrorCodeEnum(
      videoPut?.responses['409'] as ResponseObject | undefined,
      OPENAPI_COMPONENT_SCHEMAS.API_ERROR_RESPONSE,
      ['ENROLLMENT_STEP_NOT_ALLOWED', 'ENROLLMENT_LOCKED', 'ENROLLMENT_CHANGED'],
    );
    assertErrorCodeEnum(
      videoPut?.responses['410'] as ResponseObject | undefined,
      OPENAPI_COMPONENT_SCHEMAS.API_ERROR_RESPONSE,
      ['ENROLLMENT_EXPIRED'],
    );
    assertErrorCodeEnum(
      videoPut?.responses['413'] as ResponseObject | undefined,
      OPENAPI_COMPONENT_SCHEMAS.API_ERROR_RESPONSE,
      ['VIDEO_TOO_LARGE'],
    );
    assertErrorCodeEnum(
      videoPut?.responses['415'] as ResponseObject | undefined,
      OPENAPI_COMPONENT_SCHEMAS.API_ERROR_RESPONSE,
      ['VIDEO_TYPE_NOT_ALLOWED'],
    );
    assertErrorCodeEnum(
      videoPut?.responses['429'] as ResponseObject | undefined,
      OPENAPI_COMPONENT_SCHEMAS.API_ERROR_RESPONSE,
      ['RATE_LIMITED'],
    );
    assert.equal((videoPut?.parameters?.[0] as ParameterObject | undefined)?.name, 'publicId');
  });

  it('serves the interactive Scalar UI at GET /docs', async () => {
    // Arrange
    const app = await createDocsE2eApp();
    apps.push(app);

    // Act
    const response = await app.inject({ method: 'GET', url: '/docs' });

    // Assert
    assert.equal(response.statusCode, 200);
    assert.match(String(response.headers['content-type']), /text\/html/);
    assert.ok(response.body.includes('@scalar/api-reference'));
    assert.ok(response.body.includes('/api/v1/enrollments/challenge'));
    assert.ok(response.body.includes('/api/v1/enrollments/verify'));
  });
});
