import { z } from 'zod';

const PERSIAN_NAME_REGEX =
  /^[\u0621-\u0628\u062A-\u063A\u0641-\u0642\u0644-\u0648\u067E\u0686\u0698\u06A9\u06AF\u06CC \u200C]+$/;
const INVALID_ZWNJ_SEQUENCE_REGEX = /^\u200C|\u200C$|\u200C{2,}| \u200C|\u200C /;

function normalizeArabicToPersianLetters(value: string): string {
  return value.replace(/\u064A/g, '\u06CC').replace(/\u0643/g, '\u06A9');
}

function createPersianNameSchema(fieldLabel: 'نام' | 'نام خانوادگی', example: string) {
  return z
    .string({
      error: `${fieldLabel} الزامی است و باید به صورت رشته ارسال شود`,
    })
    .trim()
    .transform((value, ctx) => {
      const normalized = normalizeArabicToPersianLetters(value);

      if (normalized.length < 2 || normalized.length > 50) {
        ctx.addIssue({
          code: 'custom',
          message: `${fieldLabel} باید بین ۲ تا ۵۰ کاراکتر باشد`,
        });
        return z.NEVER;
      }

      if (!PERSIAN_NAME_REGEX.test(normalized) || INVALID_ZWNJ_SEQUENCE_REGEX.test(normalized)) {
        ctx.addIssue({
          code: 'custom',
          message: `${fieldLabel} باید فقط شامل حروف فارسی، فاصله و نیم‌فاصله معتبر باشد`,
        });
        return z.NEVER;
      }

      return normalized;
    })
    .meta({
      description: `Persian ${fieldLabel === 'نام' ? 'first' : 'last'} name (2-50 characters, trimmed, Arabic ي/ك normalized, valid ZWNJ supported)`,
      example,
    });
}

export const enrollmentFullNameSchema = z.object({
  firstName: createPersianNameSchema('نام', 'علی'),
  lastName: createPersianNameSchema('نام خانوادگی', 'رضایی'),
});

export type EnrollmentFullNameDto = z.infer<typeof enrollmentFullNameSchema>;
