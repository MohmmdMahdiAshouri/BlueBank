import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Public } from '../auth/decorators/public.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { RateLimit } from '../common/throttler/rate-limit.decorator';
import { ApiEndpoint } from '../docs/api-endpoint.decorator';
import {
  type EnrollmentStateResponseDto,
  enrollmentStateResponseSchema,
} from './enrollment-state.schema';
import { type EnrollmentChallengeDto, enrollmentChallengeSchema } from './enrollments.schema';
import { type EnrollmentVerifyDto, enrollmentVerifySchema } from './enrollment-verify.schema';
import { EnrollmentsService } from './enrollments.service';

@ApiTags('Enrollments')
@Public()
@Controller('enrollments')
export class EnrollmentsController {
  constructor(private readonly enrollmentsService: EnrollmentsService) {}

  @Post('challenge')
  @HttpCode(HttpStatus.OK)
  @RateLimit({ scope: 'endpoint', short: { limit: 5 }, long: { limit: 20 } })
  @ApiEndpoint({
    summary: 'Create enrollment OTP challenge',
    description:
      'Validates an Iranian mobile phone number, atomically checks cooldown, hourly challenge quota, and OTP verify lockout in Redis Lua before Argon2id hashing, stores a 6-digit OTP challenge in Redis with a 2-minute TTL, and returns 200 OK.',
    body: enrollmentChallengeSchema,
    response: {
      status: HttpStatus.OK,
      description: 'Enrollment challenge created successfully',
      message: 'Enrollment challenge created successfully',
    },
    errors: [
      {
        status: HttpStatus.TOO_MANY_REQUESTS,
        description:
          'Endpoint rate limit, challenge cooldown, hourly challenge quota, or failed verification lockout exceeded',
      },
    ],
  })
  async challenge(
    @Body(new ZodValidationPipe(enrollmentChallengeSchema)) body: EnrollmentChallengeDto,
  ): Promise<void> {
    await this.enrollmentsService.createChallenge(body.phoneNumber);
  }

  @Post('verify')
  @HttpCode(HttpStatus.OK)
  @RateLimit({ scope: 'endpoint', short: { limit: 5 }, long: { limit: 15 } })
  @ApiEndpoint({
    summary: 'Verify enrollment OTP challenge',
    description:
      'Atomically checks per-phone OTP verification lockout and active challenge state via Redis Lua before running Argon2id verification, invalidates the challenge and locks both endpoints on repeated failures, consumes the OTP atomically on success, creates an enrollment record in PostgreSQL, and rejects IP bursts.',
    body: enrollmentVerifySchema,
    response: {
      status: HttpStatus.OK,
      description: 'Enrollment challenge verified successfully',
      message: 'Enrollment challenge verified successfully',
      schema: enrollmentStateResponseSchema,
    },
    errors: [
      {
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        description: 'Invalid or expired OTP code',
      },
      {
        status: HttpStatus.TOO_MANY_REQUESTS,
        description: 'Endpoint IP rate limit or per-phone failed verification limit exceeded',
      },
    ],
  })
  async verify(
    @Body(new ZodValidationPipe(enrollmentVerifySchema)) body: EnrollmentVerifyDto,
  ): Promise<EnrollmentStateResponseDto> {
    return this.enrollmentsService.verifyChallenge(body.phoneNumber, body.otp);
  }
}
