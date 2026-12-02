import type { INestApplication } from '@nestjs/common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import {
  DocumentBuilder,
  SwaggerModule,
  type OpenAPIObject,
  type OperationObject,
  type PathItemObject,
  type ReferenceObject,
  type ResponseObject,
  type SchemaObject,
} from '@nestjs/swagger';
import { apiReference } from '@scalar/nestjs-api-reference';
import { z } from 'zod';

export const OPENAPI_COMPONENT_SCHEMAS = {
  API_ERROR_RESPONSE: 'ApiErrorResponse',
  VALIDATION_ERROR_RESPONSE: 'ValidationErrorResponse',
} as const;

const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete', 'options', 'head'] as const;

const validationErrorDetailSchema = z.object({
  path: z.string().meta({ example: 'phoneNumber' }),
  message: z.string().meta({ example: 'Phone number must be a valid Iranian mobile number' }),
});

const apiErrorResponseSchema = z.object({
  statusCode: z.number().int().meta({ example: 500 }),
  error: z.string().meta({ example: 'INTERNAL_ERROR' }),
  message: z.string().meta({ example: 'Internal server error' }),
  details: z.unknown().optional(),
  path: z.string().meta({ example: '/api/v1/enrollments/otp' }),
  timestamp: z.iso.datetime().meta({ example: '2026-12-01T00:00:00.000Z' }),
});

const validationErrorResponseSchema = z.object({
  statusCode: z.number().int().meta({ example: 400 }),
  error: z.string().meta({ example: 'VALIDATION_FAILED' }),
  message: z.string().meta({ example: 'Validation failed' }),
  details: z.array(validationErrorDetailSchema),
  path: z.string().meta({ example: '/api/v1/enrollments/otp' }),
  timestamp: z.iso.datetime().meta({ example: '2026-12-01T00:00:00.000Z' }),
});

export function openApiComponentRef(schemaName: string): SchemaObject & Partial<ReferenceObject> {
  return {
    $ref: `#/components/schemas/${schemaName}`,
  };
}

export function zodToOpenApiSchema(
  schema: z.ZodType,
  io: 'input' | 'output' = 'input',
): SchemaObject {
  const jsonSchema = z.toJSONSchema(schema, {
    io,
    target: 'openapi-3.0',
  });
  const { $schema: _ignored, ...openApiSchema } = jsonSchema;
  void _ignored;

  return openApiSchema as SchemaObject;
}

function createJsonComponentResponse(description: string, schemaName: string): ResponseObject {
  return {
    description,
    content: {
      'application/json': {
        schema: { $ref: `#/components/schemas/${schemaName}` },
      },
    },
  };
}

function isReferenceObject(
  value: ResponseObject | ReferenceObject | undefined,
): value is ReferenceObject {
  return value !== undefined && '$ref' in value;
}

function attachSharedResponseDefaults(operation: OperationObject): void {
  if (operation.requestBody && !operation.responses['400']) {
    operation.responses['400'] = createJsonComponentResponse(
      'Request validation failed',
      OPENAPI_COMPONENT_SCHEMAS.VALIDATION_ERROR_RESPONSE,
    );
  }

  if (!operation.responses['500']) {
    operation.responses['500'] = createJsonComponentResponse(
      'Internal server error',
      OPENAPI_COMPONENT_SCHEMAS.API_ERROR_RESPONSE,
    );
  }

  for (const response of Object.values(operation.responses)) {
    if (!response || isReferenceObject(response)) {
      continue;
    }

    response.headers = {
      'x-request-id': {
        description: 'Request correlation ID',
        schema: { type: 'string' },
      },
      ...response.headers,
    };
  }
}

export function enrichOpenApiDocument(document: OpenAPIObject): OpenAPIObject {
  document.components ??= {};
  document.components.schemas = {
    [OPENAPI_COMPONENT_SCHEMAS.API_ERROR_RESPONSE]: zodToOpenApiSchema(
      apiErrorResponseSchema,
      'output',
    ),
    [OPENAPI_COMPONENT_SCHEMAS.VALIDATION_ERROR_RESPONSE]: zodToOpenApiSchema(
      validationErrorResponseSchema,
      'output',
    ),
    ...document.components.schemas,
  };

  for (const pathItem of Object.values(document.paths) as PathItemObject[]) {
    for (const method of HTTP_METHODS) {
      const operation = pathItem[method];
      if (operation) {
        attachSharedResponseDefaults(operation);
      }
    }
  }

  return document;
}

export function createOpenApiDocument(app: INestApplication): OpenAPIObject {
  const documentConfig = new DocumentBuilder()
    .setTitle('BlueBank Core Banking API')
    .setDescription('Core Banking HTTP API and interactive route testing with Scalar')
    .setVersion('1.0')
    .addTag('Health', 'Service health checks')
    .addTag('Enrollments', 'Customer mobile enrollment and OTP generation')
    .build();

  const document = SwaggerModule.createDocument(app, documentConfig);
  return enrichOpenApiDocument(document);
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
