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
  API_ERROR_CODE: 'ApiErrorCode',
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

export function createApiErrorResponseSchema(
  baseComponentName: string,
  codes?: readonly string[],
): SchemaObject & Partial<ReferenceObject> {
  if (!codes || codes.length === 0) {
    return openApiComponentRef(baseComponentName);
  }

  const uniqueCodes = Array.from(new Set(codes));

  return {
    allOf: [
      openApiComponentRef(baseComponentName),
      {
        type: 'object',
        properties: {
          error: {
            type: 'object',
            properties: {
              code: {
                type: 'string',
                enum: uniqueCodes,
              },
            },
            required: ['code'],
          },
        },
        required: ['error'],
      },
    ],
  };
}

function createApiErrorOpenApiSchema(options: {
  statusCode: number;
  code: string;
  codeEnum?: readonly string[];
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
          code: {
            type: 'string',
            ...(options.codeEnum ? { enum: [...options.codeEnum] } : {}),
            example: options.code,
          },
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

function extractErrorCodeEnum(schema: SchemaObject | ReferenceObject | undefined): string[] {
  if (!schema || !('allOf' in schema) || !Array.isArray(schema.allOf)) {
    return [];
  }

  const collected: string[] = [];
  for (const part of schema.allOf) {
    if (!part || '$ref' in part) {
      continue;
    }

    const errorSchema = part.properties?.error;
    if (!errorSchema || '$ref' in errorSchema) {
      continue;
    }

    const codeSchema = errorSchema.properties?.code;
    if (!codeSchema || '$ref' in codeSchema || !Array.isArray(codeSchema.enum)) {
      continue;
    }

    for (const value of codeSchema.enum) {
      if (typeof value === 'string') {
        collected.push(value);
      }
    }
  }

  return collected;
}

function collectApiErrorCodes(document: OpenAPIObject): string[] {
  const codes = new Set<string>([
    'INTERNAL_ERROR',
    'VALIDATION_FAILED',
    'BAD_REQUEST',
    'PAYLOAD_TOO_LARGE',
    'UNSUPPORTED_MEDIA_TYPE',
  ]);

  for (const pathItem of Object.values(document.paths) as PathItemObject[]) {
    for (const method of HTTP_METHODS) {
      const operation = pathItem[method];
      if (!operation) {
        continue;
      }

      for (const response of Object.values(operation.responses)) {
        if (!response || isReferenceObject(response)) {
          continue;
        }

        const jsonSchema = response.content?.['application/json']?.schema as
          SchemaObject | ReferenceObject | undefined;
        for (const code of extractErrorCodeEnum(jsonSchema)) {
          codes.add(code);
        }
      }
    }
  }

  return Array.from(codes).sort();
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

const DEFINITIONS_REF_PREFIX = '#/definitions/';
const COMPONENT_SCHEMAS_REF_PREFIX = '#/components/schemas/';

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hoistInlineDefinitions(
  node: unknown,
  componentSchemas: Record<string, SchemaObject | ReferenceObject>,
): void {
  if (Array.isArray(node)) {
    for (const item of node) {
      hoistInlineDefinitions(item, componentSchemas);
    }
    return;
  }

  if (!isPlainRecord(node)) {
    return;
  }

  if (isPlainRecord(node.definitions)) {
    for (const [name, definition] of Object.entries(node.definitions)) {
      hoistInlineDefinitions(definition, componentSchemas);
      if (!(name in componentSchemas) && isPlainRecord(definition)) {
        componentSchemas[name] = definition as SchemaObject | ReferenceObject;
      }
    }
    delete node.definitions;
  }

  if (typeof node.$ref === 'string' && node.$ref.startsWith(DEFINITIONS_REF_PREFIX)) {
    node.$ref = `${COMPONENT_SCHEMAS_REF_PREFIX}${node.$ref.slice(DEFINITIONS_REF_PREFIX.length)}`;
  }

  for (const value of Object.values(node)) {
    hoistInlineDefinitions(value, componentSchemas);
  }
}

export function enrichOpenApiDocument(document: OpenAPIObject): OpenAPIObject {
  document.components ??= {};
  const componentSchemas: Record<string, SchemaObject | ReferenceObject> = {
    ...(document.components.schemas ?? {}),
  };
  hoistInlineDefinitions(document.paths, componentSchemas);
  hoistInlineDefinitions(componentSchemas, componentSchemas);

  for (const pathItem of Object.values(document.paths) as PathItemObject[]) {
    for (const method of HTTP_METHODS) {
      const operation = pathItem[method];
      if (operation) {
        attachSharedResponseDefaults(operation);
      }
    }
  }

  const allErrorCodes = collectApiErrorCodes(document);

  document.components.schemas = {
    [OPENAPI_COMPONENT_SCHEMAS.API_ERROR_CODE]: {
      type: 'string',
      enum: allErrorCodes,
    },
    [OPENAPI_COMPONENT_SCHEMAS.API_ERROR_RESPONSE]: createApiErrorOpenApiSchema({
      statusCode: 500,
      code: 'INTERNAL_ERROR',
      message: 'خطای داخلی سرور رخ داده است',
    }),
    [OPENAPI_COMPONENT_SCHEMAS.VALIDATION_ERROR_RESPONSE]: createApiErrorOpenApiSchema({
      statusCode: 400,
      code: 'VALIDATION_FAILED',
      codeEnum: ['VALIDATION_FAILED'],
      message: 'اطلاعات ارسالی نامعتبر است',
      detailsSchema: {
        type: 'array',
        items: zodToOpenApiSchema(validationErrorDetailSchema, 'output'),
      },
      requireDetails: true,
    }),
    ...componentSchemas,
  };

  return document;
}

export function createOpenApiDocument(app: INestApplication): OpenAPIObject {
  const documentConfig = new DocumentBuilder()
    .setTitle('BlueBank Core Banking API')
    .setDescription('Core Banking HTTP API and interactive route testing with Scalar')
    .setVersion('1.0')
    .addTag('Health', 'Service health checks')
    .addTag('Auth', 'Authentication and current user endpoints')
    .addTag(
      'Enrollments',
      'Customer enrollment lifecycle, OTP challenge, and onboarding profile steps',
    )
    .addBearerAuth()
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
