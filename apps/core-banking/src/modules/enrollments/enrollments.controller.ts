import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Req,
  Res,
} from '@nestjs/common';
import { ApiBody, ApiConsumes, ApiTags } from '@nestjs/swagger';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { AppException } from '../../common/exceptions/app.exception';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { RateLimit } from '../../common/throttler/rate-limit.decorator';
import { ApiEndpoint } from '../../docs/api-endpoint.decorator';
import {
  type EnrollmentStateResponseDto,
  enrollmentStateResponseSchema,
} from './schemas/enrollment-state.schema';
import {
  type EnrollmentVerifyDto,
  enrollmentVerifySchema,
} from './schemas/enrollment-verify.schema';
import {
  type EnrollmentChallengeDto,
  enrollmentChallengeSchema,
} from './schemas/enrollments.schema';
import { EnrollmentsService } from './services/enrollments.service';
import {
  type EnrollmentBirthDateDto,
  enrollmentBirthDateSchema,
} from './schemas/enrollment-birth-date.schema';
import {
  type EnrollmentFullNameDto,
  enrollmentFullNameSchema,
} from './schemas/enrollment-full-name.schema';
import {
  type EnrollmentNationalCodeDto,
  enrollmentNationalCodeSchema,
} from './schemas/enrollment-national-code.schema';
import {
  type EnrollmentOccupationDto,
  type EnrollmentOccupationItemDto,
  enrollmentOccupationSchema,
  enrollmentOccupationsListResponseSchema,
} from './schemas/enrollment-occupation.schema';
import {
  type EnrollmentPasswordDto,
  enrollmentPasswordSchema,
} from './schemas/enrollment-password.schema';
import {
  type EnrollmentPublicIdParamDto,
  enrollmentPublicIdParamSchema,
  enrollmentPublicIdSchema,
} from './schemas/enrollment-public-id.schema';
import {
  type EnrollmentReferralCodeDto,
  enrollmentReferralCodeSchema,
} from './schemas/enrollment-referral-code.schema';
import {
  type EnrollmentUsernameDto,
  enrollmentUsernameSchema,
} from './schemas/enrollment-username.schema';

