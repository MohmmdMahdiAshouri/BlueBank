import { OptimisticLockError } from '@mikro-orm/core';
import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import {
  BadGatewayException,
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  type ArgumentsHost,
} from '@nestjs/common';
import type { HttpAdapterHost } from '@nestjs/core';
import { ThrottlerException } from '@nestjs/throttler';
import { z } from 'zod';
import { AppException } from '../exceptions/app.exception';
import { GlobalExceptionFilter, type ApiErrorResponse } from './global-exception.filter';

interface CapturedReply {
  statusCode: number;
  body: ApiErrorResponse;
}

function createFilterHarness(requestOverrides: { url?: string } = {}) {
  let capturedReply: CapturedReply | undefined;
  const request = {
    url: '/api/v1/test',
    ...requestOverrides,
  };
  const response = {};

  const httpAdapter = {
    getRequestUrl: () => request.url,
    isHeadersSent: () => false,
    reply: (_res: unknown, body: ApiErrorResponse, statusCode: number) => {
      capturedReply = { statusCode, body };
    },
    end: () => undefined,
  };

  const host = {
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => response,
    }),
  } as unknown as ArgumentsHost;

  const filter = new GlobalExceptionFilter({ httpAdapter } as unknown as HttpAdapterHost);

  return {
    filter,
    host,
    getCapturedReply: () => capturedReply,
  };
}

