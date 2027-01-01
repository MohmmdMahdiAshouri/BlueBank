import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ApiError } from './api-error.ts';
import { createApiClient } from './client.ts';
import { dispatchApiError, registerApiErrorHandler } from './error-handlers.ts';
import { getApiErrorMessage, SHARED_API_ERROR_MESSAGES } from './messages.ts';

function makeEnvelope(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    success: true,
    statusCode: 200,
    message: 'Request completed successfully',
    data: { ok: true },
    error: null,
    path: '/api/v1/enrollments/test',
    timestamp: '2026-12-26T12:00:00.000Z',
    ...overrides,
  });
}

describe('createApiClient', () => {
  it('unwraps a success envelope, normalizes baseUrl, sends JSON body, and omits Content-Type on bodyless GET', async () => {
    // Arrange
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const client = createApiClient({
      baseUrl: 'http://localhost:4000///',
      fetchFn: async (input, init) => {
        calls.push({ url: String(input), init: init ?? {} });
        return new Response(makeEnvelope({ data: { publicId: 'abc' } }), {
          status: 200,
          headers: { 'x-request-id': 'req-1' },
        });
      },
    });

    // Act
    const postResult = await client.request<{ publicId: string }>('/api/v1/enrollments/verify', {
      method: 'POST',
      body: { phoneNumber: '09123456789', otp: '123456' },
    });
    await client.request<null>('api/v1/enrollments/occupations');

    // Assert
    assert.deepEqual(postResult, { publicId: 'abc' });
    assert.equal(calls[0]?.url, 'http://localhost:4000/api/v1/enrollments/verify');
    assert.equal(calls[0]?.init.method, 'POST');
    assert.equal(new Headers(calls[0]?.init.headers).get('Content-Type'), 'application/json');
    assert.equal(
      calls[0]?.init.body,
      JSON.stringify({ phoneNumber: '09123456789', otp: '123456' }),
    );
    assert.equal(calls[1]?.url, 'http://localhost:4000/api/v1/enrollments/occupations');
    assert.equal(calls[1]?.init.method, 'GET');
    assert.equal(new Headers(calls[1]?.init.headers).get('Content-Type'), null);
  });

  it('throws ApiError with code, status, requestId, details, and message in cause for error envelopes', async () => {
    // Arrange
    const client = createApiClient({
      baseUrl: 'http://localhost:4000',
      fetchFn: async () =>
        new Response(
          makeEnvelope({
            success: false,
            statusCode: 400,
            message: 'raw server text',
            data: null,
            error: {
              code: 'VALIDATION_FAILED',
              details: [{ path: 'nationalCode', message: 'invalid' }],
            },
          }),
          {
            status: 400,
            headers: { 'x-request-id': 'req-400' },
          },
        ),
    });

    // Act
    let caught: unknown;
    try {
      await client.request('/api/v1/enrollments/x');
    } catch (error) {
      caught = error;
    }

    // Assert
    assert.ok(caught instanceof ApiError);
    assert.equal(caught.code, 'VALIDATION_FAILED');
    assert.equal(caught.status, 400);
    assert.equal(caught.requestId, 'req-400');
    assert.deepEqual(caught.details, [{ path: 'nationalCode', message: 'invalid' }]);
    assert.equal(caught.cause, 'raw server text');
  });

  it('maps non-envelope JSON, invalid JSON, and malformed error envelopes to UNKNOWN', async () => {
    // Arrange
    const responses = [
      new Response(JSON.stringify({ hello: 'world' }), {
        status: 502,
        headers: { 'x-request-id': 'req-bad-shape' },
      }),
      new Response('<html>oops</html>', { status: 500 }),
      new Response(makeEnvelope({ success: false, statusCode: 500, data: null, error: null }), {
        status: 500,
      }),
    ];
    let index = 0;
    const client = createApiClient({
      baseUrl: 'http://localhost:4000',
      fetchFn: async () => {
        const next = responses[index];
        index += 1;
        return next;
      },
    });

    // Act
    const errors: unknown[] = [];
    for (let i = 0; i < responses.length; i += 1) {
      try {
        await client.request('/test');
      } catch (error) {
        errors.push(error);
      }
    }

    // Assert
    assert.equal(errors.length, 3);
    for (const error of errors) {
      assert.ok(error instanceof ApiError);
      assert.equal(error.code, 'UNKNOWN');
    }
    assert.equal((errors[0] as ApiError).requestId, 'req-bad-shape');
    assert.equal((errors[0] as ApiError).status, 502);
    assert.equal((errors[1] as ApiError).status, 500);
  });

  it('maps network errors to NETWORK', async () => {
    // Arrange
    const client = createApiClient({
      baseUrl: 'http://localhost:4000',
      fetchFn: async () => {
        throw new TypeError('Failed to fetch');
      },
    });

    // Act
    let caught: unknown;
    try {
      await client.request('/test');
    } catch (error) {
      caught = error;
    }

    // Assert
    assert.ok(caught instanceof ApiError);
    assert.equal(caught.code, 'NETWORK');
  });

  it('maps timeout expiry to TIMEOUT', async () => {
    // Arrange
    const client = createApiClient({
      baseUrl: 'http://localhost:4000',
      defaultTimeoutMs: 15,
      fetchFn: async (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const abortError = new Error('aborted');
            abortError.name = 'AbortError';
            reject(abortError);
          });
        }),
    });

    // Act
    let caught: unknown;
    try {
      await client.request('/slow');
    } catch (error) {
      caught = error;
    }

    // Assert
    assert.ok(caught instanceof ApiError);
    assert.equal(caught.code, 'TIMEOUT');
  });

  it('maps pre-aborted external AbortSignal to TIMEOUT without calling fetch', async () => {
    // Arrange
    let called = false;
    const controller = new AbortController();
    controller.abort(new Error('cancelled'));
    const client = createApiClient({
      baseUrl: 'http://localhost:4000',
      fetchFn: async () => {
        called = true;
        return new Response(makeEnvelope());
      },
    });

    // Act
    let caught: unknown;
    try {
      await client.request('/cancel', { signal: controller.signal });
    } catch (error) {
      caught = error;
    }

    // Assert
    assert.equal(called, false);
    assert.ok(caught instanceof ApiError);
    assert.equal(caught.code, 'TIMEOUT');
  });

  it('throws eagerly when baseUrl is empty', () => {
    // Arrange
    const emptyBaseUrl = '   ';

    // Act / Assert
    assert.throws(() => createApiClient({ baseUrl: emptyBaseUrl }), /non-empty URL/);
  });
});

