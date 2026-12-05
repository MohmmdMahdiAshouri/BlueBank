import { z } from 'zod';
import { iranianMobileSchema, toAsciiDigits } from './enrollments.schema';

const ENROLLMENT_OTP_REGEX = /^\d{6}$/;

export const enrollmentOtpSchema = z
  .string({
    error: 'کد تایید الزامی است و باید به صورت رشته ارسال شود',
  })
  .trim()
  .transform((value, ctx) => {
    const normalized = toAsciiDigits(value);

    if (!ENROLLMENT_OTP_REGEX.test(normalized)) {
      ctx.addIssue({
        code: 'custom',
        message: 'کد تایید باید یک کد عددی ۶ رقمی باشد',
      });
      return z.NEVER;
    }

    return normalized;
  })
  .meta({
    description: '6-digit numeric OTP verification code',
    example: '482910',
  });

export const enrollmentVerifySchema = z.object({
  phoneNumber: iranianMobileSchema,
  otp: enrollmentOtpSchema,
});

export type EnrollmentVerifyDto = z.infer<typeof enrollmentVerifySchema>;
