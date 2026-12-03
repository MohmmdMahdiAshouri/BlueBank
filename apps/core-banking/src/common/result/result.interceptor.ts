import {
  CallHandler,
  ExecutionContext,
  HttpStatus,
  Injectable,
  NestInterceptor,
  Optional,
  RequestMethod,
  StreamableFile,
} from '@nestjs/common';
import { HTTP_CODE_METADATA, METHOD_METADATA } from '@nestjs/common/constants';
import { HttpAdapterHost, Reflector } from '@nestjs/core';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import {
  createSuccessEnvelope,
  isApiResultEnvelope,
  type ApiSuccessResponse,
} from './api-result.types';
import {
  BYPASS_RESULT_METADATA,
  DEFAULT_SUCCESS_MESSAGE,
  RESULT_MESSAGE_METADATA,
} from './result.decorators';

function resolveSuccessStatusCode(context: ExecutionContext, response: FastifyReply): number {
  const handler = context.getHandler();
  const explicitHttpCode = Reflect.getMetadata(HTTP_CODE_METADATA, handler) as number | undefined;
  if (explicitHttpCode !== undefined) {
    return explicitHttpCode;
  }

  if (typeof response.statusCode === 'number' && response.statusCode !== HttpStatus.OK) {
    return response.statusCode;
  }

  const requestMethod = Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod | undefined;
  return requestMethod === RequestMethod.POST ? HttpStatus.CREATED : HttpStatus.OK;
}

@Injectable()
export class ResultInterceptor implements NestInterceptor {
  constructor(
    @Optional() private readonly httpAdapterHost?: HttpAdapterHost,
    @Optional() private readonly reflector?: Reflector,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') {
      return next.handle();
    }

    const handler = context.getHandler();
    const controller = context.getClass();
    const shouldBypass =
      this.reflector?.getAllAndOverride<boolean>(BYPASS_RESULT_METADATA, [handler, controller]) ??
      (Reflect.getMetadata(BYPASS_RESULT_METADATA, handler) as boolean | undefined) ??
      false;

    if (shouldBypass) {
      return next.handle();
    }

    const http = context.switchToHttp();
    const request = http.getRequest<FastifyRequest>();
    const response = http.getResponse<FastifyReply>();
    const statusCode = resolveSuccessStatusCode(context, response);

    if (statusCode === HttpStatus.NO_CONTENT) {
      return next.handle();
    }

    const path = this.httpAdapterHost?.httpAdapter
      ? this.httpAdapterHost.httpAdapter.getRequestUrl(request)
      : request.url;
    const message =
      this.reflector?.getAllAndOverride<string>(RESULT_MESSAGE_METADATA, [handler, controller]) ??
      (Reflect.getMetadata(RESULT_MESSAGE_METADATA, handler) as string | undefined) ??
      DEFAULT_SUCCESS_MESSAGE;

    return next.handle().pipe(
      map((value): unknown => {
        if (value instanceof StreamableFile) {
          return value;
        }

        if (isApiResultEnvelope(value)) {
          return value;
        }

        return createSuccessEnvelope({
          statusCode,
          message,
          data: value === undefined ? null : value,
          path,
        }) satisfies ApiSuccessResponse<unknown>;
      }),
    );
  }
}
