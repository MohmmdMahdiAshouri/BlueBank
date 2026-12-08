import { z } from 'zod';

const IRANIAN_MOBILE_REGEX = /^(?:0|(?:\+|00)?98)(9\d{9})$/;

export function toAsciiDigits(value: string): string {
  return value
    .replace(/[\u06F0-\u06F9]/g, (char) => String(char.charCodeAt(0) - 0x06f0))
    .replace(/[\u0660-\u0669]/g, (char) => String(char.charCodeAt(0) - 0x0660));
}

export const iranianMobileSchema = z
  .string({
    error: 'شماره موبایل الزامی است و باید به صورت رشته ارسال شود',
  })
  .trim()
  .transform((value, ctx) => {
    const normalized = toAsciiDigits(value).replace(/[\s-]+/g, '');
    const match = IRANIAN_MOBILE_REGEX.exec(normalized);

    if (!match) {
      ctx.addIssue({
        code: 'custom',
        message: 'شماره موبایل باید یک شماره همراه معتبر ایرانی باشد',
      });
      return z.NEVER;
    }

    return `0${match[1]}`;
  })
  .meta({
    description:
      'Valid Iranian mobile phone number (09XXXXXXXXX, +989XXXXXXXXX, 00989XXXXXXXXX, or 989XXXXXXXXX)',
    example: '09123456789',
  });

export const enrollmentChallengeSchema = z.object({
  phoneNumber: iranianMobileSchema,
});

export type EnrollmentChallengeDto = z.infer<typeof enrollmentChallengeSchema>;
