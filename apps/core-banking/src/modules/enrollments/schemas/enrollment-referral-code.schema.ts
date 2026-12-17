import { z } from 'zod';

const REFERRAL_CODE_REGEX = /^[A-Z0-9]{6,20}$/;

export const enrollmentReferralCodeSchema = z.object({
  referralCode: z
    .string({
      error: 'کد معرف باید به صورت رشته یا null ارسال شود',
    })
    .regex(REFERRAL_CODE_REGEX, {
      message: 'کد معرف باید بین ۶ تا ۲۰ کاراکتر شامل حروف بزرگ انگلیسی و اعداد باشد',
    })
    .nullable()
    .meta({
      description:
        'Optional referral code (6-20 uppercase alphanumeric characters) or null to skip',
      example: 'BLUE2026',
    }),
});

export type EnrollmentReferralCodeDto = z.infer<typeof enrollmentReferralCodeSchema>;
