import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { ApiEndpoint } from '../docs/api-endpoint.decorator';
import { type EnrollmentChallengeDto, enrollmentChallengeSchema } from './enrollments.schema';
import { type EnrollmentVerifyDto, enrollmentVerifySchema } from './enrollment-verify.schema';
import { EnrollmentsService } from './enrollments.service';

@ApiTags('Enrollments')
@Controller('enrollments')
export class EnrollmentsController {
  constructor(private readonly enrollmentsService: EnrollmentsService) {}

  @Post('challenge')
  @HttpCode(HttpStatus.OK)
  @ApiEndpoint({
    summary: 'Create enrollment OTP challenge',
    description:
      'Validates an Iranian mobile phone number, enforces a 60-second atomic Redis NX cooldown lock before Argon2id hashing, stores a 6-digit OTP challenge in Redis with a 2-minute TTL, and returns 200 OK.',
    body: enrollmentChallengeSchema,
    response: {
      status: HttpStatus.OK,
      description: 'Enrollment challenge created successfully',
      message: 'Enrollment challenge created successfully',
    },
    errors: [
      {
        status: HttpStatus.TOO_MANY_REQUESTS,
        description: 'Enrollment OTP cooldown is active for this phone number',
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
  @ApiEndpoint({
    summary: 'Verify enrollment OTP challenge',
    description:
      'Validates an Iranian mobile phone number and 6-digit OTP code against the active Redis challenge, consumes it on success, and returns a uniform error if missing, expired, or invalid.',
    body: enrollmentVerifySchema,
    response: {
      status: HttpStatus.OK,
      description: 'Enrollment challenge verified successfully',
      message: 'Enrollment challenge verified successfully',
    },
    errors: [
      {
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        description: 'Invalid or expired OTP code',
      },
    ],
  })
  async verify(
    @Body(new ZodValidationPipe(enrollmentVerifySchema)) body: EnrollmentVerifyDto,
  ): Promise<void> {
    await this.enrollmentsService.verifyChallenge(body.phoneNumber, body.otp);
  }
}
