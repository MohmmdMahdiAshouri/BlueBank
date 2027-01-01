import { applyDecorators, HttpStatus } from '@nestjs/common';
import { ApiBody, ApiOperation, ApiParam, ApiResponse } from '@nestjs/swagger';
import type { z } from 'zod';
import { DEFAULT_SUCCESS_MESSAGE, ResultMessage } from '../common/result/result.decorators';
import {
  createApiErrorResponseSchema,
  createApiSuccessOpenApiSchema,
  OPENAPI_COMPONENT_SCHEMAS,
  zodToOpenApiSchema,
} from './openapi';

const DEFAULT_ERROR_DESCRIPTIONS: Record<number, string> = {
  [HttpStatus.BAD_REQUEST]: 'Request validation failed',
  [HttpStatus.UNAUTHORIZED]: 'Authentication required',
  [HttpStatus.FORBIDDEN]: 'Operation forbidden',
  [HttpStatus.NOT_FOUND]: 'Resource not found',
  [HttpStatus.CONFLICT]: 'Resource conflict',
  [HttpStatus.GONE]: 'Resource expired or no longer available',
  [HttpStatus.PAYLOAD_TOO_LARGE]: 'Payload exceeds size limit',
  [HttpStatus.UNSUPPORTED_MEDIA_TYPE]: 'Unsupported media type',
  [HttpStatus.UNPROCESSABLE_ENTITY]: 'Business rule validation failed',
  [HttpStatus.TOO_MANY_REQUESTS]: 'Rate limit exceeded',
  [HttpStatus.INTERNAL_SERVER_ERROR]: 'Server error occurred',
  [HttpStatus.SERVICE_UNAVAILABLE]: 'Service temporarily unavailable',
};

export interface ApiEndpointResponseOption {
  status?: number;
  description?: string;
  message?: string;
  schema?: z.ZodType;
}

export interface ApiEndpointErrorOption {
  status: number;
  description?: string;
  codes?: readonly string[];
}

export interface ApiEndpointParamOption {
  schema: z.ZodType;
  description?: string;
}

export interface ApiEndpointOptions {
  summary: string;
  description?: string;
  deprecated?: boolean;
  params?: Record<string, z.ZodType | ApiEndpointParamOption>;
  body?: z.ZodType;
  bodyDescription?: string;
  response?: ApiEndpointResponseOption;
  errors?: ReadonlyArray<number | ApiEndpointErrorOption>;
}

function isParamOptionObject(
  value: z.ZodType | ApiEndpointParamOption,
): value is ApiEndpointParamOption {
  return 'schema' in value;
}

export function ApiEndpoint(options: ApiEndpointOptions): MethodDecorator {
  const decorators: Array<ClassDecorator | MethodDecorator | PropertyDecorator> = [
    ApiOperation({
      summary: options.summary,
      ...(options.description !== undefined ? { description: options.description } : {}),
      ...(options.deprecated !== undefined ? { deprecated: options.deprecated } : {}),
    }),
  ];

  for (const [name, paramOption] of Object.entries(options.params ?? {})) {
    const schema = isParamOptionObject(paramOption) ? paramOption.schema : paramOption;
    const jsonSchema = zodToOpenApiSchema(schema, 'input');
    const description = isParamOptionObject(paramOption)
      ? (paramOption.description ??
        (typeof jsonSchema.description === 'string' ? jsonSchema.description : undefined))
      : typeof jsonSchema.description === 'string'
        ? jsonSchema.description
        : undefined;

    decorators.push(
      ApiParam({
        name,
        required: true,
        schema: jsonSchema,
        ...(description !== undefined ? { description } : {}),
      }),
    );
  }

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
    const message = options.response.message;

    if (message !== undefined) {
      decorators.push(ResultMessage(message));
    }

    if (status === HttpStatus.NO_CONTENT) {
      decorators.push(ApiResponse({ status, description }));
    } else {
      const dataSchema = options.response.schema
        ? zodToOpenApiSchema(options.response.schema, 'output')
        : undefined;

      decorators.push(
        ApiResponse({
          status,
          description,
          schema: createApiSuccessOpenApiSchema({
            statusCode: status,
            message: message ?? DEFAULT_SUCCESS_MESSAGE,
            dataSchema,
          }),
        }),
      );
    }
  }

  for (const errorEntry of options.errors ?? []) {
    const status = typeof errorEntry === 'number' ? errorEntry : errorEntry.status;
    const codes = typeof errorEntry === 'number' ? undefined : errorEntry.codes;
    const description =
      (typeof errorEntry === 'number' ? undefined : errorEntry.description) ??
      DEFAULT_ERROR_DESCRIPTIONS[status] ??
      'Request failed';
    const isPureValidationError =
      status === HttpStatus.BAD_REQUEST &&
      (!codes || codes.length === 0 || (codes.length === 1 && codes[0] === 'VALIDATION_FAILED'));
    const componentName = isPureValidationError
      ? OPENAPI_COMPONENT_SCHEMAS.VALIDATION_ERROR_RESPONSE
      : OPENAPI_COMPONENT_SCHEMAS.API_ERROR_RESPONSE;

    decorators.push(
      ApiResponse({
        status,
        description,
        schema: createApiErrorResponseSchema(componentName, codes),
      }),
    );
  }

  return applyDecorators(...decorators);
}
