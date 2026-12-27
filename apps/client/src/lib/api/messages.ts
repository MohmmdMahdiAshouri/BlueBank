import { isApiError, type SharedApiErrorCode } from './api-error.ts';

export const SHARED_API_ERROR_MESSAGES: Partial<Record<SharedApiErrorCode, string>> & {
  NETWORK: string;
  TIMEOUT: string;
  UNKNOWN: string;
} = {
  NETWORK: 'ارتباط با سرور برقرار نشد. اتصال اینترنت خود را بررسی کنید.',
  TIMEOUT: 'زمان پاسخ‌گویی سرور به پایان رسید. دوباره تلاش کنید.',
  UNKNOWN: 'خطایی رخ داد. لطفاً دوباره تلاش کنید.',
  VALIDATION_FAILED: 'اطلاعات وارد‌شده معتبر نیست. لطفاً دوباره بررسی کنید.',
  BAD_REQUEST: 'درخواست ارسالی نامعتبر است.',
  PAYLOAD_TOO_LARGE: 'حجم فایل یا اطلاعات ارسالی بیش از حد مجاز است.',
  UNSUPPORTED_MEDIA_TYPE: 'فرمت فایل یا اطلاعات ارسالی پشتیبانی نمی‌شود.',
  RATE_LIMITED: 'تعداد درخواست‌ها زیاد بود. کمی بعد دوباره امتحان کنید.',
  INTERNAL_ERROR: 'خطای داخلی سرور رخ داد. لطفاً کمی بعد دوباره تلاش کنید.',
  DATABASE_UNAVAILABLE: 'سرویس موقتاً در دسترس نیست. لطفاً کمی بعد دوباره تلاش کنید.',
};

export function getApiErrorMessage(
  error: unknown,
  featureMessages?: Partial<Record<SharedApiErrorCode, string>>,
): string {
  if (!isApiError(error)) {
    return SHARED_API_ERROR_MESSAGES.UNKNOWN;
  }

  return (
    featureMessages?.[error.code] ??
    SHARED_API_ERROR_MESSAGES[error.code] ??
    SHARED_API_ERROR_MESSAGES.UNKNOWN
  );
}