@ApiTags('Enrollments')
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
        status: HttpStatus.BAD_REQUEST,
        description: 'Request validation failed',
        codes: ['VALIDATION_FAILED'],
      },
      {
        status: HttpStatus.TOO_MANY_REQUESTS,
        description:
          'Endpoint rate limit, challenge cooldown, hourly challenge quota, or failed verification lockout exceeded',
        codes: [
          'RATE_LIMITED',
          'CHALLENGE_COOLDOWN_ACTIVE',
          'OTP_VERIFY_ATTEMPTS_EXCEEDED',
          'CHALLENGE_HOURLY_LIMIT_EXCEEDED',
        ],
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
        status: HttpStatus.BAD_REQUEST,
        description: 'Request validation failed',
        codes: ['VALIDATION_FAILED'],
      },
      {
        status: HttpStatus.CONFLICT,
        description: 'Active enrollment already exists for this phone number',
        codes: ['ENROLLMENT_ALREADY_ACTIVE'],
      },
      {
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        description: 'Invalid or expired OTP code',
        codes: ['INVALID_OR_EXPIRED_OTP'],
      },
      {
        status: HttpStatus.TOO_MANY_REQUESTS,
        description: 'Endpoint IP rate limit or per-phone failed verification limit exceeded',
        codes: ['RATE_LIMITED', 'OTP_VERIFY_ATTEMPTS_EXCEEDED'],
      },
    ],
  })
  async verify(
    @Body(new ZodValidationPipe(enrollmentVerifySchema)) body: EnrollmentVerifyDto,
  ): Promise<EnrollmentStateResponseDto> {
    return this.enrollmentsService.verifyChallenge(body.phoneNumber, body.otp);
  }

  @Get('occupations')
  @ApiEndpoint({
    summary: 'List allowed enrollment occupations',
    description:
      'Returns the active list of allowed occupations ordered by category and display order.',
    response: {
      status: HttpStatus.OK,
      description: 'Allowed occupations retrieved successfully',
      message: 'Allowed occupations retrieved successfully',
      schema: enrollmentOccupationsListResponseSchema,
    },
    errors: [
      {
        status: HttpStatus.TOO_MANY_REQUESTS,
        description: 'Endpoint IP rate limit exceeded',
        codes: ['RATE_LIMITED'],
      },
    ],
  })
  async listOccupations(): Promise<EnrollmentOccupationItemDto[]> {
    return this.enrollmentsService.listOccupations();
  }

  @Get(':publicId')
  @ApiEndpoint({
    summary: 'Get enrollment state by publicId',
    description:
      'Returns the current state of an enrollment record, lazily transitioning expirable enrollments past expiresAt to EXPIRED.',
    params: { publicId: enrollmentPublicIdSchema },
    response: {
      status: HttpStatus.OK,
      description: 'Enrollment state retrieved successfully',
      message: 'Enrollment state retrieved successfully',
      schema: enrollmentStateResponseSchema,
    },
    errors: [
      {
        status: HttpStatus.BAD_REQUEST,
        description: 'Malformed publicId UUID parameter',
        codes: ['VALIDATION_FAILED'],
      },
      {
        status: HttpStatus.NOT_FOUND,
        description: 'Enrollment record not found',
        codes: ['ENROLLMENT_NOT_FOUND'],
      },
      {
        status: HttpStatus.TOO_MANY_REQUESTS,
        description: 'Endpoint IP rate limit exceeded',
        codes: ['RATE_LIMITED'],
      },
    ],
  })
  async getState(
    @Param(new ZodValidationPipe(enrollmentPublicIdParamSchema))
    params: EnrollmentPublicIdParamDto,
  ): Promise<EnrollmentStateResponseDto> {
    return this.enrollmentsService.getEnrollmentState(params.publicId);
  }

  @Put(':publicId/national-code')
  @ApiEndpoint({
    summary: 'Set enrollment national code',
    description:
      'Validates a 10-digit Iranian national code (with checksum and Persian/Arabic digit normalization), enforces active uniqueness, and advances enrollment step.',
    params: { publicId: enrollmentPublicIdSchema },
    body: enrollmentNationalCodeSchema,
    response: {
      status: HttpStatus.OK,
      description: 'Enrollment national code saved successfully',
      message: 'Enrollment national code saved successfully',
      schema: enrollmentStateResponseSchema,
    },
    errors: [
      {
        status: HttpStatus.BAD_REQUEST,
        description: 'Request validation failed',
        codes: ['VALIDATION_FAILED'],
      },
      {
        status: HttpStatus.NOT_FOUND,
        description: 'Enrollment record not found',
        codes: ['ENROLLMENT_NOT_FOUND'],
      },
      {
        status: HttpStatus.CONFLICT,
        description:
          'National code already taken, step not allowed, enrollment locked, or stale version',
        codes: [
          'NATIONAL_CODE_TAKEN',
          'ENROLLMENT_STEP_NOT_ALLOWED',
          'ENROLLMENT_LOCKED',
          'ENROLLMENT_CHANGED',
        ],
      },
      {
        status: HttpStatus.GONE,
        description: 'Enrollment has expired',
        codes: ['ENROLLMENT_EXPIRED'],
      },
      {
        status: HttpStatus.TOO_MANY_REQUESTS,
        description: 'Endpoint IP rate limit exceeded',
        codes: ['RATE_LIMITED'],
      },
    ],
  })
  async setNationalCode(
    @Param(new ZodValidationPipe(enrollmentPublicIdParamSchema))
    params: EnrollmentPublicIdParamDto,
    @Body(new ZodValidationPipe(enrollmentNationalCodeSchema)) body: EnrollmentNationalCodeDto,
  ): Promise<EnrollmentStateResponseDto> {
    return this.enrollmentsService.setNationalCode(params.publicId, body.nationalCode);
  }

  @Put(':publicId/full-name')
  @ApiEndpoint({
    summary: 'Set enrollment full name',
    description:
      'Validates and normalizes Persian firstName and lastName (2-50 characters, trimmed, Arabic ي/ك normalized) and advances enrollment step.',
    params: { publicId: enrollmentPublicIdSchema },
    body: enrollmentFullNameSchema,
    response: {
      status: HttpStatus.OK,
      description: 'Enrollment full name saved successfully',
      message: 'Enrollment full name saved successfully',
      schema: enrollmentStateResponseSchema,
    },
    errors: [
      {
        status: HttpStatus.BAD_REQUEST,
        description: 'Request validation failed',
        codes: ['VALIDATION_FAILED'],
      },
      {
        status: HttpStatus.NOT_FOUND,
        description: 'Enrollment record not found',
        codes: ['ENROLLMENT_NOT_FOUND'],
      },
      {
        status: HttpStatus.CONFLICT,
        description: 'Step not allowed, enrollment locked, or stale version',
        codes: ['ENROLLMENT_STEP_NOT_ALLOWED', 'ENROLLMENT_LOCKED', 'ENROLLMENT_CHANGED'],
      },
      {
        status: HttpStatus.GONE,
        description: 'Enrollment has expired',
        codes: ['ENROLLMENT_EXPIRED'],
      },
      {
        status: HttpStatus.TOO_MANY_REQUESTS,
        description: 'Endpoint IP rate limit exceeded',
        codes: ['RATE_LIMITED'],
      },
    ],
  })
  async setFullName(
    @Param(new ZodValidationPipe(enrollmentPublicIdParamSchema))
    params: EnrollmentPublicIdParamDto,
    @Body(new ZodValidationPipe(enrollmentFullNameSchema)) body: EnrollmentFullNameDto,
  ): Promise<EnrollmentStateResponseDto> {
    return this.enrollmentsService.setFullName(params.publicId, body.firstName, body.lastName);
  }

  @Put(':publicId/birth-date')
  @ApiEndpoint({
    summary: 'Set enrollment birth date',
    description:
      'Validates Gregorian YYYY-MM-DD birth date (not in the future and age >= 18 computed in Asia/Tehran) and advances enrollment step.',
    params: { publicId: enrollmentPublicIdSchema },
    body: enrollmentBirthDateSchema,
    response: {
      status: HttpStatus.OK,
      description: 'Enrollment birth date saved successfully',
      message: 'Enrollment birth date saved successfully',
      schema: enrollmentStateResponseSchema,
    },
    errors: [
      {
        status: HttpStatus.BAD_REQUEST,
        description: 'Request validation failed',
        codes: ['VALIDATION_FAILED'],
      },
      {
        status: HttpStatus.NOT_FOUND,
        description: 'Enrollment record not found',
        codes: ['ENROLLMENT_NOT_FOUND'],
      },
      {
        status: HttpStatus.CONFLICT,
        description: 'Step not allowed, enrollment locked, or stale version',
        codes: ['ENROLLMENT_STEP_NOT_ALLOWED', 'ENROLLMENT_LOCKED', 'ENROLLMENT_CHANGED'],
      },
      {
        status: HttpStatus.GONE,
        description: 'Enrollment has expired',
        codes: ['ENROLLMENT_EXPIRED'],
      },
      {
        status: HttpStatus.TOO_MANY_REQUESTS,
        description: 'Endpoint IP rate limit exceeded',
        codes: ['RATE_LIMITED'],
      },
    ],
  })
  async setBirthDate(
    @Param(new ZodValidationPipe(enrollmentPublicIdParamSchema))
    params: EnrollmentPublicIdParamDto,
    @Body(new ZodValidationPipe(enrollmentBirthDateSchema)) body: EnrollmentBirthDateDto,
  ): Promise<EnrollmentStateResponseDto> {
    return this.enrollmentsService.setBirthDate(params.publicId, body.birthDate);
  }

  @Put(':publicId/referral-code')
  @ApiEndpoint({
    summary: 'Set or skip enrollment referral code',
    description:
      'Validates optional referral code format (^[A-Z0-9]{6,20}$ or null to skip) and advances enrollment step.',
    params: { publicId: enrollmentPublicIdSchema },
    body: enrollmentReferralCodeSchema,
    response: {
      status: HttpStatus.OK,
      description: 'Enrollment referral code saved successfully',
      message: 'Enrollment referral code saved successfully',
      schema: enrollmentStateResponseSchema,
    },
    errors: [
      {
        status: HttpStatus.BAD_REQUEST,
        description: 'Request validation failed',
        codes: ['VALIDATION_FAILED'],
      },
      {
        status: HttpStatus.NOT_FOUND,
        description: 'Enrollment record not found',
        codes: ['ENROLLMENT_NOT_FOUND'],
      },
      {
        status: HttpStatus.CONFLICT,
        description: 'Step not allowed, enrollment locked, or stale version',
        codes: ['ENROLLMENT_STEP_NOT_ALLOWED', 'ENROLLMENT_LOCKED', 'ENROLLMENT_CHANGED'],
      },
      {
        status: HttpStatus.GONE,
        description: 'Enrollment has expired',
        codes: ['ENROLLMENT_EXPIRED'],
      },
      {
        status: HttpStatus.TOO_MANY_REQUESTS,
        description: 'Endpoint IP rate limit exceeded',
        codes: ['RATE_LIMITED'],
      },
    ],
  })
  async setReferralCode(
    @Param(new ZodValidationPipe(enrollmentPublicIdParamSchema))
    params: EnrollmentPublicIdParamDto,
    @Body(new ZodValidationPipe(enrollmentReferralCodeSchema)) body: EnrollmentReferralCodeDto,
  ): Promise<EnrollmentStateResponseDto> {
    return this.enrollmentsService.setReferralCode(params.publicId, body.referralCode);
  }

  @Put(':publicId/username')
  @ApiEndpoint({
    summary: 'Set enrollment username',
    description:
      'Validates and lowercases username (^[a-z][a-z0-9_]{3,29}$), enforces active uniqueness, and advances enrollment step.',
    params: { publicId: enrollmentPublicIdSchema },
    body: enrollmentUsernameSchema,
    response: {
      status: HttpStatus.OK,
      description: 'Enrollment username saved successfully',
      message: 'Enrollment username saved successfully',
      schema: enrollmentStateResponseSchema,
    },
    errors: [
      {
        status: HttpStatus.BAD_REQUEST,
        description: 'Request validation failed',
        codes: ['VALIDATION_FAILED'],
      },
      {
        status: HttpStatus.NOT_FOUND,
        description: 'Enrollment record not found',
        codes: ['ENROLLMENT_NOT_FOUND'],
      },
      {
        status: HttpStatus.CONFLICT,
        description:
          'Username already taken, step not allowed, enrollment locked, or stale version',
        codes: [
          'USERNAME_TAKEN',
          'ENROLLMENT_STEP_NOT_ALLOWED',
          'ENROLLMENT_LOCKED',
          'ENROLLMENT_CHANGED',
        ],
      },
      {
        status: HttpStatus.GONE,
        description: 'Enrollment has expired',
        codes: ['ENROLLMENT_EXPIRED'],
      },
      {
        status: HttpStatus.TOO_MANY_REQUESTS,
        description: 'Endpoint IP rate limit exceeded',
        codes: ['RATE_LIMITED'],
      },
    ],
  })
  async setUsername(
    @Param(new ZodValidationPipe(enrollmentPublicIdParamSchema))
    params: EnrollmentPublicIdParamDto,
    @Body(new ZodValidationPipe(enrollmentUsernameSchema)) body: EnrollmentUsernameDto,
  ): Promise<EnrollmentStateResponseDto> {
    return this.enrollmentsService.setUsername(params.publicId, body.username);
  }

  @Put(':publicId/password')
  @RateLimit({ scope: 'endpoint', short: { limit: 5 }, long: { limit: 20 } })
  @ApiEndpoint({
    summary: 'Set enrollment password',
    description:
      'Validates password (8-64 characters, at least one letter and one digit), hashes it with native Node.js Argon2id + server pepper, and advances enrollment step.',
    params: { publicId: enrollmentPublicIdSchema },
    body: enrollmentPasswordSchema,
    response: {
      status: HttpStatus.OK,
      description: 'Enrollment password saved successfully',
      message: 'Enrollment password saved successfully',
      schema: enrollmentStateResponseSchema,
    },
    errors: [
      {
        status: HttpStatus.BAD_REQUEST,
        description: 'Request validation failed',
        codes: ['VALIDATION_FAILED'],
      },
      {
        status: HttpStatus.NOT_FOUND,
        description: 'Enrollment record not found',
        codes: ['ENROLLMENT_NOT_FOUND'],
      },
      {
        status: HttpStatus.CONFLICT,
        description: 'Step not allowed, enrollment locked, or stale version',
        codes: ['ENROLLMENT_STEP_NOT_ALLOWED', 'ENROLLMENT_LOCKED', 'ENROLLMENT_CHANGED'],
      },
      {
        status: HttpStatus.GONE,
        description: 'Enrollment has expired',
        codes: ['ENROLLMENT_EXPIRED'],
      },
      {
        status: HttpStatus.TOO_MANY_REQUESTS,
        description: 'Endpoint IP rate limit exceeded',
        codes: ['RATE_LIMITED'],
      },
    ],
  })
  async setPassword(
    @Param(new ZodValidationPipe(enrollmentPublicIdParamSchema))
    params: EnrollmentPublicIdParamDto,
    @Body(new ZodValidationPipe(enrollmentPasswordSchema)) body: EnrollmentPasswordDto,
  ): Promise<EnrollmentStateResponseDto> {
    return this.enrollmentsService.setPassword(params.publicId, body.password);
  }

  @Put(':publicId/occupation')
  @ApiEndpoint({
    summary: 'Set enrollment occupation',
    description:
      'Validates selected occupationCode against the active occupations table and advances enrollment step to VIDEO_VERIFICATION.',
    params: { publicId: enrollmentPublicIdSchema },
    body: enrollmentOccupationSchema,
    response: {
      status: HttpStatus.OK,
      description: 'Enrollment occupation saved successfully',
      message: 'Enrollment occupation saved successfully',
      schema: enrollmentStateResponseSchema,
    },
    errors: [
      {
        status: HttpStatus.BAD_REQUEST,
        description: 'Request validation failed',
        codes: ['VALIDATION_FAILED'],
      },
      {
        status: HttpStatus.NOT_FOUND,
        description: 'Enrollment record not found',
        codes: ['ENROLLMENT_NOT_FOUND'],
      },
      {
        status: HttpStatus.CONFLICT,
        description: 'Step not allowed, enrollment locked, or stale version',
        codes: ['ENROLLMENT_STEP_NOT_ALLOWED', 'ENROLLMENT_LOCKED', 'ENROLLMENT_CHANGED'],
      },
      {
        status: HttpStatus.GONE,
        description: 'Enrollment has expired',
        codes: ['ENROLLMENT_EXPIRED'],
      },
      {
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        description: 'Selected occupation code is invalid or inactive',
        codes: ['INVALID_OCCUPATION'],
      },
      {
        status: HttpStatus.TOO_MANY_REQUESTS,
        description: 'Endpoint IP rate limit exceeded',
        codes: ['RATE_LIMITED'],
      },
    ],
  })
  async setOccupation(
    @Param(new ZodValidationPipe(enrollmentPublicIdParamSchema))
    params: EnrollmentPublicIdParamDto,
    @Body(new ZodValidationPipe(enrollmentOccupationSchema)) body: EnrollmentOccupationDto,
  ): Promise<EnrollmentStateResponseDto> {
    return this.enrollmentsService.setOccupation(params.publicId, body.occupationCode);
  }

  @Put(':publicId/video')
  @RateLimit({ scope: 'endpoint', short: { limit: 3 }, long: { limit: 10 } })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    required: true,
    description: 'Multipart form with a single binary MP4 or WebM video file (max 20 MB)',
    schema: {
      type: 'object',
      required: ['video'],
      properties: {
        video: {
          type: 'string',
          format: 'binary',
          description: 'Selfie verification video (MP4 or WebM, max 20 MB)',
        },
      },
      additionalProperties: false,
    },
  })
  @ApiEndpoint({
    summary: 'Upload enrollment verification video',
    description:
      'Streams a single MP4 or WebM video file (max 20 MB, verified by magic bytes) to object storage, transitions enrollment to PENDING_REVIEW/COMPLETED, and removes any uploaded object on failure.',
    params: { publicId: enrollmentPublicIdSchema },
    response: {
      status: HttpStatus.OK,
      description: 'Enrollment verification video uploaded successfully',
      message: 'Enrollment verification video uploaded successfully',
      schema: enrollmentStateResponseSchema,
    },
    errors: [
      {
        status: HttpStatus.BAD_REQUEST,
        description: 'Malformed publicId, non-multipart request, or missing video file',
        codes: ['VALIDATION_FAILED', 'VIDEO_REQUIRED'],
      },
      {
        status: HttpStatus.NOT_FOUND,
        description: 'Enrollment record not found',
        codes: ['ENROLLMENT_NOT_FOUND'],
      },
      {
        status: HttpStatus.CONFLICT,
        description: 'Step not allowed, enrollment locked, or stale version',
        codes: ['ENROLLMENT_STEP_NOT_ALLOWED', 'ENROLLMENT_LOCKED', 'ENROLLMENT_CHANGED'],
      },
      {
        status: HttpStatus.GONE,
        description: 'Enrollment has expired',
        codes: ['ENROLLMENT_EXPIRED'],
      },
      {
        status: HttpStatus.PAYLOAD_TOO_LARGE,
        description: 'Video file exceeds the 20 MB limit',
        codes: ['VIDEO_TOO_LARGE'],
      },
      {
        status: HttpStatus.UNSUPPORTED_MEDIA_TYPE,
        description: 'Video magic bytes are not valid MP4 or WebM',
        codes: ['VIDEO_TYPE_NOT_ALLOWED'],
      },
      {
        status: HttpStatus.TOO_MANY_REQUESTS,
        description: 'Endpoint IP rate limit exceeded',
        codes: ['RATE_LIMITED'],
      },
    ],
  })
  async uploadVideo(
    @Param(new ZodValidationPipe(enrollmentPublicIdParamSchema))
    params: EnrollmentPublicIdParamDto,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<EnrollmentStateResponseDto> {
    const abortController = new AbortController();
    const onReplyClose = () => {
      if (!reply.raw.writableFinished) {
        abortController.abort();
      }
    };
    reply.raw.once('close', onReplyClose);

    try {
      return await this.enrollmentsService.uploadVideo(
        params.publicId,
        request,
        abortController.signal,
      );
    } catch (error) {
      if (error instanceof AppException && error.code === 'VIDEO_TOO_LARGE') {
        reply.header('connection', 'close');
      }
      throw error;
    } finally {
      reply.raw.off('close', onReplyClose);
    }
  }
}
