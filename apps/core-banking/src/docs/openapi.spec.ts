import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Controller, Get, HttpStatus, Post } from '@nestjs/common';
import {
  DocumentBuilder,
  SwaggerModule,
  type OpenAPIObject,
  type ParameterObject,
  type SchemaObject,
} from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { z } from 'zod';
import { RESULT_MESSAGE_METADATA } from '../common/result/result.decorators';
import { ApiEndpoint } from './api-endpoint.decorator';
import { enrichOpenApiDocument, OPENAPI_COMPONENT_SCHEMAS, zodToOpenApiSchema } from './openapi';

const sampleRequestSchema = z.object({
  amount: z.coerce.number().int().positive().meta({ example: 1000 }),
});

const sampleResponseSchema = z
  .object({
    transactionId: z.string().meta({ example: 'tx_123' }),
  })
  .meta({ id: 'SampleTransaction' });

@Controller('probe-docs')
class DocsProbeController {
  @Get('ping')
  @ApiEndpoint({
    summary: 'Ping probe',
    response: { status: HttpStatus.NO_CONTENT, description: 'No content' },
    errors: [HttpStatus.NOT_FOUND],
  })
  ping(): void {}

  @Get('items/:itemId')
  @ApiEndpoint({
    summary: 'Get item probe',
    params: {
      itemId: z.uuid().meta({ description: 'Item UUID identifier' }),
    },
    response: { status: HttpStatus.OK, schema: sampleResponseSchema },
    errors: [
      { status: HttpStatus.BAD_REQUEST, codes: ['VALIDATION_FAILED'] },
      { status: HttpStatus.NOT_FOUND, codes: ['ITEM_NOT_FOUND', 'ITEM_NOT_FOUND'] },
    ],
  })
  getItem(): { transactionId: string } {
    return { transactionId: 'tx_123' };
  }

  @Post('upload')
  @ApiEndpoint({
    summary: 'Upload probe',
    response: { status: HttpStatus.OK },
    errors: [{ status: HttpStatus.BAD_REQUEST, codes: ['VALIDATION_FAILED', 'VIDEO_REQUIRED'] }],
  })
  upload(): void {}

  @Post('transfer')
  @ApiEndpoint({
    summary: 'Execute transfer',
    description: 'Transfers money between accounts.',
    deprecated: true,
    body: sampleRequestSchema,
    bodyDescription: 'Transfer payload',
    response: {
      status: HttpStatus.CREATED,
      description: 'Transfer created',
      message: 'Transfer executed successfully',
      schema: sampleResponseSchema,
    },
    errors: [
      { status: HttpStatus.BAD_REQUEST, description: 'Custom invalid payload' },
      HttpStatus.CONFLICT,
    ],
  })
  transfer(): { transactionId: string } {
    return { transactionId: 'tx_123' };
  }
}

