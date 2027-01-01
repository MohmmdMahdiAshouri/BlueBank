import { verifyIranianNationalId } from '@persian-tools/persian-tools';
import { z } from 'zod';
import { extractDigits, toEnglishDigits } from '../../../lib/digits.ts';
import {
  isAtLeastAge,
  MAX_ENROLLMENT_AGE,
  MIN_ENROLLMENT_AGE,
  parseJalaliDate,
} from '../../../lib/jalali.ts';

const IRANIAN_MOBILE_REGEX = /^(?:0|(?:\+|00)?98)(9\d{9})$/;
const PERSIAN_NAME_REGEX =
  /^[\u0621-\u0628\u062A-\u063A\u0641-\u0642\u0644-\u0648\u067E\u0686\u0698\u06A9\u06AF\u06CC \u200C]+$/;
const INVALID_ZWNJ_SEQUENCE_REGEX = /^\u200C|\u200C$|\u200C{2,}| \u200C|\u200C /;
const USERNAME_REGEX = /^[a-z][a-z0-9_]{3,29}$/;
const REFERRAL_REGEX = /^[A-Z0-9]{6,20}$/;
const OCCUPATION_CODE_REGEX = /^[A-Z0-9_]{2,64}$/;

function normalizeArabicToPersianLetters(value: string): string {
  return value.replace(/\u064A/g, '\u06CC').replace(/\u0643/g, '\u06A9');
}

function createPersianNameSchema(fieldLabel: 'نام' | 'نام خانوادگی') {
  return z
    .string()
    .trim()
    .transform((value, ctx) => {
      const normalized = normalizeArabicToPersianLetters(value);

      if (normalized.length < 2 || normalized.length > 50) {
        ctx.addIssue({
          code: 'custom',
          message: `${fieldLabel} باید بین ۲ تا ۵۰ کاراکتر باشد.`,
        });
        return z.NEVER;
      }

      if (!PERSIAN_NAME_REGEX.test(normalized) || INVALID_ZWNJ_SEQUENCE_REGEX.test(normalized)) {
        ctx.addIssue({
          code: 'custom',
          message: `${fieldLabel} باید فقط شامل حروف فارسی، فاصله و نیم‌فاصله معتبر باشد.`,
        });
        return z.NEVER;
      }

      return normalized;
    });
}

export const phoneSchema = z.object({
  phone: z
    .string()
    .trim()
    .transform((value, ctx) => {
      const normalized = toEnglishDigits(value).replace(/[\s-]+/g, '');
      const match = IRANIAN_MOBILE_REGEX.exec(normalized);

      if (!match) {
        ctx.addIssue({
          code: 'custom',
          message: 'شماره تلفن همراه معتبر نیست.',
        });
        return z.NEVER;
      }

      return `0${match[1]}`;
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
  firstName: createPersianNameSchema('نام'),
  lastName: createPersianNameSchema('نام خانوادگی'),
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
          return;
        }

        if (isAtLeastAge(parsed, MAX_ENROLLMENT_AGE + 1, referenceDate)) {
          ctx.addIssue({
            code: 'custom',
            message: 'تاریخ تولد وارد شده معتبر نیست.',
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
      message: 'کد معرف باید ۶ تا ۲۰ کاراکتر شامل حروف انگلیسی و اعداد باشد.',
    }),
});

export const usernameSchema = z.object({
  username: z.string().trim().toLowerCase().regex(USERNAME_REGEX, {
    message:
      'نام کاربری باید ۴ تا ۳۰ کاراکتر بوده، با حرف انگلیسی شروع شود و فقط شامل حروف، اعداد و _ باشد.',
  }),
});

export const passwordSchema = z.object({
  password: z
    .string()
    .min(8, { message: 'رمز عبور باید حداقل ۸ کاراکتر باشد.' })
    .max(64, { message: 'رمز عبور نمی‌تواند بیشتر از ۶۴ کاراکتر باشد.' })
    .refine((value) => /[A-Za-z]/.test(value), {
      message: 'رمز عبور باید شامل حداقل یک حرف انگلیسی باشد.',
    })
    .refine((value) => /\d/.test(value), {
      message: 'رمز عبور باید شامل حداقل یک عدد باشد.',
    }),
});

export const jobSchema = z.object({
  occupationCode: z
    .string()
    .trim()
    .regex(OCCUPATION_CODE_REGEX, { message: 'لطفاً شغل خود را انتخاب کنید.' }),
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
