import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ApiError } from './api-error.ts';
import { createApiUploader, type XhrLike } from './upload.ts';

class FakeXhr implements XhrLike {
  status = 0;
  responseText = '';
  timeout = 0;
  method = '';
  url = '';
  headers: Record<string, string> = {};
  responseHeaders: Record<string, string> = {};
  aborted = false;
  upload: XhrLike['upload'] = { onprogress: null };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  ontimeout: (() => void) | null = null;
  onabort: (() => void) | null = null;
  onSend: ((formData: FormData) => void) | null = null;

  open(method: string, url: string): void {
    this.method = method;
    this.url = url;
  }

  setRequestHeader(name: string, value: string): void {
    this.headers[name] = value;
  }

  getResponseHeader(name: string): string | null {
    return this.responseHeaders[name] ?? null;
  }

  send(body: FormData): void {
    this.onSend?.(body);
  }

  abort(): void {
    this.aborted = true;
    this.onabort?.();
  }
}

function envelope(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    success: true,
    statusCode: 200,
    message: 'Uploaded',
    data: { publicId: 'id-1', status: 'PENDING_REVIEW' },
    error: null,
    path: '/api/v1/enrollments/id-1/video',
    timestamp: '2026-12-26T12:00:00.000Z',
    ...overrides,
  });
}

describe('createApiUploader', () => {
  it('uploads FormData, reports clamped progress, and unwraps the success envelope', async () => {
    // Arrange
    const progressValues: number[] = [];
    const xhr = new FakeXhr();
    xhr.onSend = () => {
      xhr.upload.onprogress?.({ lengthComputable: true, loaded: 50, total: 100 });
      xhr.upload.onprogress?.({ lengthComputable: true, loaded: 150, total: 100 });
      xhr.upload.onprogress?.({ lengthComputable: false, loaded: 10, total: 0 });
      xhr.status = 200;
      xhr.responseText = envelope();
      xhr.onload?.();
    };
    const uploader = createApiUploader({
      baseUrl: 'http://localhost:4000/',
      xhrFactory: () => xhr,
    });
    const formData = new FormData();
    formData.append('video', new Blob(['data'], { type: 'video/mp4' }), 'selfie.mp4');

    // Act
    const result = await uploader.upload<{ publicId: string; status: string }>(
      '/api/v1/enrollments/id-1/video',
      {
        method: 'PUT',
        formData,
        onProgress: (percent) => progressValues.push(percent),
      },
    );

    // Assert
    assert.deepEqual(result, { publicId: 'id-1', status: 'PENDING_REVIEW' });
    assert.equal(xhr.method, 'PUT');
    assert.equal(xhr.url, 'http://localhost:4000/api/v1/enrollments/id-1/video');
    assert.deepEqual(progressValues, [50, 100]);
  });

  it('maps error envelope, non-envelope response, network error, and timeout to ApiError', async () => {
    // Arrange
    const cases: Array<{
      setup: (xhr: FakeXhr) => void;
      expectedCode: ApiError['code'];
      expectedStatus?: number;
      expectedRequestId?: string;
    }> = [
      {
        setup: (xhr) => {
          xhr.status = 413;
          xhr.responseHeaders['x-request-id'] = 'req-vid';
          xhr.responseText = envelope({
            success: false,
            statusCode: 413,
            data: null,
            error: { code: 'VIDEO_TOO_LARGE' },
          });
          xhr.onload?.();
        },
        expectedCode: 'VIDEO_TOO_LARGE',
        expectedStatus: 413,
        expectedRequestId: 'req-vid',
      },
      {
        setup: (xhr) => {
          xhr.status = 502;
          xhr.responseText = 'not-json';
          xhr.onload?.();
        },
        expectedCode: 'UNKNOWN',
        expectedStatus: 502,
      },
      {
        setup: (xhr) => {
          xhr.onerror?.();
        },
        expectedCode: 'NETWORK',
      },
      {
        setup: (xhr) => {
          xhr.ontimeout?.();
        },
        expectedCode: 'TIMEOUT',
      },
    ];

    // Act
    const results: ApiError[] = [];
    for (const testCase of cases) {
      const xhr = new FakeXhr();
      xhr.onSend = () => testCase.setup(xhr);
      const uploader = createApiUploader({
        baseUrl: 'http://localhost:4000',
        xhrFactory: () => xhr,
      });

      try {
        await uploader.upload('/video', { formData: new FormData() });
      } catch (error) {
        assert.ok(error instanceof ApiError);
        results.push(error);
      }
    }

    // Assert
    assert.equal(results.length, cases.length);
    for (let i = 0; i < cases.length; i += 1) {
      assert.equal(results[i]?.code, cases[i]?.expectedCode);
      assert.equal(results[i]?.status, cases[i]?.expectedStatus);
      assert.equal(results[i]?.requestId, cases[i]?.expectedRequestId);
    }
  });

  it('aborts in-flight XHR when external AbortSignal fires and rejects with TIMEOUT', async () => {
    // Arrange
    const xhr = new FakeXhr();
    const controller = new AbortController();
    const uploader = createApiUploader({
      baseUrl: 'http://localhost:4000',
      xhrFactory: () => xhr,
    });

    // Act
    const promise = uploader.upload('/video', {
      formData: new FormData(),
      signal: controller.signal,
    });
    controller.abort(new Error('user canceled'));
    let caught: unknown;
    try {
      await promise;
    } catch (error) {
      caught = error;
    }

    // Assert
    assert.equal(xhr.aborted, true);
    assert.ok(caught instanceof ApiError);
    assert.equal(caught.code, 'TIMEOUT');
  });

  it('rejects immediately with TIMEOUT when AbortSignal is already aborted', async () => {
    // Arrange
    let created = false;
    const controller = new AbortController();
    controller.abort();
    const uploader = createApiUploader({
      baseUrl: 'http://localhost:4000',
      xhrFactory: () => {
        created = true;
        return new FakeXhr();
      },
    });

    // Act
    let caught: unknown;
    try {
      await uploader.upload('/video', { formData: new FormData(), signal: controller.signal });
    } catch (error) {
      caught = error;
    }

    // Assert
    assert.equal(created, false);
    assert.ok(caught instanceof ApiError);
    assert.equal(caught.code, 'TIMEOUT');
  });
});
