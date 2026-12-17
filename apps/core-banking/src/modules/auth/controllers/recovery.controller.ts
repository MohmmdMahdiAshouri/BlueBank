import { Body, Controller, HttpCode, HttpStatus, Post, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { FastifyRequest } from 'fastify';
import { ZodValidationPipe } from '../../../common/pipes/zod-validation.pipe';
import { RateLimit } from '../../../common/throttler/rate-limit.decorator';
import { ApiEndpoint } from '../../../docs/api-endpoint.decorator';
import { extractRequestClientMeta } from '../crypto/request-meta.util';
import { Public } from '../decorators/public.decorator';
import {
  type ForgotPasswordVerifyResponseDto,
  forgotPasswordVerifyResponseSchema,
  type ForgotUsernameVerifyResponseDto,
  forgotUsernameVerifyResponseSchema,
} from '../schemas/auth-response.schema';
import {
  type ForgotPasswordConfirmDto,
  forgotPasswordConfirmSchema,
  type ForgotPasswordDto,
  forgotPasswordSchema,
  type ForgotPasswordVerifyDto,
  forgotPasswordVerifySchema,
  type ForgotUsernameDto,
  forgotUsernameSchema,
  type ForgotUsernameVerifyDto,
  forgotUsernameVerifySchema,
} from '../schemas/recovery.schema';
import { AuthRecoveryService } from '../services/auth-recovery.service';

@ApiTags('Account Recovery')
@Public()
@Controller('auth/recovery')
export class RecoveryController {
  constructor(private readonly authRecoveryService: AuthRecoveryService) {}

  @Post('forgot-username')
  @HttpCode(HttpStatus.OK)
  @RateLimit({ scope: 'endpoint', short: { limit: 3 }, long: { limit: 15 } })
  @ApiEndpoint({
    summary: 'Initiate username recovery via phone OTP',
    description:
      'Returns a generic anti-enumeration 200 response while enforcing IP and per-phone sliding-window limits and dispatching an OTP via SmsProvider when an active customer exists.',
    body: forgotUsernameSchema,
    response: {
      status: HttpStatus.OK,
      description: 'Generic recovery initiation response',
      message: 'در صورت وجود حساب کاربری فعال، کد تایید به شماره شما ارسال خواهد شد',
    },
    errors: [HttpStatus.TOO_MANY_REQUESTS],
  })
  async forgotUsername(
    @Body(new ZodValidationPipe(forgotUsernameSchema)) body: ForgotUsernameDto,
    @Req() request: FastifyRequest,
  ): Promise<void> {
    await this.authRecoveryService.initiateForgotUsername(
      body.phoneNumber,
      extractRequestClientMeta(request),
    );
  }

  @Post('forgot-username/verify')
  @HttpCode(HttpStatus.OK)
  @RateLimit({ scope: 'endpoint', short: { limit: 5 }, long: { limit: 15 } })
  @ApiEndpoint({
    summary: 'Verify username recovery OTP',
    description:
      'Verifies the 6-digit OTP (max 3 attempts), sends the username via SMS, and returns a masked username.',
    body: forgotUsernameVerifySchema,
    response: {
      status: HttpStatus.OK,
      description: 'Username recovery verified',
      message: 'نام کاربری شما از طریق پیامک ارسال شد',
      schema: forgotUsernameVerifyResponseSchema,
    },
    errors: [HttpStatus.UNPROCESSABLE_ENTITY, HttpStatus.TOO_MANY_REQUESTS],
  })
  async forgotUsernameVerify(
    @Body(new ZodValidationPipe(forgotUsernameVerifySchema)) body: ForgotUsernameVerifyDto,
    @Req() request: FastifyRequest,
  ): Promise<ForgotUsernameVerifyResponseDto> {
    return this.authRecoveryService.verifyForgotUsername(
      body.phoneNumber,
      body.otp,
      extractRequestClientMeta(request),
    );
  }

  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  @RateLimit({ scope: 'endpoint', short: { limit: 3 }, long: { limit: 15 } })
  @ApiEndpoint({
    summary: 'Initiate password recovery via phone OTP',
    description:
      'Stores a hashed 6-digit OTP in Redis (180s TTL, max 3 attempts) with anti-enumeration generic response.',
    body: forgotPasswordSchema,
    response: {
      status: HttpStatus.OK,
      description: 'Generic password recovery initiation response',
      message: 'در صورت وجود حساب کاربری فعال، کد بازیابی رمز عبور ارسال خواهد شد',
    },
    errors: [HttpStatus.TOO_MANY_REQUESTS],
  })
  async forgotPassword(
    @Body(new ZodValidationPipe(forgotPasswordSchema)) body: ForgotPasswordDto,
    @Req() request: FastifyRequest,
  ): Promise<void> {
    await this.authRecoveryService.initiateForgotPassword(
      body.phoneNumber,
      extractRequestClientMeta(request),
    );
  }

  @Post('forgot-password/verify')
  @HttpCode(HttpStatus.OK)
  @RateLimit({ scope: 'endpoint', short: { limit: 5 }, long: { limit: 15 } })
  @ApiEndpoint({
    summary: 'Verify password recovery OTP',
    description:
      'Verifies the 6-digit OTP (max 3 attempts) and returns a short-lived single-use password reset token.',
    body: forgotPasswordVerifySchema,
    response: {
      status: HttpStatus.OK,
      description: 'Password recovery OTP verified',
      message: 'کد بازیابی تایید شد',
      schema: forgotPasswordVerifyResponseSchema,
    },
    errors: [HttpStatus.UNPROCESSABLE_ENTITY, HttpStatus.TOO_MANY_REQUESTS],
  })
  async forgotPasswordVerify(
    @Body(new ZodValidationPipe(forgotPasswordVerifySchema)) body: ForgotPasswordVerifyDto,
  ): Promise<ForgotPasswordVerifyResponseDto> {
    return this.authRecoveryService.verifyForgotPasswordOtp(body.phoneNumber, body.otp);
  }

  @Post('forgot-password/confirm')
  @HttpCode(HttpStatus.OK)
  @RateLimit({ scope: 'endpoint', short: { limit: 5 }, long: { limit: 15 } })
  @ApiEndpoint({
    summary: 'Complete password reset, revoke all sessions, and activate 24h Cooling-Off',
    description:
      'Consumes single-use reset token, updates Argon2id password hash, revokes all active user sessions in PostgreSQL & Redis, and activates 24h Cooling-Off.',
    body: forgotPasswordConfirmSchema,
    response: {
      status: HttpStatus.OK,
      description: 'Password reset completed',
      message: 'رمز عبور با موفقیت تغییر یافت و تمامی نشست‌های قبلی لغو شدند',
    },
    errors: [HttpStatus.UNAUTHORIZED, HttpStatus.FORBIDDEN, HttpStatus.TOO_MANY_REQUESTS],
  })
  async forgotPasswordConfirm(
    @Body(new ZodValidationPipe(forgotPasswordConfirmSchema)) body: ForgotPasswordConfirmDto,
    @Req() request: FastifyRequest,
  ): Promise<void> {
    await this.authRecoveryService.confirmForgotPassword(
      body.resetToken,
      body.newPassword,
      extractRequestClientMeta(request),
    );
  }
}
