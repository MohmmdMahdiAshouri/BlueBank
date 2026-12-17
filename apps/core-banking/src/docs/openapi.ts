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

const EXAMPLE_PATH = '/api/v1/enrollments/challenge';
const EXAMPLE_TIMESTAMP = '2026-12-01T00:00:00.000Z';

const validationErrorDetailSchema = z.object({
  path: z.string().meta({ example: 'phoneNumber' }),
  message: z.string().meta({ example: 'شماره موبایل باید یک شماره همراه معتبر ایرانی باشد' }),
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

export function createApiSuccessOpenApiSchema(options: {
  statusCode: number;
  message: string;
  dataSchema?: SchemaObject;
}): SchemaObject {
  return {
    type: 'object',
    properties: {
      success: { type: 'boolean', enum: [true], example: true },
      statusCode: { type: 'integer', example: options.statusCode },
      message: { type: 'string', example: options.message },
      data: options.dataSchema ?? { nullable: true, example: null },
      error: { type: 'object', nullable: true, example: null },
      path: { type: 'string', example: EXAMPLE_PATH },
      timestamp: { type: 'string', format: 'date-time', example: EXAMPLE_TIMESTAMP },
    },
    required: ['success', 'statusCode', 'message', 'data', 'error', 'path', 'timestamp'],
    additionalProperties: false,
  };
}

function createApiErrorOpenApiSchema(options: {
  statusCode: number;
  code: string;
  message: string;
  detailsSchema?: SchemaObject;
  requireDetails?: boolean;
}): SchemaObject {
  const errorRequired = options.requireDetails ? ['code', 'details'] : ['code'];

  return {
    type: 'object',
    properties: {
      success: { type: 'boolean', enum: [false], example: false },
      statusCode: { type: 'integer', example: options.statusCode },
      message: { type: 'string', example: options.message },
      data: { nullable: true, example: null },
      error: {
        type: 'object',
        properties: {
          code: { type: 'string', example: options.code },
          ...(options.detailsSchema ? { details: options.detailsSchema } : { details: {} }),
        },
        required: errorRequired,
        additionalProperties: false,
      },
      path: { type: 'string', example: EXAMPLE_PATH },
      timestamp: { type: 'string', format: 'date-time', example: EXAMPLE_TIMESTAMP },
    },
    required: ['success', 'statusCode', 'message', 'data', 'error', 'path', 'timestamp'],
    additionalProperties: false,
  };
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
      'Server error occurred',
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
    [OPENAPI_COMPONENT_SCHEMAS.API_ERROR_RESPONSE]: createApiErrorOpenApiSchema({
      statusCode: 500,
      code: 'INTERNAL_ERROR',
      message: 'Server error occurred',
    }),
    [OPENAPI_COMPONENT_SCHEMAS.VALIDATION_ERROR_RESPONSE]: createApiErrorOpenApiSchema({
      statusCode: 400,
      code: 'VALIDATION_FAILED',
      message: 'Validation failed',
      detailsSchema: {
        type: 'array',
        items: zodToOpenApiSchema(validationErrorDetailSchema, 'output'),
      },
      requireDetails: true,
    }),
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
    .addTag(
      'Enrollments',
      'Customer enrollment lifecycle, OTP challenge, and onboarding profile steps',
    )
    .addTag('Auth', 'Customer authentication, DPoP tokens, JWKS, and session lifecycle')
    .addTag('Passkeys', 'WebAuthn biometric passkey registration and passwordless login')
    .addTag('Step-Up Authentication', 'Biometric Step-Up with Dynamic Linking')
    .addTag('Account Recovery', 'Phone-based username and password recovery')
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'DPoP',
        bearerFormat: 'JWT',
        description: 'DPoP-bound Access Token (`Authorization: DPoP <access_token>`)',
      },
      'DPoPAuth',
    )
    .addApiKey(
      {
        type: 'apiKey',
        in: 'header',
        name: 'DPoP',
        description: 'RFC 9449 DPoP proof JWT',
      },
      'DPoPProof',
    )
    .addApiKey(
      {
        type: 'apiKey',
        in: 'header',
        name: 'X-Step-Up-Token',
        description: 'Single-use Step-Up verification token bound to action and payload',
      },
      'StepUpToken',
    )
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
