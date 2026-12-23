import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  HttpException,
  HttpStatus,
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

type ClientHttpExceptionConstructor = new (...args: never[]) => HttpException;

export interface MappedClientHttpError {
  statusCode: number;
  code: string;
  message: string;
  details?: unknown;
}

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

const FASTIFY_CLIENT_ERRORS: Record<string, MappedClientHttpError> = {
  FST_ERR_CTP_INVALID_JSON_BODY: {
    statusCode: HttpStatus.BAD_REQUEST,
    code: 'BAD_REQUEST',
    message: 'ساختار JSON بدنه درخواست نامعتبر است',
  },
  FST_ERR_CTP_EMPTY_JSON_BODY: {
    statusCode: HttpStatus.BAD_REQUEST,
    code: 'BAD_REQUEST',
    message: 'بدنه درخواست نمی‌تواند خالی باشد',
  },
  FST_ERR_CTP_INVALID_CONTENT_LENGTH: {
    statusCode: HttpStatus.BAD_REQUEST,
    code: 'BAD_REQUEST',
    message: 'هدر Content-Length نامعتبر است',
  },
  FST_ERR_CTP_BODY_TOO_LARGE: {
    statusCode: HttpStatus.PAYLOAD_TOO_LARGE,
    code: 'PAYLOAD_TOO_LARGE',
    message: 'حجم بدنه درخواست بیشتر از حد مجاز است',
  },
  FST_ERR_CTP_INVALID_MEDIA_TYPE: {
    statusCode: HttpStatus.UNSUPPORTED_MEDIA_TYPE,
    code: 'UNSUPPORTED_MEDIA_TYPE',
    message: 'نوع محتوای درخواست پشتیبانی نمی‌شود',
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

  if (!response || typeof response !== 'object' || response instanceof Error) {
    return { message: exception.message };
  }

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

  return { message: exception.message };
}

function extractErrorCode(candidate: unknown): string | undefined {
  if (!candidate || typeof candidate !== 'object') {
    return undefined;
  }

  const code = (candidate as { code?: unknown }).code;
  if (typeof code !== 'string') {
    return undefined;
  }

  return code;
}

export function mapAllowlistedClientHttpException(
  exception: unknown,
): MappedClientHttpError | undefined {
  if (!isAllowlistedClientHttpException(exception)) {
    return undefined;
  }

  const statusCode = exception.getStatus();
  const { message, details } = extractClientHttpExceptionPayload(exception);

  return {
    statusCode,
    code: formatHttpExceptionCode(exception.name),
    message,
    ...(details !== undefined ? { details } : {}),
  };
}

export function matchFastifyClientError(exception: unknown): MappedClientHttpError | undefined {
  const directCode = extractErrorCode(exception);
  if (directCode && FASTIFY_CLIENT_ERRORS[directCode]) {
    return FASTIFY_CLIENT_ERRORS[directCode];
  }

  if (!(exception instanceof HttpException) || !exception.cause) {
    return undefined;
  }

  const causeCode = extractErrorCode(exception.cause);
  if (!causeCode) {
    return undefined;
  }

  return FASTIFY_CLIENT_ERRORS[causeCode];
}
