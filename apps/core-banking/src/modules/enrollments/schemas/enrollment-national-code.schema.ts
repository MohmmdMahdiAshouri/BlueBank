import { z } from 'zod';
import { toAsciiDigits } from '../../../common/schemas/iranian-mobile.schema';

const TEN_DIGITS_REGEX = /^\d{10}$/;
const REPEATED_DIGITS_REGEX = /^(\d)\1{9}$/;

export function isValidIranianNationalCode(code: string): boolean {
  if (!TEN_DIGITS_REGEX.test(code) || REPEATED_DIGITS_REGEX.test(code)) {
    return false;
  }

  let weightedSum = 0;
  for (let index = 0; index < 9; index += 1) {
    weightedSum += Number(code[index]) * (10 - index);
  }

  const remainder = weightedSum % 11;
  const expectedControlDigit = remainder < 2 ? remainder : 11 - remainder;

  return Number(code[9]) === expectedControlDigit;
}

export const enrollmentNationalCodeSchema = z.object({
  nationalCode: z
    .string({
      error: 'کد ملی الزامی است و باید به صورت رشته ارسال شود',
    })
    .trim()
    .transform((value, ctx) => {
      const normalized = toAsciiDigits(value);

      if (!isValidIranianNationalCode(normalized)) {
        ctx.addIssue({
          code: 'custom',
          message: 'کد ملی وارد شده معتبر نیست',
        });
        return z.NEVER;
      }

      return normalized;
    })
    .meta({
      description:
        '10-digit Iranian national code with valid checksum (Persian/Arabic digits supported)',
      example: '0013520849',
    }),
});

export type EnrollmentNationalCodeDto = z.infer<typeof enrollmentNationalCodeSchema>;
