import { getApiErrorMessage, type SharedApiErrorCode } from '@/lib/api';
import { EnrollmentError, type EnrollmentErrorCode } from './api/types';

export const ENROLLMENT_API_ERROR_MESSAGES: Partial<Record<SharedApiErrorCode, string>> = {
  CHALLENGE_COOLDOWN_ACTIVE:
    'کد تایید اخیراً برای این شماره ارسال شده است. لطفاً کمی بعد دوباره تلاش کنید.',
  CHALLENGE_HOURLY_LIMIT_EXCEEDED:
    'تعداد درخواست‌های کد تایید به سقف ساعتی رسیده است. لطفاً یک ساعت دیگر تلاش کنید.',
  OTP_VERIFY_ATTEMPTS_EXCEEDED:
    'تعداد تلاش‌های ناموفق تایید کد بیش از حد مجاز بوده است. لطفاً کمی بعد دوباره تلاش کنید.',
  INVALID_OR_EXPIRED_OTP: 'کد وارد‌شده صحیح نیست یا منقضی شده است.',
  ENROLLMENT_ALREADY_ACTIVE: 'یک پرونده ثبت‌نام فعال برای این شماره وجود دارد. دوباره تلاش کنید.',
  ENROLLMENT_NOT_FOUND: 'پرونده ثبت‌نام پیدا نشد. لطفاً دوباره شماره همراه خود را وارد کنید.',
  ENROLLMENT_EXPIRED: 'مهلت تکمیل پرونده ثبت‌نام به پایان رسیده است. لطفاً دوباره شروع کنید.',
  NATIONAL_CODE_TAKEN: 'این کد ملی قبلاً در پرونده ثبت‌نام دیگری ثبت شده است.',
  USERNAME_TAKEN: 'این نام کاربری قبلاً انتخاب شده است. نام دیگری وارد کنید.',
  INVALID_OCCUPATION: 'شغل انتخاب‌شده در فهرست مشاغل مجاز وجود ندارد.',
  ENROLLMENT_STEP_NOT_ALLOWED: 'در حال انتقال به مرحله صحیح پرونده...',
  ENROLLMENT_CHANGED: 'وضعیت پرونده تغییر کرده است. در حال به‌روزرسانی...',
  ENROLLMENT_LOCKED: 'پرونده ثبت‌نام نهایی شده و قابل ویرایش نیست.',
  VIDEO_REQUIRED: 'ارسال فایل ویدیو الزامی است.',
  VIDEO_TOO_LARGE: 'حجم ویدیو نباید بیشتر از ۲۰ مگابایت باشد.',
  VIDEO_TYPE_NOT_ALLOWED: 'تنها ویدیوهای معتبر MP4 یا WebM پذیرفته می‌شوند.',
};

export function getEnrollmentApiErrorMessage(error: unknown): string {
  return getApiErrorMessage(error, ENROLLMENT_API_ERROR_MESSAGES);
}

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
  firstNameInvalid: 'نام باید ۲ تا ۵۰ کاراکتر و شامل حروف فارسی باشد.',
  lastNameInvalid: 'نام خانوادگی باید ۲ تا ۵۰ کاراکتر و شامل حروف فارسی باشد.',
  fullNameInvalid: 'نام و نام خانوادگی خود را به‌صورت فارسی و کامل وارد کنید.',
  birthDateInvalid: 'تاریخ تولد معتبر نیست.',
  birthDateTooYoung: 'باید حداقل ۱۸ سال داشته باشید.',
  birthDateTooOld: 'تاریخ تولد وارد شده معتبر نیست.',
  referralInvalid: 'کد معرف باید ۶ تا ۲۰ کاراکتر شامل حروف انگلیسی و اعداد باشد.',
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
