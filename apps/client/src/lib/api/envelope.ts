import type { ApiErrorCode } from '@repo/contracts';
import { ApiError } from './api-error.ts';

interface ApiEnvelopeCandidate {
  success: boolean;
  statusCode: number;
  message: string;
  data: unknown;
  error: unknown;
  path: string;
  timestamp: string;
}

function isApiEnvelope(value: unknown): value is ApiEnvelopeCandidate {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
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

export function normalizeRequestId(value: string | null | undefined): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function parseApiEnvelope<TResponse>(
  rawText: string,
  httpStatus: number,
  requestId?: string,
): TResponse {
  if (!rawText) {
    throw new ApiError('UNKNOWN', { status: httpStatus, requestId, cause: rawText });
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (error) {
    throw new ApiError('UNKNOWN', { status: httpStatus, requestId, cause: error });
  }

  if (!isApiEnvelope(parsed)) {
    throw new ApiError('UNKNOWN', { status: httpStatus, requestId, cause: parsed });
  }

  if (!parsed.success) {
    const errorPayload =
      parsed.error && typeof parsed.error === 'object' && !Array.isArray(parsed.error)
        ? (parsed.error as Record<string, unknown>)
        : undefined;
    const errorCode = errorPayload?.code;

    if (typeof errorCode !== 'string' || errorCode.length === 0) {
      throw new ApiError('UNKNOWN', {
        status: parsed.statusCode,
        requestId,
        cause: parsed,
      });
    }

    throw new ApiError(errorCode as ApiErrorCode, {
      status: parsed.statusCode,
      requestId,
      details: errorPayload?.details,
      cause: parsed.message,
    });
  }

  return parsed.data as TResponse;
}
