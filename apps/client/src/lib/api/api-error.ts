import type { ApiErrorCode } from '@repo/contracts';

export type ClientApiErrorCode = 'NETWORK' | 'TIMEOUT' | 'UNKNOWN';
export type SharedApiErrorCode = ApiErrorCode | ClientApiErrorCode;

export interface ApiErrorOptions {
  status?: number;
  requestId?: string;
  details?: unknown;
  cause?: unknown;
}

export class ApiError extends Error {
  readonly code: SharedApiErrorCode;
  readonly status?: number;
  readonly requestId?: string;
  readonly details?: unknown;

  constructor(code: SharedApiErrorCode, options: ApiErrorOptions = {}) {
    super(code, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'ApiError';
    this.code = code;
    this.status = options.status;
    this.requestId = options.requestId;
    this.details = options.details;
  }
}

export function isApiError(value: unknown): value is ApiError {
  return value instanceof ApiError;
}
