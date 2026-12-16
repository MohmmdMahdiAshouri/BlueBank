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

    assert.equal(spec.info.title, 'BlueBank Core Banking API');
    assert.ok(spec.components?.schemas?.[OPENAPI_COMPONENT_SCHEMAS.API_ERROR_RESPONSE]);
    assert.ok(spec.components?.schemas?.[OPENAPI_COMPONENT_SCHEMAS.VALIDATION_ERROR_RESPONSE]);
    assert.ok(healthGet?.responses['200']);
    assert.equal(healthGet?.responses['400'], undefined);
    assert.ok(healthGet?.responses['500']);
    assert.ok(healthGet?.responses['503']);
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
    assert.deepEqual(challenge400?.content?.['application/json']?.schema, {
      $ref: `#/components/schemas/${OPENAPI_COMPONENT_SCHEMAS.VALIDATION_ERROR_RESPONSE}`,
    });
    assert.deepEqual(challenge429?.content?.['application/json']?.schema, {
      $ref: `#/components/schemas/${OPENAPI_COMPONENT_SCHEMAS.API_ERROR_RESPONSE}`,
    });
    assert.ok(challenge429?.headers?.['x-request-id']);
    assert.deepEqual(challenge500?.content?.['application/json']?.schema, {
      $ref: `#/components/schemas/${OPENAPI_COMPONENT_SCHEMAS.API_ERROR_RESPONSE}`,
    });
    assert.ok(challenge500?.headers?.['x-request-id']);
    assert.ok(verifyPost?.requestBody);
    assert.ok(verify200);
    assert.deepEqual(verify400?.content?.['application/json']?.schema, {
      $ref: `#/components/schemas/${OPENAPI_COMPONENT_SCHEMAS.VALIDATION_ERROR_RESPONSE}`,
    });
    assert.deepEqual(verify422?.content?.['application/json']?.schema, {
      $ref: `#/components/schemas/${OPENAPI_COMPONENT_SCHEMAS.API_ERROR_RESPONSE}`,
    });
    assert.deepEqual(verify500?.content?.['application/json']?.schema, {
      $ref: `#/components/schemas/${OPENAPI_COMPONENT_SCHEMAS.API_ERROR_RESPONSE}`,
    });
    assert.ok(verify422?.headers?.['x-request-id']);
    assert.equal(spec.paths['/api/v1/enrollments/me'], undefined);
    assert.ok(occupationsGet?.responses['200']);
    assert.ok(stateGet?.responses['200']);
    assert.ok(stateGet?.responses['400']);
    assert.ok(stateGet?.responses['404']);
    assert.equal((stateGet?.parameters?.[0] as ParameterObject | undefined)?.name, 'publicId');
    for (const stepOp of [
      nationalCodePut,
      fullNamePut,
      birthDatePut,
      referralCodePut,
      usernamePut,
      passwordPut,
      occupationPut,
    ]) {
      assert.ok(stepOp?.requestBody);
      assert.ok(stepOp?.responses['200']);
      assert.ok(stepOp?.responses['400']);
      assert.ok(stepOp?.responses['404']);
      assert.ok(stepOp?.responses['409']);
      assert.ok(stepOp?.responses['410']);
      assert.equal((stepOp?.parameters?.[0] as ParameterObject | undefined)?.name, 'publicId');
    }
    assert.ok(passwordPut?.responses['429']);
    assert.ok(occupationPut?.responses['422']);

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
    assert.ok(videoPut?.responses['400']);
    assert.ok(videoPut?.responses['404']);
    assert.ok(videoPut?.responses['409']);
    assert.ok(videoPut?.responses['410']);
    assert.ok(videoPut?.responses['413']);
    assert.ok(videoPut?.responses['415']);
    assert.ok(videoPut?.responses['429']);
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
