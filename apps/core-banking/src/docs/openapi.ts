import type { INestApplication } from '@nestjs/common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import {
  DocumentBuilder,
  SwaggerModule,
  type OpenAPIObject,
  type SchemaObject,
} from '@nestjs/swagger';
import { apiReference } from '@scalar/nestjs-api-reference';
import { z } from 'zod';

export function zodToOpenApiSchema(schema: z.ZodType): SchemaObject {
  const jsonSchema = z.toJSONSchema(schema, {
    io: 'input',
    target: 'openapi-3.0',
  });
  const { $schema: _ignored, ...openApiSchema } = jsonSchema;
  void _ignored;

  return openApiSchema as SchemaObject;
}

export function createOpenApiDocument(app: INestApplication): OpenAPIObject {
  const documentConfig = new DocumentBuilder()
    .setTitle('BlueBank Core Banking API')
    .setDescription('Core Banking HTTP API and interactive route testing with Scalar')
    .setVersion('1.0')
    .addTag('Health', 'Service health checks')
    .addTag('Enrollments', 'Customer mobile enrollment and OTP generation')
    .build();

  return SwaggerModule.createDocument(app, documentConfig);
}

export function setupApiDocs(app: NestFastifyApplication): OpenAPIObject {
  const document = createOpenApiDocument(app);
  const fastify = app.getHttpAdapter().getInstance();

  fastify.get('/openapi.json', (_request, reply) => {
    reply.send(document);
  });

  app.use(
    '/docs',
    apiReference({
      pageTitle: 'BlueBank Core Banking API Reference',
      content: document,
      withFastify: true,
    }),
  );

  return document;
}