describe('GlobalExceptionFilter', () => {
  it('formats ZodError into unified 400 VALIDATION_FAILED response', () => {
    // Arrange
    const { filter, host, getCapturedReply } = createFilterHarness({
      url: '/api/v1/accounts',
    });
    const parsed = z
      .object({
        user: z.object({ email: z.email() }),
        amount: z.number().positive(),
      })
      .safeParse({ user: { email: 'bad' }, amount: -1 });
    assert.equal(parsed.success, false);

    // Act
    filter.catch(parsed.error, host);
    const reply = getCapturedReply();

    // Assert
    assert.ok(reply);
    assert.equal(reply.statusCode, HttpStatus.BAD_REQUEST);
    assert.equal(reply.body.success, false);
    assert.equal(reply.body.statusCode, HttpStatus.BAD_REQUEST);
    assert.equal(reply.body.message, 'اطلاعات ارسالی نامعتبر است');
    assert.equal(reply.body.data, null);
    assert.equal(reply.body.error.code, 'VALIDATION_FAILED');
    assert.deepEqual(reply.body.error.details, [
      { path: 'user.email', message: parsed.error.issues[0].message },
      { path: 'amount', message: parsed.error.issues[1].message },
    ]);
    assert.equal(reply.body.path, '/api/v1/accounts');
    assert.ok(!Number.isNaN(Date.parse(reply.body.timestamp)));
  });

  it('exposes AppException status, code, message, and optional details inside unified envelope', () => {
    // Arrange
    const { filter, host, getCapturedReply } = createFilterHarness();
    const exception = new AppException(
      'INSUFFICIENT_FUNDS',
      HttpStatus.UNPROCESSABLE_ENTITY,
      'Account balance is too low',
      { available: 50 },
    );

    // Act
    filter.catch(exception, host);
    const reply = getCapturedReply();

    // Assert
    assert.ok(reply);
    assert.equal(reply.statusCode, HttpStatus.UNPROCESSABLE_ENTITY);
    assert.equal(reply.body.success, false);
    assert.equal(reply.body.statusCode, HttpStatus.UNPROCESSABLE_ENTITY);
    assert.equal(reply.body.message, 'Account balance is too low');
    assert.equal(reply.body.data, null);
    assert.equal(reply.body.error.code, 'INSUFFICIENT_FUNDS');
    assert.deepEqual(reply.body.error.details, { available: 50 });
  });

  it('formats ThrottlerException into 429 RATE_LIMITED with unified envelope and Persian message', () => {
    // Arrange
    const { filter, host, getCapturedReply } = createFilterHarness({
      url: '/api/v1/enrollments/challenge',
    });
    const exception = new ThrottlerException();

    // Act
    filter.catch(exception, host);
    const reply = getCapturedReply();

    // Assert
    assert.ok(reply);
    assert.equal(reply.statusCode, HttpStatus.TOO_MANY_REQUESTS);
    assert.equal(reply.body.success, false);
    assert.equal(reply.body.statusCode, HttpStatus.TOO_MANY_REQUESTS);
    assert.equal(
      reply.body.message,
      'تعداد درخواست‌های شما بیش از حد مجاز است؛ لطفاً کمی بعد دوباره تلاش کنید',
    );
    assert.equal(reply.body.data, null);
    assert.equal(reply.body.error.code, 'RATE_LIMITED');
    assert.equal('details' in reply.body.error, false);
    assert.equal(reply.body.path, '/api/v1/enrollments/challenge');
  });

  it('formats allowlisted client HttpExceptions and Fastify 4xx body errors', () => {
    // Arrange
    const { filter, host, getCapturedReply } = createFilterHarness();
    const forbidden = new ForbiddenException('Access denied');
    const notFound = new NotFoundException('Resource missing');
    const badRequestWithArray = new BadRequestException(['first issue', 'second issue']);
    const fastifyMalformedJson = Object.assign(new SyntaxError('Unexpected token'), {
      code: 'FST_ERR_CTP_INVALID_JSON_BODY',
      statusCode: 400,
    });
    const wrappedFastifyMalformedJson = new HttpException('Unexpected token', 400, {
      cause: fastifyMalformedJson,
    });

    // Act
    filter.catch(forbidden, host);
    const forbiddenReply = getCapturedReply();
    filter.catch(notFound, host);
    const notFoundReply = getCapturedReply();
    filter.catch(badRequestWithArray, host);
    const badRequestReply = getCapturedReply();
    filter.catch(fastifyMalformedJson, host);
    const malformedJsonReply = getCapturedReply();
    filter.catch(wrappedFastifyMalformedJson, host);
    const wrappedMalformedJsonReply = getCapturedReply();

    // Assert
    assert.equal(forbiddenReply?.statusCode, HttpStatus.FORBIDDEN);
    assert.equal(forbiddenReply?.body.success, false);
    assert.equal(forbiddenReply?.body.data, null);
    assert.equal(forbiddenReply?.body.error.code, 'FORBIDDEN');
    assert.equal(forbiddenReply?.body.message, 'Access denied');
    assert.equal('details' in (forbiddenReply?.body.error ?? {}), false);

    assert.equal(notFoundReply?.statusCode, HttpStatus.NOT_FOUND);
    assert.equal(notFoundReply?.body.error.code, 'NOT_FOUND');
    assert.equal(notFoundReply?.body.message, 'Resource missing');

    assert.equal(badRequestReply?.statusCode, HttpStatus.BAD_REQUEST);
    assert.equal(badRequestReply?.body.error.code, 'BAD_REQUEST');
    assert.deepEqual(badRequestReply?.body.error.details, ['first issue', 'second issue']);

    assert.equal(malformedJsonReply?.statusCode, HttpStatus.BAD_REQUEST);
    assert.equal(malformedJsonReply?.body.error.code, 'BAD_REQUEST');
    assert.equal(malformedJsonReply?.body.message, 'ساختار JSON بدنه درخواست نامعتبر است');

    assert.equal(wrappedMalformedJsonReply?.statusCode, HttpStatus.BAD_REQUEST);
    assert.equal(wrappedMalformedJsonReply?.body.error.code, 'BAD_REQUEST');
    assert.equal(wrappedMalformedJsonReply?.body.message, 'ساختار JSON بدنه درخواست نامعتبر است');
  });

  it('does not expose non-client HttpExceptions (5xx/unlisted) and maps them to 500 Server error occurred', (t) => {
    // Arrange
    const { filter, host, getCapturedReply } = createFilterHarness({
      url: '/api/v1/internal',
    });
    const errorLogMock = mock.method(Logger.prototype, 'error', () => undefined);
    t.after(() => errorLogMock.mock.restore());
    const internalHttp = new InternalServerErrorException('Database host db.internal failed');
    const unavailable = new ServiceUnavailableException('Redis password mismatch');
    const badGateway = new BadGatewayException('Upstream core switch failed');
    const genericHttp = new HttpException('Secret internal state', HttpStatus.I_AM_A_TEAPOT);

    // Act
    filter.catch(internalHttp, host);
    const internalReply = getCapturedReply();
    filter.catch(unavailable, host);
    const unavailableReply = getCapturedReply();
    filter.catch(badGateway, host);
    const badGatewayReply = getCapturedReply();
    filter.catch(genericHttp, host);
    const genericReply = getCapturedReply();

    // Assert
    for (const reply of [internalReply, unavailableReply, badGatewayReply, genericReply]) {
      assert.ok(reply);
      assert.equal(reply.statusCode, HttpStatus.INTERNAL_SERVER_ERROR);
      assert.equal(reply.body.success, false);
      assert.equal(reply.body.statusCode, HttpStatus.INTERNAL_SERVER_ERROR);
      assert.equal(reply.body.message, 'خطای داخلی سرور رخ داده است');
      assert.equal(reply.body.data, null);
      assert.equal(reply.body.error.code, 'INTERNAL_ERROR');
      assert.equal('details' in reply.body.error, false);
    }
    assert.equal(JSON.stringify(internalReply?.body).includes('db.internal'), false);
    assert.equal(JSON.stringify(unavailableReply?.body).includes('password'), false);
    assert.equal(JSON.stringify(genericReply?.body).includes('Secret internal state'), false);
    assert.equal(errorLogMock.mock.callCount(), 4);
  });

  it('logs plain unhandled Errors and returns generic 500 Persian message without leaking details', (t) => {
    // Arrange
    const { filter, host, getCapturedReply } = createFilterHarness({
      url: '/api/v1/boom',
    });
    const errorLogMock = mock.method(Logger.prototype, 'error', () => undefined);
    t.after(() => errorLogMock.mock.restore());
    const secretError = new Error('postgres://admin:supersecret@db.internal:5432/ledger');

    // Act
    filter.catch(secretError, host);
    const reply = getCapturedReply();

    // Assert
    assert.ok(reply);
    assert.equal(reply.statusCode, HttpStatus.INTERNAL_SERVER_ERROR);
    assert.equal(reply.body.success, false);
    assert.equal(reply.body.statusCode, HttpStatus.INTERNAL_SERVER_ERROR);
    assert.equal(reply.body.message, 'خطای داخلی سرور رخ داده است');
    assert.equal(reply.body.data, null);
    assert.equal(reply.body.error.code, 'INTERNAL_ERROR');
    assert.equal('details' in reply.body.error, false);
    assert.equal(reply.body.path, '/api/v1/boom');
    assert.equal(JSON.stringify(reply.body).includes('supersecret'), false);
    assert.equal(JSON.stringify(reply.body).includes('global-exception.filter'), false);
    assert.equal(errorLogMock.mock.callCount(), 1);
    assert.match(String(errorLogMock.mock.calls[0].arguments[0]), /supersecret/);
    assert.equal(errorLogMock.mock.calls[0].arguments[1], secretError.stack);
  });

  it('maps MikroORM OptimisticLockError to 409 ENROLLMENT_CHANGED with Persian message', () => {
    // Arrange
    const { filter, host, getCapturedReply } = createFilterHarness({
      url: '/api/v1/enrollments/verify',
    });
    const exception = new OptimisticLockError('Enrollment was modified concurrently', {
      id: '1',
    });

    // Act
    filter.catch(exception, host);
    const reply = getCapturedReply();

    // Assert
    assert.ok(reply);
    assert.equal(reply.statusCode, HttpStatus.CONFLICT);
    assert.equal(reply.body.success, false);
    assert.equal(reply.body.statusCode, HttpStatus.CONFLICT);
    assert.equal(
      reply.body.message,
      'وضعیت پرونده تغییر کرده است؛ لطفاً صفحه را بازآوری کرده و دوباره تلاش کنید',
    );
    assert.equal(reply.body.data, null);
    assert.equal(reply.body.error.code, 'ENROLLMENT_CHANGED');
    assert.equal('details' in reply.body.error, false);
    assert.equal(reply.body.path, '/api/v1/enrollments/verify');
  });
});
