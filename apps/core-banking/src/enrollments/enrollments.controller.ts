import { Body, Controller, HttpStatus, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { ApiEndpoint } from '../docs/api-endpoint.decorator';
import {
  type EnrollmentOtpResponse,
  enrollmentOtpResponseSchema,
  type RequestEnrollmentOtpDto,
  requestEnrollmentOtpSchema,
} from './enrollments.schema';
import { EnrollmentsService } from './enrollments.service';

@ApiTags('Enrollments')
@Controller('enrollments')
export class EnrollmentsController {
  constructor(private readonly enrollmentsService: EnrollmentsService) {}

  @Post('otp')
  @ApiEndpoint({
    summary: 'Generate enrollment OTP',
    description: 'Validates an Iranian mobile phone number and generates a 6-digit OTP code.',
    body: requestEnrollmentOtpSchema,
    response: {
      status: HttpStatus.CREATED,
      description: '6-digit OTP generated successfully',
      schema: enrollmentOtpResponseSchema,
    },
  })
  requestOtp(
    @Body(new ZodValidationPipe(requestEnrollmentOtpSchema)) body: RequestEnrollmentOtpDto,
  ): EnrollmentOtpResponse {
    return this.enrollmentsService.generateOtp(body.phoneNumber);
  }
}
