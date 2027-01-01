import { applyDecorators, HttpStatus, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiResponse } from '@nestjs/swagger';
import { createApiErrorResponseSchema, OPENAPI_COMPONENT_SCHEMAS } from '../../../docs/openapi';
import { JwtAuthGuard } from './jwt-auth.guard';

export function Authenticated(): MethodDecorator & ClassDecorator {
  return applyDecorators(
    UseGuards(JwtAuthGuard),
    ApiBearerAuth(),
    ApiResponse({
      status: HttpStatus.UNAUTHORIZED,
      description: 'Missing, malformed, expired, or invalid access token',
      schema: createApiErrorResponseSchema(OPENAPI_COMPONENT_SCHEMAS.API_ERROR_RESPONSE, [
        'AUTH_TOKEN_INVALID',
      ]),
    }),
  );
}
