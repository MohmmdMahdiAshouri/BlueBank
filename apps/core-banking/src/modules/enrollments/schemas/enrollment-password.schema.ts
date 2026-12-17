import { z } from 'zod';

export const enrollmentPasswordSchema = z.object({
  password: z
    .string({
      error: 'رمز عبور الزامی است و باید به صورت رشته ارسال شود',
    })
    .min(8, { message: 'رمز عبور باید حداقل ۸ کاراکتر باشد' })
    .max(64, { message: 'رمز عبور نمی‌تواند بیشتر از ۶۴ کاراکتر باشد' })
    .refine((value) => /[A-Za-z]/.test(value), {
      message: 'رمز عبور باید شامل حداقل یک حرف انگلیسی باشد',
    })
    .refine((value) => /\d/.test(value), {
      message: 'رمز عبور باید شامل حداقل یک رقم باشد',
    })
    .meta({
      description: 'Customer account password (8-64 characters, at least one letter and one digit)',
      example: 'BlueBank2026',
    }),
});

export type EnrollmentPasswordDto = z.infer<typeof enrollmentPasswordSchema>;
