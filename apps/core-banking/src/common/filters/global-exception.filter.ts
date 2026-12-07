import {
  ArgumentsHost,
  BadRequestException,
  Catch,
  ConflictException,
  ExceptionFilter,
  ForbiddenException,
  GoneException,
  HttpException,
  HttpStatus,
  Logger,
  MethodNotAllowedException,
  NotAcceptableException,
  NotFoundException,
  PayloadTooLargeException,
  PreconditionFailedException,
  RequestTimeoutException,
  UnauthorizedException,
  UnprocessableEntityException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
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

export type { ApiErrorResponse, ValidationErrorDetail };

type ClientHttpExceptionConstructor = new (...args: never[]) => HttpException;

const CLIENT_HTTP_EXCEPTION_CLASSES = new Set<ClientHttpExceptionConstructor>([
  BadRequestException,
  UnauthorizedException,
  ForbiddenException,
  NotFoundException,
  MethodNotAllowedException,
  NotAcceptableException,
  RequestTimeoutException,
  ConflictException,
  GoneException,
  PreconditionFailedException,
  PayloadTooLargeException,
  UnsupportedMediaTypeException,
  UnprocessableEntityException,
]);

const FASTIFY_CLIENT_ERRORS: Record<string, { statusCode: number; code: string; message: string }> =
  {
    FST_ERR_CTP_INVALID_JSON_BODY: {
      statusCode: HttpStatus.BAD_REQUEST,
      code: 'BAD_REQUEST',
      message: 'Invalid JSON request body',
    },
    FST_ERR_CTP_EMPTY_JSON_BODY: {
      statusCode: HttpStatus.BAD_REQUEST,
      code: 'BAD_REQUEST',
      message: 'Request body cannot be empty',
    },
    FST_ERR_CTP_INVALID_CONTENT_LENGTH: {
      statusCode: HttpStatus.BAD_REQUEST,
      code: 'BAD_REQUEST',
      message: 'Invalid Content-Length header',
    },
    FST_ERR_CTP_BODY_TOO_LARGE: {
      statusCode: HttpStatus.PAYLOAD_TOO_LARGE,
      code: 'PAYLOAD_TOO_LARGE',
      message: 'Request body exceeds the maximum allowed size',
    },
    FST_ERR_CTP_INVALID_MEDIA_TYPE: {
      statusCode: HttpStatus.UNSUPPORTED_MEDIA_TYPE,
      code: 'UNSUPPORTED_MEDIA_TYPE',
      message: 'Unsupported media type',
    },
  };

function formatHttpExceptionCode(name: string): string {
  if (!name || name === 'HttpException') {
    return 'HTTP_EXCEPTION';
  }

  const base = name.endsWith('Exception') ? name.slice(0, -'Exception'.length) : name;
  if (!base) {
    return 'HTTP_EXCEPTION';
  }

  return base
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')
    .toUpperCase();
}

function isAllowlistedClientHttpException(exception: unknown): exception is HttpException {
  if (!(exception instanceof HttpException)) {
    return false;
  }

  const status = exception.getStatus();
  if (status < HttpStatus.BAD_REQUEST || status >= HttpStatus.INTERNAL_SERVER_ERROR) {
    return false;
  }

  return CLIENT_HTTP_EXCEPTION_CLASSES.has(exception.constructor as ClientHttpExceptionConstructor);
}

function extractClientHttpExceptionPayload(exception: HttpException): {
  message: string;
  details?: unknown;
} {
  const response = exception.getResponse();

  if (typeof response === 'string') {
    return { message: response };
  }

  if (response && typeof response === 'object' && !(response instanceof Error)) {
    const record = response as Record<string, unknown>;
    if (typeof record.message === 'string') {
      return {
        message: record.message,
        ...(record.details !== undefined ? { details: record.details } : {}),
      };
    }

    if (Array.isArray(record.message)) {
      return {
        message: exception.message,
        details: record.message,
      };
    }

    if (record.details !== undefined) {
      return {
        message: exception.message,
        details: record.details,
      };
    }
  }

  return { message: exception.message };
}

function extractErrorCode(candidate: unknown): string | undefined {
  if (!candidate || typeof candidate !== 'object') {
    return undefined;
  }

  const code = (candidate as { code?: unknown }).code;
  return typeof code === 'string' ? code : undefined;
}

function matchFastifyClientError(
  exception: unknown,
): { statusCode: number; code: string; message: string } | undefined {
  const directCode = extractErrorCode(exception);
  if (directCode && FASTIFY_CLIENT_ERRORS[directCode]) {
    return FASTIFY_CLIENT_ERRORS[directCode];
  }

  if (exception instanceof HttpException && exception.cause) {
    const causeCode = extractErrorCode(exception.cause);
    if (causeCode && FASTIFY_CLIENT_ERRORS[causeCode]) {
      return FASTIFY_CLIENT_ERRORS[causeCode];
    }
  }

  return undefined;
}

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

    if (!httpAdapter.isHeadersSent(response)) {
      httpAdapter.reply(response, body, statusCode);
    } else {
      httpAdapter.end(response);
    }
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
          message: 'Validation failed',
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

    if (isAllowlistedClientHttpException(exception)) {
      const statusCode = exception.getStatus();
      const { message, details } = extractClientHttpExceptionPayload(exception);

      return {
        statusCode,
        body: createErrorEnvelope({
          statusCode,
          code: formatHttpExceptionCode(exception.name),
          message,
          details,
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
        message: 'Server error occurred',
        path,
        timestamp,
      }),
    };
  }
}
