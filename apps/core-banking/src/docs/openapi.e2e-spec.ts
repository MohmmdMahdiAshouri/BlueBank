import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { RequestMethod, VersioningType } from '@nestjs/common';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { OpenAPIObject } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { Logger } from 'nestjs-pino';
import { AppModule } from '../app.module';
import { AppConfigService } from '../config/app-config.service';
import type { Env } from '../config/env.config';
import { setupApiDocs } from './openapi';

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

  it('serves the OpenAPI 3.0 specification with Health and Enrollments routes at GET /openapi.json', async () => {
    // Arrange
    const app = await createDocsE2eApp();
    apps.push(app);

    // Act
    const response = await app.inject({ method: 'GET', url: '/openapi.json' });

    // Assert
    assert.equal(response.statusCode, 200);
    const spec = response.json<OpenAPIObject>();
    assert.equal(spec.info.title, 'BlueBank Core Banking API');
    assert.ok(spec.paths['/health']?.get);
    assert.ok(spec.paths['/api/v1/enrollments/otp']?.post);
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
    assert.ok(response.body.includes('/api/v1/enrollments/otp'));
  });
});
