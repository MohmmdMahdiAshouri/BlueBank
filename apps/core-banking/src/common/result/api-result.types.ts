export interface ValidationErrorDetail {
  path: string;
  message: string;
}

export interface ApiErrorPayload {
  code: string;
  details?: unknown;
}

export interface ApiSuccessResponse<T = unknown> {
  success: true;
  statusCode: number;
  message: string;
  data: T;
  error: null;
  path: string;
  timestamp: string;
}

export interface ApiErrorResponse {
  success: false;
  statusCode: number;
  message: string;
  data: null;
  error: ApiErrorPayload;
  path: string;
  timestamp: string;
}

export type ApiResult<T = unknown> = ApiSuccessResponse<T> | ApiErrorResponse;

export function createSuccessEnvelope<T>(params: {
  statusCode: number;
  message: string;
  data: T;
  path: string;
  timestamp?: string;
}): ApiSuccessResponse<T> {
  return {
    success: true,
    statusCode: params.statusCode,
    message: params.message,
    data: params.data,
    error: null,
    path: params.path,
    timestamp: params.timestamp ?? new Date().toISOString(),
  };
}

export function createErrorEnvelope(params: {
  statusCode: number;
  code: string;
  message: string;
  details?: unknown;
  path: string;
  timestamp?: string;
}): ApiErrorResponse {
  return {
    success: false,
    statusCode: params.statusCode,
    message: params.message,
    data: null,
    error: {
      code: params.code,
      ...(params.details !== undefined ? { details: params.details } : {}),
    },
    path: params.path,
    timestamp: params.timestamp ?? new Date().toISOString(),
  };
}

export function isApiResultEnvelope(value: unknown): value is ApiResult<unknown> {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.success === 'boolean' &&
    typeof candidate.statusCode === 'number' &&
    typeof candidate.message === 'string' &&
    'data' in candidate &&
    'error' in candidate &&
    typeof candidate.path === 'string' &&
    typeof candidate.timestamp === 'string'
  );
}
