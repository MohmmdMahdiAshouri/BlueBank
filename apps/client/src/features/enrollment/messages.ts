import { EnrollmentError, type EnrollmentErrorCode } from './api/types';

export const ENROLLMENT_ERROR_MESSAGES: Record<EnrollmentErrorCode, string> = {
  InvalidCode: 'کد وارد‌شده درست نیست.',
  RateLimited: 'تعداد تلاش‌ها زیاد بود. کمی بعد دوباره امتحان کنید.',
  UsernameTaken: 'این نام کاربری قبلاً انتخاب شده است. نام دیگری وارد کنید.',
  ReferralUnknown: 'کد معرف پیدا نشد. آن را دوباره بررسی کنید یا از این مرحله بگذرید.',
  NationalIdTaken: 'این کد ملی قبلاً ثبت شده است.',
  VideoTooLarge: 'حجم ویدیو بیش از حد مجاز (۱۰ مگابایت) است. لطفاً ویدیوی کوتاه‌تری ضبط کنید.',
  Locked: 'درخواست شما موقتاً قفل شده است. چند دقیقه دیگر دوباره تلاش کنید.',
  Network: 'ارتباط با سرور برقرار نشد. اتصال خود را بررسی کنید.',
  Timeout: 'زمان پاسخ‌گویی سرور به پایان رسید. دوباره تلاش کنید.',
  Unknown: 'خطایی رخ داد. لطفاً دوباره تلاش کنید.',
};

export const CREDENTIALS_USERNAME_CONFLICT_MESSAGE =
  'این نام کاربری همین حالا توسط شخص دیگری انتخاب شد. نام دیگری وارد کنید.';

export const VALIDATION_MESSAGES = {
  phoneInvalid: 'شماره تلفن همراه معتبر نیست.',
  otpInvalid: 'کد تایید باید ۶ رقم باشد.',
  nationalIdInvalid: 'کد ملی معتبر نیست.',
  fullNameInvalid: 'نام و نام خانوادگی خود را به‌صورت فارسی و کامل وارد کنید.',
  birthDateInvalid: 'تاریخ تولد معتبر نیست.',
  birthDateTooYoung: 'باید حداقل ۱۸ سال داشته باشید.',
  referralInvalid: 'کد معرف وارد‌شده معتبر نیست.',
  usernameInvalid: 'با حرف انگلیسی شروع شود و حداقل ۵ کاراکتر باشد.',
  passwordInvalid: 'رمز عبور باید تمام قوانین بالا را داشته باشد.',
  jobRequired: 'لطفاً شغل خود را انتخاب کنید.',
} as const;

export function getEnrollmentErrorMessage(error: unknown): string {
  if (!(error instanceof EnrollmentError)) {
    return ENROLLMENT_ERROR_MESSAGES.Unknown;
  }

  if (error.code === 'RateLimited' && typeof error.retryAfterSeconds === 'number') {
    return `تعداد تلاش‌ها زیاد بود. لطفاً پس از ${error.retryAfterSeconds} ثانیه دوباره امتحان کنید.`;
  }

  return ENROLLMENT_ERROR_MESSAGES[error.code];
}
