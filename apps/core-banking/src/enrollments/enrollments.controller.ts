import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { ApiEndpoint } from '../docs/api-endpoint.decorator';
import { type EnrollmentChallengeDto, enrollmentChallengeSchema } from './enrollments.schema';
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
      'Validates an Iranian mobile phone number, stores a 6-digit OTP challenge in Redis with a 2-minute TTL, and returns 200 OK.',
    body: enrollmentChallengeSchema,
    response: {
      status: HttpStatus.OK,
      description: 'Enrollment challenge created successfully',
      message: 'Enrollment challenge created successfully',
    },
  })
  async challenge(
    @Body(new ZodValidationPipe(enrollmentChallengeSchema)) body: EnrollmentChallengeDto,
  ): Promise<void> {
    await this.enrollmentsService.createChallenge(body.phoneNumber);
  }
}
