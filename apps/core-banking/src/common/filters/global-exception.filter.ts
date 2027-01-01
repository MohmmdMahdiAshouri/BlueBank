import { OptimisticLockError } from '@mikro-orm/core';
import { ArgumentsHost, Catch, ExceptionFilter, HttpStatus, Logger } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { ThrottlerException, throttlerMessage } from '@nestjs/throttler';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { ZodError } from 'zod';
import { AppException } from '../exceptions/app.exception';
import {
  createErrorEnvelope,
  type ApiErrorResponse,
  type ValidationErrorDetail,
} from '../result/api-result.types';
import {
  mapAllowlistedClientHttpException,
  matchFastifyClientError,
} from './http-exception.mapper';

export type { ApiErrorResponse, ValidationErrorDetail };

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GlobalExceptionFilter.name);

  constructor(private readonly httpAdapterHost: HttpAdapterHost) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const { httpAdapter } = this.httpAdapterHost;
    const ctx = host.switchToHttp();
    const request = ctx.getRequest<FastifyRequest>();
    const response = ctx.getResponse<FastifyReply>();

    const path = httpAdapter.getRequestUrl(request);
    const timestamp = new Date().toISOString();

    const { statusCode, body } = this.buildErrorResponse(exception, path, timestamp);

    if (httpAdapter.isHeadersSent(response)) {
      httpAdapter.end(response);
      return;
    }

    httpAdapter.reply(response, body, statusCode);
  }

  private buildErrorResponse(
    exception: unknown,
    path: string,
    timestamp: string,
  ): { statusCode: number; body: ApiErrorResponse } {
    if (exception instanceof ZodError) {
      const details: ValidationErrorDetail[] = exception.issues.map((issue) => ({
        path: issue.path.map((segment) => String(segment)).join('.'),
        message: issue.message,
      }));

      return {
        statusCode: HttpStatus.BAD_REQUEST,
        body: createErrorEnvelope({
          statusCode: HttpStatus.BAD_REQUEST,
          code: 'VALIDATION_FAILED',
          message: 'اطلاعات ارسالی نامعتبر است',
          details,
          path,
          timestamp,
        }),
      };
    }

    if (exception instanceof AppException) {
      const statusCode = exception.getStatus();

      return {
        statusCode,
        body: createErrorEnvelope({
          statusCode,
          code: exception.code,
          message: exception.message,
          details: exception.details,
          path,
          timestamp,
        }),
      };
    }

    if (exception instanceof OptimisticLockError) {
      return {
        statusCode: HttpStatus.CONFLICT,
        body: createErrorEnvelope({
          statusCode: HttpStatus.CONFLICT,
          code: 'ENROLLMENT_CHANGED',
          message: 'وضعیت پرونده تغییر کرده است؛ لطفاً صفحه را بازآوری کرده و دوباره تلاش کنید',
          path,
          timestamp,
        }),
      };
    }

    if (exception instanceof ThrottlerException) {
      const statusCode = exception.getStatus();
      const rawMessage = exception.message.trim();
      const message =
        rawMessage.length > 0 && rawMessage !== throttlerMessage
          ? rawMessage
          : 'تعداد درخواست‌های شما بیش از حد مجاز است؛ لطفاً کمی بعد دوباره تلاش کنید';

      return {
        statusCode,
        body: createErrorEnvelope({
          statusCode,
          code: 'RATE_LIMITED',
          message,
          path,
          timestamp,
        }),
      };
    }

    const clientHttpError = mapAllowlistedClientHttpException(exception);
    if (clientHttpError) {
      return {
        statusCode: clientHttpError.statusCode,
        body: createErrorEnvelope({
          statusCode: clientHttpError.statusCode,
          code: clientHttpError.code,
          message: clientHttpError.message,
          details: clientHttpError.details,
          path,
          timestamp,
        }),
      };
    }

    const fastifyClientError = matchFastifyClientError(exception);
    if (fastifyClientError) {
      return {
        statusCode: fastifyClientError.statusCode,
        body: createErrorEnvelope({
          statusCode: fastifyClientError.statusCode,
          code: fastifyClientError.code,
          message: fastifyClientError.message,
          path,
          timestamp,
        }),
      };
    }

    this.logger.error(
      `Unhandled exception on ${path}: ${exception instanceof Error ? exception.message : String(exception)}`,
      exception instanceof Error ? exception.stack : undefined,
    );

    return {
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      body: createErrorEnvelope({
        statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
        code: 'INTERNAL_ERROR',
        message: 'خطای داخلی سرور رخ داده است',
        path,
        timestamp,
      }),
    };
  }
}
