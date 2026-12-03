import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  RequestMethod,
  StreamableFile,
  type CallHandler,
  type ExecutionContext,
} from '@nestjs/common';
import { HTTP_CODE_METADATA, METHOD_METADATA } from '@nestjs/common/constants';
import type { HttpAdapterHost } from '@nestjs/core';
import { firstValueFrom, of } from 'rxjs';
import type { ApiSuccessResponse } from './api-result.types';
import {
  BypassResult,
  BYPASS_RESULT_METADATA,
  DEFAULT_SUCCESS_MESSAGE,
  ResultMessage,
  RESULT_MESSAGE_METADATA,
} from './result.decorators';
import { ResultInterceptor } from './result.interceptor';

@Controller('probe-result')
class ProbeResultController {
  @Get('plain')
  plain(): { id: string } {
    return { id: '1' };
  }

  @Post('created')
  created(): { id: string } {
    return { id: '2' };
  }

  @Post('ok-override')
  @HttpCode(HttpStatus.OK)
  @ResultMessage('Challenge stored')
  okOverride(): void {}

  @Get('no-content')
  @HttpCode(HttpStatus.NO_CONTENT)
  noContent(): void {}

  @Get('bypassed')
  @BypassResult()
  bypassed(): { raw: true } {
    return { raw: true };
  }
}

function createInterceptorContext(
  handlerName: keyof ProbeResultController,
  url = '/api/v1/probe-result',
  initialStatusCode = HttpStatus.OK,
): ExecutionContext {
  const controllerProto = ProbeResultController.prototype;
  const handler = controllerProto[handlerName] as (...args: unknown[]) => unknown;
  const request = { url };
  const response = { statusCode: initialStatusCode };

  return {
    getType: () => 'http',
    getClass: () => ProbeResultController,
    getHandler: () => handler,
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => response,
    }),
  } as unknown as ExecutionContext;
}

describe('ResultInterceptor', () => {
  it('wraps plain objects and falsy primitives into ApiSuccessResponse', async () => {
    // Arrange
    const interceptor = new ResultInterceptor({
      httpAdapter: { getRequestUrl: (req: { url: string }) => req.url },
    } as unknown as HttpAdapterHost);
    const getContext = createInterceptorContext('plain', '/api/v1/items');
    const nextZero: CallHandler = { handle: () => of(0) };
    const nextObj: CallHandler = { handle: () => of({ ok: true }) };

    // Act
    const zeroWrapped = (await firstValueFrom(
      interceptor.intercept(getContext, nextZero),
    )) as ApiSuccessResponse<number>;
    const objWrapped = (await firstValueFrom(
      interceptor.intercept(getContext, nextObj),
    )) as ApiSuccessResponse<{ ok: boolean }>;

    // Assert
    assert.equal(zeroWrapped.success, true);
    assert.equal(zeroWrapped.statusCode, HttpStatus.OK);
    assert.equal(zeroWrapped.message, DEFAULT_SUCCESS_MESSAGE);
    assert.equal(zeroWrapped.data, 0);
    assert.equal(zeroWrapped.error, null);
    assert.equal(zeroWrapped.path, '/api/v1/items');
    assert.ok(!Number.isNaN(Date.parse(zeroWrapped.timestamp)));

    assert.equal(objWrapped.success, true);
    assert.deepEqual(objWrapped.data, { ok: true });
    assert.equal(objWrapped.error, null);
  });

  it('resolves POST 201 default vs @HttpCode(200) and applies @ResultMessage metadata', async () => {
    // Arrange
    const interceptor = new ResultInterceptor();
    const postCreatedContext = createInterceptorContext('created', '/api/v1/items');
    const postOkContext = createInterceptorContext('okOverride', '/api/v1/enrollments/challenge');

    // Act
    const createdRes = (await firstValueFrom(
      interceptor.intercept(postCreatedContext, { handle: () => of({ id: '2' }) }),
    )) as ApiSuccessResponse<{ id: string }>;
    const emptyMetaRes = (await firstValueFrom(
      interceptor.intercept(postOkContext, { handle: () => of(undefined) }),
    )) as ApiSuccessResponse<null>;

    // Assert
    assert.equal(
      Reflect.getMetadata(METHOD_METADATA, ProbeResultController.prototype.created),
      RequestMethod.POST,
    );
    assert.equal(
      Reflect.getMetadata(HTTP_CODE_METADATA, ProbeResultController.prototype.okOverride),
      HttpStatus.OK,
    );
    assert.equal(
      Reflect.getMetadata(RESULT_MESSAGE_METADATA, ProbeResultController.prototype.okOverride),
      'Challenge stored',
    );
    assert.equal(
      Reflect.getMetadata(BYPASS_RESULT_METADATA, ProbeResultController.prototype.bypassed),
      true,
    );

    assert.equal(createdRes.statusCode, HttpStatus.CREATED);
    assert.deepEqual(createdRes.data, { id: '2' });
    assert.equal(createdRes.message, DEFAULT_SUCCESS_MESSAGE);

    assert.equal(emptyMetaRes.statusCode, HttpStatus.OK);
    assert.equal(emptyMetaRes.message, 'Challenge stored');
    assert.equal(emptyMetaRes.data, null);
    assert.equal(emptyMetaRes.error, null);
  });

  it('skips wrapping for 204 NO_CONTENT, @BypassResult, StreamableFile, and pre-wrapped envelopes', async () => {
    // Arrange
    const interceptor = new ResultInterceptor();
    const noContentContext = createInterceptorContext('noContent');
    const bypassedContext = createInterceptorContext('bypassed');
    const plainContext = createInterceptorContext('plain');
    const streamable = new StreamableFile(Readable.from(['hello']));
    const alreadyWrapped: ApiSuccessResponse<{ cached: true }> = {
      success: true,
      statusCode: 200,
      message: 'Prebuilt',
      data: { cached: true },
      error: null,
      path: '/api/v1/cached',
      timestamp: '2026-12-03T00:00:00.000Z',
    };

    // Act
    const noContentRes = await firstValueFrom(
      interceptor.intercept(noContentContext, { handle: () => of(undefined) }),
    );
    const bypassedRes = await firstValueFrom(
      interceptor.intercept(bypassedContext, { handle: () => of({ raw: true }) }),
    );
    const streamRes = await firstValueFrom(
      interceptor.intercept(plainContext, { handle: () => of(streamable) }),
    );
    const preWrappedRes = await firstValueFrom(
      interceptor.intercept(plainContext, { handle: () => of(alreadyWrapped) }),
    );

    // Assert
    assert.equal(noContentRes, undefined);
    assert.deepEqual(bypassedRes, { raw: true });
    assert.equal(streamRes, streamable);
    assert.equal(preWrappedRes, alreadyWrapped);
  });
});
