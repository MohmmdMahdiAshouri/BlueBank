import { Body, Controller, Post } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiCreatedResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { zodToOpenApiSchema } from '../docs/openapi';
import { type RequestEnrollmentOtpDto, requestEnrollmentOtpSchema } from './enrollments.schema';
import { type EnrollmentOtpResponse, EnrollmentsService } from './enrollments.service';

@ApiTags('Enrollments')
@Controller('enrollments')
export class EnrollmentsController {
  constructor(private readonly enrollmentsService: EnrollmentsService) {}

  @Post('otp')
  @ApiOperation({
    summary: 'Generate enrollment OTP',
    description: 'Validates an Iranian mobile phone number and generates a 6-digit OTP code.',
  })
  @ApiBody({
    schema: zodToOpenApiSchema(requestEnrollmentOtpSchema),
  })
  @ApiCreatedResponse({
    description: '6-digit OTP generated successfully',
    schema: {
      type: 'object',
      properties: {
        phoneNumber: { type: 'string', example: '09123456789' },
        otp: { type: 'string', pattern: '^\\d{6}$', example: '482910' },
      },
      required: ['phoneNumber', 'otp'],
    },
  })
  @ApiBadRequestResponse({
    description: 'Invalid Iranian mobile phone number',
    schema: {
      type: 'object',
      properties: {
        statusCode: { type: 'number', example: 400 },
        error: { type: 'string', example: 'VALIDATION_FAILED' },
        message: { type: 'string', example: 'Validation failed' },
        details: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              path: { type: 'string', example: 'phoneNumber' },
              message: {
                type: 'string',
                example: 'Phone number must be a valid Iranian mobile number',
              },
            },
          },
        },
        path: { type: 'string', example: '/api/v1/enrollments/otp' },
        timestamp: { type: 'string', format: 'date-time' },
      },
    },
  })
  requestOtp(
    @Body(new ZodValidationPipe(requestEnrollmentOtpSchema)) body: RequestEnrollmentOtpDto,
  ): EnrollmentOtpResponse {
    return this.enrollmentsService.generateOtp(body.phoneNumber);
  }
}
