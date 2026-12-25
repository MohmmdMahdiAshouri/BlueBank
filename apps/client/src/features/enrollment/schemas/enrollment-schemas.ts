import { isPhoneNumberValid, verifyIranianNationalId } from '@persian-tools/persian-tools';
import { z } from 'zod';
import { extractDigits } from '../../../lib/digits.ts';
import { isAtLeastAge, MIN_ENROLLMENT_AGE, parseJalaliDate } from '../../../lib/jalali.ts';

const PERSIAN_FULL_NAME_REGEX = /^[\u0600-\u06FF\u200C\s]+$/;
const USERNAME_REGEX = /^[a-zA-Z][a-zA-Z0-9_.]{4,29}$/;
const REFERRAL_REGEX = /^[A-Z0-9-]{4,20}$/;

export const phoneSchema = z.object({
  phone: z
    .string()
    .transform((value) => extractDigits(value, 11))
    .refine((value) => value.length === 11 && isPhoneNumberValid(value), {
      message: 'شماره تلفن همراه معتبر نیست.',
    }),
});

export const otpSchema = z.object({
  code: z
    .string()
    .transform((value) => extractDigits(value, 6))
    .refine((value) => value.length === 6, {
      message: 'کد تایید باید ۶ رقم باشد.',
    }),
});

export const nationalIdSchema = z.object({
  nationalId: z
    .string()
    .transform((value) => extractDigits(value, 10))
    .refine((value) => value.length === 10 && verifyIranianNationalId(value), {
      message: 'کد ملی معتبر نیست.',
    }),
});

export const fullNameSchema = z.object({
  fullName: z
    .string()
    .trim()
    .refine(
      (value) => {
        if (value.length < 3 || !PERSIAN_FULL_NAME_REGEX.test(value)) {
          return false;
        }

        const words = value.split(/\s+/).filter(Boolean);
        return words.length >= 2;
      },
      {
        message: 'نام و نام خانوادگی خود را به‌صورت فارسی و کامل وارد کنید.',
      },
    ),
});

export function createBirthDateSchema(referenceDate?: Date) {
  return z.object({
    birthDate: z
      .string()
      .trim()
      .superRefine((value, ctx) => {
        const parsed = parseJalaliDate(value);
        if (!parsed) {
          ctx.addIssue({
            code: 'custom',
            message: 'تاریخ تولد معتبر نیست.',
          });
          return;
        }

        if (!isAtLeastAge(parsed, MIN_ENROLLMENT_AGE, referenceDate)) {
          ctx.addIssue({
            code: 'custom',
            message: 'باید حداقل ۱۸ سال داشته باشید.',
          });
        }
      }),
  });
}

export const birthDateSchema = createBirthDateSchema();

export const referralSchema = z.object({
  referralCode: z
    .string()
    .trim()
    .transform((value) => value.toUpperCase())
    .refine((value) => value === '' || REFERRAL_REGEX.test(value), {
      message: 'کد معرف وارد‌شده معتبر نیست.',
    }),
});

export const usernameSchema = z.object({
  username: z
    .string()
    .trim()
    .refine((value) => USERNAME_REGEX.test(value), {
      message: 'با حرف انگلیسی شروع شود و حداقل ۵ کاراکتر باشد.',
    }),
});

export const passwordSchema = z.object({
  password: z
    .string()
    .refine(
      (value) =>
        value.length >= 8 && /[a-z]/.test(value) && /[A-Z]/.test(value) && /\d/.test(value),
      {
        message: 'رمز عبور باید تمام قوانین بالا را داشته باشد.',
      },
    ),
});

export const jobSchema = z.object({
  jobId: z.string().trim().min(1, { message: 'لطفاً شغل خود را انتخاب کنید.' }),
});

export type PhoneFormValues = z.input<typeof phoneSchema>;
export type OtpFormValues = z.input<typeof otpSchema>;
export type NationalIdFormValues = z.input<typeof nationalIdSchema>;
export type FullNameFormValues = z.input<typeof fullNameSchema>;
export type BirthDateFormValues = z.input<typeof birthDateSchema>;
export type ReferralFormValues = z.input<typeof referralSchema>;
export type UsernameFormValues = z.input<typeof usernameSchema>;
export type PasswordFormValues = z.input<typeof passwordSchema>;
export type JobFormValues = z.input<typeof jobSchema>;
