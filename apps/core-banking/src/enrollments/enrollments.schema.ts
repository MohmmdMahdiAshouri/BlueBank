import { z } from 'zod';

const IRANIAN_MOBILE_REGEX = /^(?:0|(?:\+|00)?98)(9\d{9})$/;

function toAsciiDigits(value: string): string {
  return value
    .replace(/[\u06F0-\u06F9]/g, (char) => String(char.charCodeAt(0) - 0x06f0))
    .replace(/[\u0660-\u0669]/g, (char) => String(char.charCodeAt(0) - 0x0660));
}

export const iranianMobileSchema = z
  .string({
    error: 'Phone number is required and must be a string',
  })
  .trim()
  .transform((value, ctx) => {
    const normalized = toAsciiDigits(value).replace(/[\s-]+/g, '');
    const match = IRANIAN_MOBILE_REGEX.exec(normalized);

    if (!match) {
      ctx.addIssue({
        code: 'custom',
        message: 'Phone number must be a valid Iranian mobile number',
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

export const requestEnrollmentOtpSchema = z.object({
  phoneNumber: iranianMobileSchema,
});

export const enrollmentOtpResponseSchema = z.object({
  phoneNumber: z.string().meta({
    description: 'Normalized Iranian mobile phone number',
    example: '09123456789',
  }),
  otp: z
    .string()
    .regex(/^\d{6}$/)
    .meta({
      description: 'Generated 6-digit OTP code',
      example: '482910',
    }),
});

export type RequestEnrollmentOtpDto = z.infer<typeof requestEnrollmentOtpSchema>;
export type EnrollmentOtpResponse = z.infer<typeof enrollmentOtpResponseSchema>;