describe('API messages and central error handler registry', () => {
  it('resolves feature copy first, then shared copy, and never leaks raw server message', () => {
    // Arrange
    const takenError = new ApiError('USERNAME_TAKEN', { cause: 'server english text' });
    const networkError = new ApiError('NETWORK');
    const unmappedError = new ApiError('ENROLLMENT_CHANGED', { cause: 'secret' });

    // Act
    const takenMessage = getApiErrorMessage(takenError, { USERNAME_TAKEN: 'نام کاربری تکراری' });
    const networkMessage = getApiErrorMessage(networkError);
    const unmappedMessage = getApiErrorMessage(unmappedError);
    const nonApiMessage = getApiErrorMessage(new Error('boom'));

    // Assert
    assert.equal(takenMessage, 'نام کاربری تکراری');
    assert.equal(networkMessage, SHARED_API_ERROR_MESSAGES.NETWORK);
    assert.equal(unmappedMessage, SHARED_API_ERROR_MESSAGES.UNKNOWN);
    assert.equal(nonApiMessage, SHARED_API_ERROR_MESSAGES.UNKNOWN);
  });

  it('dispatches ApiError to registered handlers, stops on true, and supports unsubscribe', () => {
    // Arrange
    const seen: string[] = [];
    const unsubscribeFirst = registerApiErrorHandler((error) => {
      seen.push(`first:${error.code}`);
      return error.code === 'ENROLLMENT_EXPIRED';
    });
    const unsubscribeSecond = registerApiErrorHandler((error) => {
      seen.push(`second:${error.code}`);
    });

    // Act
    dispatchApiError(new Error('ignored'));
    dispatchApiError(new ApiError('ENROLLMENT_EXPIRED'));
    dispatchApiError(new ApiError('RATE_LIMITED'));
    unsubscribeFirst();
    unsubscribeSecond();
    dispatchApiError(new ApiError('NETWORK'));

    // Assert
    assert.deepEqual(seen, [
      'first:ENROLLMENT_EXPIRED',
      'first:RATE_LIMITED',
      'second:RATE_LIMITED',
    ]);
  });
});
