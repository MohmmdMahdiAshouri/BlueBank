import { Controller, Get, HttpStatus, VERSION_NEUTRAL } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { z } from 'zod';
import { DatabaseService } from './common/database/database.service';
import { AppException } from './common/exceptions/app.exception';
import { ApiEndpoint } from './docs/api-endpoint.decorator';

const healthResponseSchema = z.object({
  status: z.literal('ok').meta({ example: 'ok' }),
  database: z.literal('up').meta({ example: 'up' }),
  timestamp: z.iso.datetime().meta({ example: '2026-12-01T00:00:00.000Z' }),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;

@ApiTags('Health')
@SkipThrottle({ short: true, long: true })
@Controller({ path: 'health', version: VERSION_NEUTRAL })
export class HealthController {
  constructor(private readonly databaseService: DatabaseService) {}

  @Get()
  @ApiEndpoint({
    summary: 'Health check',
    description: 'Returns service and database health status with current UTC timestamp.',
    response: {
      description: 'Service and database are healthy',
      schema: healthResponseSchema,
    },
    errors: [
      {
        status: HttpStatus.SERVICE_UNAVAILABLE,
        description: 'Service or database is unavailable',
        codes: ['DATABASE_UNAVAILABLE'],
      },
    ],
  })
  async check(): Promise<HealthResponse> {
    const isDatabaseHealthy = await this.databaseService.checkHealth();
    if (!isDatabaseHealthy) {
      throw new AppException(
        'DATABASE_UNAVAILABLE',
        HttpStatus.SERVICE_UNAVAILABLE,
        'ارتباط با پایگاه داده برقرار نیست',
      );
    }

    return {
      status: 'ok',
      database: 'up',
      timestamp: new Date().toISOString(),
    };
  }
}
