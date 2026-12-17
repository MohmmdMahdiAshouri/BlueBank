import 'reflect-metadata';
import type { IncomingMessage } from 'node:http';
import fastifyCookie from '@fastify/cookie';
import fastifyMultipart from '@fastify/multipart';
import { Logger, RequestMethod, VersioningType } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { Logger as PinoNestLogger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { AppConfigModule } from './config/app-config.module';
import { AppConfigService } from './config/app-config.service';
import { setupApiDocs } from './docs/openapi';
import { resolveRequestId } from './common/logging/request-id';

async function bootstrap() {
  const configContext = await NestFactory.createApplicationContext(AppConfigModule, {
    logger: ['error', 'warn'],
  });
  const bootstrapConfig = configContext.get(AppConfigService);
  const trustProxy = bootstrapConfig.get('TRUST_PROXY');
  const bodyLimit = bootstrapConfig.get('BODY_LIMIT');
  await configContext.close();

  const fastifyAdapter = new FastifyAdapter({
    logger: false,
    requestIdHeader: false,
    genReqId: (req: IncomingMessage) => resolveRequestId(req.headers['x-request-id']),
    trustProxy,
    bodyLimit,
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

  const app = await NestFactory.create<NestFastifyApplication>(AppModule, fastifyAdapter, {
    bufferLogs: true,
  });

  await app.register(fastifyCookie);
  await app.register(fastifyMultipart, {
    throwFileSizeLimit: true,
    limits: {
      files: 1,
      fields: 0,
      fileSize: 20 * 1024 * 1024,
    },
  });
  app.enableShutdownHooks();
  app.useLogger(app.get(PinoNestLogger));

  app.setGlobalPrefix('api', {
    exclude: [{ path: 'health', method: RequestMethod.GET }],
  });

  app.enableVersioning({
    type: VersioningType.URI,
    defaultVersion: '1',
  });

  const config = app.get(AppConfigService);

  app.enableCors({
    origin: config.get('CORS_ORIGINS'),
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    credentials: true,
  });

  const docsEnabled = config.get('NODE_ENV') !== 'production';
  if (docsEnabled) {
    setupApiDocs(app);
  }

  const host = config.get('HOST');
  const port = config.get('PORT');

  await app.listen({ port, host });
  const bootstrapLogger = new Logger('Bootstrap');
  bootstrapLogger.log(`BlueBank Core-Banking service (Fastify) running on: http://${host}:${port}`);
  if (docsEnabled) {
    bootstrapLogger.log(
      `Scalar API Reference available at: http://${host}:${port}/docs (OpenAPI JSON: /openapi.json)`,
    );
  }
}

void bootstrap();
