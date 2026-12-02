import { applyDecorators, HttpStatus } from '@nestjs/common';
import { ApiBody, ApiOperation, ApiResponse } from '@nestjs/swagger';
import type { z } from 'zod';
import { OPENAPI_COMPONENT_SCHEMAS, openApiComponentRef, zodToOpenApiSchema } from './openapi';

const DEFAULT_ERROR_DESCRIPTIONS: Record<number, string> = {
  [HttpStatus.BAD_REQUEST]: 'Request validation failed',
  [HttpStatus.UNAUTHORIZED]: 'Authentication required',
  [HttpStatus.FORBIDDEN]: 'Operation forbidden',
  [HttpStatus.NOT_FOUND]: 'Resource not found',
  [HttpStatus.CONFLICT]: 'Resource conflict',
  [HttpStatus.UNPROCESSABLE_ENTITY]: 'Business rule validation failed',
  [HttpStatus.TOO_MANY_REQUESTS]: 'Rate limit exceeded',
  [HttpStatus.INTERNAL_SERVER_ERROR]: 'Internal server error',
  [HttpStatus.SERVICE_UNAVAILABLE]: 'Service temporarily unavailable',
};

export interface ApiEndpointResponseOption {
  status?: number;
  description?: string;
  schema?: z.ZodType;
}

export interface ApiEndpointErrorOption {
  status: number;
  description?: string;
}

export interface ApiEndpointOptions {
  summary: string;
  description?: string;
  deprecated?: boolean;
  body?: z.ZodType;
  bodyDescription?: string;
  response?: ApiEndpointResponseOption;
  errors?: ReadonlyArray<number | ApiEndpointErrorOption>;
}

export function ApiEndpoint(options: ApiEndpointOptions): MethodDecorator {
  const decorators: Array<ClassDecorator | MethodDecorator | PropertyDecorator> = [
    ApiOperation({
      summary: options.summary,
      ...(options.description !== undefined ? { description: options.description } : {}),
      ...(options.deprecated !== undefined ? { deprecated: options.deprecated } : {}),
    }),
  ];

  if (options.body) {
    decorators.push(
      ApiBody({
        schema: zodToOpenApiSchema(options.body, 'input'),
        ...(options.bodyDescription !== undefined ? { description: options.bodyDescription } : {}),
      }),
    );
  }

  if (options.response) {
    const status = options.response.status ?? HttpStatus.OK;
    const description = options.response.description ?? 'Success';

    if (options.response.schema) {
      decorators.push(
        ApiResponse({
          status,
          description,
          schema: zodToOpenApiSchema(options.response.schema, 'output'),
        }),
      );
    } else {
      decorators.push(ApiResponse({ status, description }));
    }
  }

  for (const errorEntry of options.errors ?? []) {
    const status = typeof errorEntry === 'number' ? errorEntry : errorEntry.status;
    const description =
      (typeof errorEntry === 'number' ? undefined : errorEntry.description) ??
      DEFAULT_ERROR_DESCRIPTIONS[status] ??
      'Request failed';
    const componentName =
      status === HttpStatus.BAD_REQUEST
        ? OPENAPI_COMPONENT_SCHEMAS.VALIDATION_ERROR_RESPONSE
        : OPENAPI_COMPONENT_SCHEMAS.API_ERROR_RESPONSE;

    decorators.push(
      ApiResponse({
        status,
        description,
        schema: openApiComponentRef(componentName),
      }),
    );
  }

  return applyDecorators(...decorators);
}
