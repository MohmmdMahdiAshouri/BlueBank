import { env } from '../../env.ts';
import { createApiClient } from './client.ts';
import { createApiUploader } from './upload.ts';

export { ApiError, isApiError } from './api-error.ts';
export type { ApiErrorOptions, ClientApiErrorCode, SharedApiErrorCode } from './api-error.ts';
export { createApiClient, DEFAULT_REQUEST_TIMEOUT_MS } from './client.ts';
export type { ApiClient, ApiClientConfig, ApiRequestOptions } from './client.ts';
export { dispatchApiError, registerApiErrorHandler } from './error-handlers.ts';
export type { ApiErrorHandler } from './error-handlers.ts';
export { getApiErrorMessage, SHARED_API_ERROR_MESSAGES } from './messages.ts';
export { createApiUploader, DEFAULT_UPLOAD_TIMEOUT_MS } from './upload.ts';
export type {
  ApiUploader,
  ApiUploaderConfig,
  ApiUploadOptions,
  UploadProgressEventLike,
  XhrLike,
  XhrUploadLike,
} from './upload.ts';

export const apiClient = createApiClient({ baseUrl: env.NEXT_PUBLIC_API_URL });
export const apiUploader = createApiUploader({ baseUrl: env.NEXT_PUBLIC_API_URL });
