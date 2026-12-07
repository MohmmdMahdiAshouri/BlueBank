import { Controller, Get, VERSION_NEUTRAL } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { z } from 'zod';
import { ApiEndpoint } from './docs/api-endpoint.decorator';

const healthResponseSchema = z.object({
  status: z.literal('ok').meta({ example: 'ok' }),
  timestamp: z.iso.datetime().meta({ example: '2026-12-01T00:00:00.000Z' }),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;

@ApiTags('Health')
@SkipThrottle({ short: true, long: true })
@Controller({ path: 'health', version: VERSION_NEUTRAL })
export class HealthController {
  @Get()
  @ApiEndpoint({
    summary: 'Health check',
    description: 'Returns service health status and current UTC timestamp.',
    response: {
      description: 'Service is healthy',
      schema: healthResponseSchema,
    },
  })
  check(): HealthResponse {
    return {
      status: 'ok',
      timestamp: new Date().toISOString(),
    };
  }
}
