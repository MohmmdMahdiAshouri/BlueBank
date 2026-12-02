import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Controller, Get, HttpStatus, Post } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule, type OpenAPIObject } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { z } from 'zod';
import { ApiEndpoint } from './api-endpoint.decorator';
import { enrichOpenApiDocument, OPENAPI_COMPONENT_SCHEMAS, zodToOpenApiSchema } from './openapi';

const sampleRequestSchema = z.object({
  amount: z.coerce.number().int().positive().meta({ example: 1000 }),
});

const sampleResponseSchema = z.object({
  transactionId: z.string().meta({ example: 'tx_123' }),
});

@Controller('probe-docs')
class DocsProbeController {
  @Get('ping')
  @ApiEndpoint({
    summary: 'Ping probe',
    response: { status: HttpStatus.NO_CONTENT, description: 'No content' },
    errors: [HttpStatus.NOT_FOUND],
  })
  ping(): void {}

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

  it('registers shared error component schemas and enriches paths without overwriting explicit errors', async () => {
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
    const transferOp = enriched.paths['/probe-docs/transfer']?.post;

    // Assert
    assert.ok(enriched.components?.schemas?.[OPENAPI_COMPONENT_SCHEMAS.API_ERROR_RESPONSE]);
    assert.ok(enriched.components?.schemas?.[OPENAPI_COMPONENT_SCHEMAS.VALIDATION_ERROR_RESPONSE]);

    assert.equal(pingOp?.summary, 'Ping probe');
    assert.ok(pingOp?.responses['204']);
    assert.equal(pingOp?.responses['400'], undefined);
    assert.ok(pingOp?.responses['404']);
    assert.ok(pingOp?.responses['500']);

    assert.equal(transferOp?.summary, 'Execute transfer');
    assert.equal(transferOp?.description, 'Transfers money between accounts.');
    assert.equal(transferOp?.deprecated, true);
    assert.ok(transferOp?.requestBody);
    assert.ok(transferOp?.responses['201']);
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