describe('OpenAPI enrichment and @ApiEndpoint decorator', () => {
  it('converts Zod schemas cleanly with input/output modes and omits $schema', () => {
    // Arrange
    const schemaWithDefault = z.object({
      currency: z.string().default('IRR'),
    });

    // Act
    const inputSchema = zodToOpenApiSchema(schemaWithDefault, 'input');
    const outputSchema = zodToOpenApiSchema(schemaWithDefault, 'output');

    // Assert
    assert.equal('$schema' in inputSchema, false);
    assert.deepEqual(inputSchema.required, undefined);
    assert.deepEqual(outputSchema.required, ['currency']);
  });

  it('registers unified Result schemas and enriches paths without overwriting explicit errors', async () => {
    // Arrange
    const moduleRef = await Test.createTestingModule({
      controllers: [DocsProbeController],
    }).compile();
    const app = moduleRef.createNestApplication();
    await app.init();
    const rawDocument = SwaggerModule.createDocument(
      app,
      new DocumentBuilder().setTitle('Test API').setVersion('1.0').build(),
    );

    // Act
    const enriched: OpenAPIObject = enrichOpenApiDocument(rawDocument);
    const pingOp = enriched.paths['/probe-docs/ping']?.get;
    const itemOp = enriched.paths['/probe-docs/items/{itemId}']?.get;
    const itemParam = itemOp?.parameters?.[0] as ParameterObject | undefined;
    const transferOp = enriched.paths['/probe-docs/transfer']?.post;
    const apiErrorSchema = enriched.components?.schemas?.[
      OPENAPI_COMPONENT_SCHEMAS.API_ERROR_RESPONSE
    ] as SchemaObject | undefined;
    const validationErrorSchema = enriched.components?.schemas?.[
      OPENAPI_COMPONENT_SCHEMAS.VALIDATION_ERROR_RESPONSE
    ] as SchemaObject | undefined;
    const apiErrorCodeSchema = enriched.components?.schemas?.[
      OPENAPI_COMPONENT_SCHEMAS.API_ERROR_CODE
    ] as SchemaObject | undefined;
    const item400Schema = (
      itemOp?.responses['400'] as
        { content?: { 'application/json'?: { schema?: SchemaObject } } } | undefined
    )?.content?.['application/json']?.schema;
    const item404Schema = (
      itemOp?.responses['404'] as
        { content?: { 'application/json'?: { schema?: SchemaObject } } } | undefined
    )?.content?.['application/json']?.schema;
    const upload400Schema = (
      enriched.paths['/probe-docs/upload']?.post?.responses['400'] as
        { content?: { 'application/json'?: { schema?: SchemaObject } } } | undefined
    )?.content?.['application/json']?.schema;
    const transfer201Schema = (
      transferOp?.responses['201'] as
        { content?: { 'application/json'?: { schema?: SchemaObject } } } | undefined
    )?.content?.['application/json']?.schema;

    // Assert
    assert.ok(apiErrorSchema);
    assert.ok(validationErrorSchema);
    assert.ok(apiErrorCodeSchema);
    assert.deepEqual(apiErrorCodeSchema.enum, [
      'BAD_REQUEST',
      'INTERNAL_ERROR',
      'ITEM_NOT_FOUND',
      'PAYLOAD_TOO_LARGE',
      'UNSUPPORTED_MEDIA_TYPE',
      'VALIDATION_FAILED',
      'VIDEO_REQUIRED',
    ]);
    assert.deepEqual(
      (
        (validationErrorSchema.properties?.error as SchemaObject | undefined)?.properties?.code as
          SchemaObject | undefined
      )?.enum,
      ['VALIDATION_FAILED'],
    );
    assert.deepEqual(apiErrorSchema.required, [
      'success',
      'statusCode',
      'message',
      'data',
      'error',
      'path',
      'timestamp',
    ]);
    assert.deepEqual(validationErrorSchema.required, [
      'success',
      'statusCode',
      'message',
      'data',
      'error',
      'path',
      'timestamp',
    ]);

    assert.equal(pingOp?.summary, 'Ping probe');
    assert.ok(pingOp?.responses['204']);
    assert.equal(pingOp?.responses['400'], undefined);
    assert.ok(pingOp?.responses['404']);
    assert.ok(pingOp?.responses['500']);
    assert.equal(itemParam?.name, 'itemId');
    assert.equal(itemParam?.in, 'path');
    assert.equal(itemParam?.required, true);
    assert.equal(itemParam?.description, 'Item UUID identifier');
    assert.ok(itemOp?.responses['400']);
    assert.deepEqual(item400Schema, {
      allOf: [
        { $ref: `#/components/schemas/${OPENAPI_COMPONENT_SCHEMAS.VALIDATION_ERROR_RESPONSE}` },
        {
          type: 'object',
          properties: {
            error: {
              type: 'object',
              properties: {
                code: { type: 'string', enum: ['VALIDATION_FAILED'] },
              },
              required: ['code'],
            },
          },
          required: ['error'],
        },
      ],
    });
    assert.deepEqual(item404Schema, {
      allOf: [
        { $ref: `#/components/schemas/${OPENAPI_COMPONENT_SCHEMAS.API_ERROR_RESPONSE}` },
        {
          type: 'object',
          properties: {
            error: {
              type: 'object',
              properties: {
                code: { type: 'string', enum: ['ITEM_NOT_FOUND'] },
              },
              required: ['code'],
            },
          },
          required: ['error'],
        },
      ],
    });
    assert.deepEqual(upload400Schema, {
      allOf: [
        { $ref: `#/components/schemas/${OPENAPI_COMPONENT_SCHEMAS.API_ERROR_RESPONSE}` },
        {
          type: 'object',
          properties: {
            error: {
              type: 'object',
              properties: {
                code: { type: 'string', enum: ['VALIDATION_FAILED', 'VIDEO_REQUIRED'] },
              },
              required: ['code'],
            },
          },
          required: ['error'],
        },
      ],
    });

    assert.equal(transferOp?.summary, 'Execute transfer');
    assert.equal(transferOp?.description, 'Transfers money between accounts.');
    assert.equal(transferOp?.deprecated, true);
    assert.ok(transferOp?.requestBody);
    assert.deepEqual(transfer201Schema?.properties?.data, {
      $ref: '#/components/schemas/SampleTransaction',
    });
    assert.ok(enriched.components?.schemas?.SampleTransaction);
    assert.equal(
      (transfer201Schema?.properties?.message as SchemaObject | undefined)?.example,
      'Transfer executed successfully',
    );
    assert.equal(
      Reflect.getMetadata(RESULT_MESSAGE_METADATA, DocsProbeController.prototype.transfer),
      'Transfer executed successfully',
    );
    assert.deepEqual(transfer201Schema.required, [
      'success',
      'statusCode',
      'message',
      'data',
      'error',
      'path',
      'timestamp',
    ]);
    assert.deepEqual(transferOp?.responses['400'], {
      description: 'Custom invalid payload',
      headers: {
        'x-request-id': {
          description: 'Request correlation ID',
          schema: { type: 'string' },
        },
      },
      content: {
        'application/json': {
          schema: {
            $ref: `#/components/schemas/${OPENAPI_COMPONENT_SCHEMAS.VALIDATION_ERROR_RESPONSE}`,
          },
        },
      },
    });
    assert.ok(transferOp?.responses['409']);
    assert.ok(transferOp?.responses['500']);

    await app.close();
  });
});
