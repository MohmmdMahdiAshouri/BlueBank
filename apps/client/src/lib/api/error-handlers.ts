import { isApiError, type ApiError } from './api-error.ts';

export type ApiErrorHandler = (error: ApiError) => boolean | void;

const registeredHandlers = new Set<ApiErrorHandler>();

export function registerApiErrorHandler(handler: ApiErrorHandler): () => void {
  registeredHandlers.add(handler);
  return () => {
    registeredHandlers.delete(handler);
  };
}

export function dispatchApiError(error: unknown): void {
  if (!isApiError(error)) {
    return;
  }

  for (const handler of registeredHandlers) {
    if (handler(error) === true) {
      return;
    }
  }
}
