import { ApiError } from './api-error.ts';
import { normalizeRequestId, parseApiEnvelope } from './envelope.ts';

export const DEFAULT_REQUEST_TIMEOUT_MS = 15_000;

export interface ApiClientConfig {
  baseUrl: string;
  defaultTimeoutMs?: number;
  fetchFn?: typeof fetch;
}

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  headers?: HeadersInit;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface ApiClient {
  request<TResponse>(path: string, options?: ApiRequestOptions): Promise<TResponse>;
}

function normalizeBaseUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (!trimmed) {
    throw new Error('API baseUrl must be a non-empty URL');
  }

  return trimmed;
}

function buildRequestUrl(baseUrl: string, path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${baseUrl}${normalizedPath}`;
}

function isAbortLikeError(error: unknown): boolean {
  return error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError');
}

export function createApiClient(config: ApiClientConfig): ApiClient {
  const baseUrl = normalizeBaseUrl(config.baseUrl);
  const defaultTimeoutMs = config.defaultTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  const fetchFn = config.fetchFn ?? fetch;

  async function request<TResponse>(
    path: string,
    options: ApiRequestOptions = {},
  ): Promise<TResponse> {
    if (options.signal?.aborted) {
      throw new ApiError('TIMEOUT', { cause: options.signal.reason });
    }

    const timeoutMs = options.timeoutMs ?? defaultTimeoutMs;
    const controller = new AbortController();
    let timedOut = false;

    const onExternalAbort = () => {
      controller.abort(options.signal?.reason);
    };
    options.signal?.addEventListener('abort', onExternalAbort, { once: true });

    const timeoutId = setTimeout(() => {
      timedOut = true;
      controller.abort(new Error(`Request timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    try {
      const headers = new Headers(options.headers);
      if (!headers.has('Accept')) {
        headers.set('Accept', 'application/json');
      }

      let body: BodyInit | undefined;
      if (options.body !== undefined) {
        if (!headers.has('Content-Type')) {
          headers.set('Content-Type', 'application/json');
        }
        body = JSON.stringify(options.body);
      }

      let response: Response;
      try {
        response = await fetchFn(buildRequestUrl(baseUrl, path), {
          method: options.method ?? 'GET',
          headers,
          body,
          signal: controller.signal,
        });
      } catch (error) {
        if (error instanceof ApiError) {
          throw error;
        }

        if (timedOut || controller.signal.aborted || isAbortLikeError(error)) {
          throw new ApiError('TIMEOUT', { cause: error });
        }

        throw new ApiError('NETWORK', { cause: error });
      }

      const requestId = normalizeRequestId(response.headers.get('x-request-id'));

      let rawText: string;
      try {
        rawText = await response.text();
      } catch (error) {
        if (timedOut || controller.signal.aborted || isAbortLikeError(error)) {
          throw new ApiError('TIMEOUT', { status: response.status, requestId, cause: error });
        }

        throw new ApiError('NETWORK', { status: response.status, requestId, cause: error });
      }

      return parseApiEnvelope<TResponse>(rawText, response.status, requestId);
    } finally {
      clearTimeout(timeoutId);
      options.signal?.removeEventListener('abort', onExternalAbort);
    }
  }

  return { request };
}
