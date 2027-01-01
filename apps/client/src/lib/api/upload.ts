import { ApiError } from './api-error.ts';
import { normalizeRequestId, parseApiEnvelope } from './envelope.ts';

export const DEFAULT_UPLOAD_TIMEOUT_MS = 120_000;

export interface UploadProgressEventLike {
  lengthComputable: boolean;
  loaded: number;
  total: number;
}

export interface XhrUploadLike {
  onprogress: ((event: UploadProgressEventLike) => void) | null;
}

export interface XhrLike {
  status: number;
  responseText: string;
  timeout: number;
  upload: XhrUploadLike;
  onload: (() => void) | null;
  onerror: (() => void) | null;
  ontimeout: (() => void) | null;
  onabort: (() => void) | null;
  open: (method: string, url: string, async?: boolean) => void;
  setRequestHeader: (name: string, value: string) => void;
  getResponseHeader: (name: string) => string | null;
  send: (body: FormData) => void;
  abort: () => void;
}

export interface ApiUploaderConfig {
  baseUrl: string;
  defaultTimeoutMs?: number;
  xhrFactory?: () => XhrLike;
}

export interface ApiUploadOptions {
  method?: 'POST' | 'PUT';
  formData: FormData;
  headers?: Record<string, string>;
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface ApiUploader {
  upload<TResponse>(path: string, options: ApiUploadOptions): Promise<TResponse>;
}

function normalizeBaseUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (!trimmed) {
    throw new Error('API baseUrl must be a non-empty URL');
  }

  return trimmed;
}

function buildUploadUrl(baseUrl: string, path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${baseUrl}${normalizedPath}`;
}

export function createApiUploader(config: ApiUploaderConfig): ApiUploader {
  const baseUrl = normalizeBaseUrl(config.baseUrl);
  const defaultTimeoutMs = config.defaultTimeoutMs ?? DEFAULT_UPLOAD_TIMEOUT_MS;
  const xhrFactory = config.xhrFactory ?? (() => new XMLHttpRequest());

  function upload<TResponse>(path: string, options: ApiUploadOptions): Promise<TResponse> {
    if (options.signal?.aborted) {
      return Promise.reject(new ApiError('TIMEOUT', { cause: options.signal.reason }));
    }

    return new Promise<TResponse>((resolve, reject) => {
      const xhr = xhrFactory();
      let settled = false;

      const cleanup = () => {
        options.signal?.removeEventListener('abort', onExternalAbort);
      };

      const settleReject = (error: ApiError) => {
        if (settled) {
          return;
        }
        settled = true;
        cleanup();
        reject(error);
      };

      const settleResolve = (data: TResponse) => {
        if (settled) {
          return;
        }
        settled = true;
        cleanup();
        resolve(data);
      };

      const onExternalAbort = () => {
        xhr.abort();
        settleReject(new ApiError('TIMEOUT', { cause: options.signal?.reason }));
      };

      xhr.open(options.method ?? 'PUT', buildUploadUrl(baseUrl, path), true);
      xhr.timeout = options.timeoutMs ?? defaultTimeoutMs;
      xhr.setRequestHeader('Accept', 'application/json');

      for (const [name, value] of Object.entries(options.headers ?? {})) {
        xhr.setRequestHeader(name, value);
      }

      if (options.onProgress) {
        xhr.upload.onprogress = (event: UploadProgressEventLike) => {
          if (!event.lengthComputable || event.total <= 0) {
            return;
          }

          const percent = Math.min(
            100,
            Math.max(0, Math.round((event.loaded / event.total) * 100)),
          );
          options.onProgress?.(percent);
        };
      }

      xhr.onload = () => {
        const requestId = normalizeRequestId(xhr.getResponseHeader('x-request-id'));
        try {
          const data = parseApiEnvelope<TResponse>(xhr.responseText, xhr.status, requestId);
          settleResolve(data);
        } catch (error) {
          if (error instanceof ApiError) {
            settleReject(error);
            return;
          }
          settleReject(new ApiError('UNKNOWN', { status: xhr.status, requestId, cause: error }));
        }
      };

      xhr.onerror = () => {
        settleReject(new ApiError('NETWORK'));
      };

      xhr.ontimeout = () => {
        settleReject(new ApiError('TIMEOUT'));
      };

      xhr.onabort = () => {
        settleReject(new ApiError('TIMEOUT', { cause: options.signal?.reason }));
      };

      options.signal?.addEventListener('abort', onExternalAbort, { once: true });
      xhr.send(options.formData);
    });
  }

  return { upload };
}
