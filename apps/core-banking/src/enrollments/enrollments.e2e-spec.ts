import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { RequestMethod, VersioningType } from '@nestjs/common';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { Logger } from 'nestjs-pino';
import { AppModule } from '../app.module';
import type { ApiErrorResponse, ApiSuccessResponse } from '../common/result/api-result.types';
import { AppConfigService } from '../config/app-config.service';
import type { Env } from '../config/env.config';
import type { EnrollmentOtpResponse } from './enrollments.service';

function createMockConfigService(): {
  get: <K extends keyof Env>(key: K) => Env[K];
} {
  const values: Env = {
    NODE_ENV: 'development',
    HOST: '127.0.0.1',
    PORT: 4000,
    CLIENT_URL: 'http://localhost:3000',
    PANEL_URL: 'http://localhost:3001',
    CORS_ORIGINS: ['http://localhost:3000'],
    TRUST_PROXY: false,
    BODY_LIMIT: 1024 * 1024,
    LOG_LEVEL: 'silent',
    REDIS_HOST: 'localhost',
    REDIS_PORT: 6379,
    REDIS_PASSWORD: undefined,
    REDIS_DB: 0,
    REDIS_KEY_PREFIX: 'bluebank:',
  };

  return {
    get: <K extends keyof Env>(key: K): Env[K] => values[key],
  };
}

async function createEnrollmentsE2eApp(): Promise<NestFastifyApplication> {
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

  await app.init();
  await app.getHttpAdapter().getInstance().ready();

  return app;
}

describe('Enrollments API (e2e)', () => {
  const apps: NestFastifyApplication[] = [];

  afterEach(async () => {
    while (apps.length > 0) {
      const app = apps.pop();
      if (app) {
        await app.close();
      }
    }
  });

  it('POST /api/v1/enrollments/otp generates a 6-digit OTP for a valid Iranian mobile number', async () => {
    // Arrange
    const app = await createEnrollmentsE2eApp();
    apps.push(app);

    // Act
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/enrollments/otp',
      payload: { phoneNumber: '+98 912 345 6789' },
    });

    // Assert
    assert.equal(response.statusCode, 201);
    const body = response.json<ApiSuccessResponse<EnrollmentOtpResponse>>();
    assert.equal(body.success, true);
    assert.equal(body.statusCode, 201);
    assert.equal(body.error, null);
    assert.equal(body.data.phoneNumber, '09123456789');
    assert.match(body.data.otp, /^\d{6}$/);
  });

  it('POST /api/v1/enrollments/otp returns 400 VALIDATION_FAILED for an invalid Iranian mobile number', async () => {
    // Arrange
    const app = await createEnrollmentsE2eApp();
    apps.push(app);

    // Act
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/enrollments/otp',
      payload: { phoneNumber: '02112345678' },
    });

    // Assert
    assert.equal(response.statusCode, 400);
    const body = response.json<ApiErrorResponse>();
    assert.equal(body.success, false);
    assert.equal(body.statusCode, 400);
    assert.equal(body.data, null);
    assert.equal(body.error.code, 'VALIDATION_FAILED');
    assert.equal(body.path, '/api/v1/enrollments/otp');
    assert.ok(Array.isArray(body.error.details));
    assert.equal((body.error.details as Array<{ path: string }>)[0].path, 'phoneNumber');
  });
});
