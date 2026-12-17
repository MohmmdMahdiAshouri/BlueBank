import { z } from 'zod';
import { iranianMobileSchema, otpCodeSchema } from '../../../common/schemas/iranian-mobile.schema';
import { strongPasswordSchema } from './login.schema';

export const forgotUsernameSchema = z.object({
  phoneNumber: iranianMobileSchema,
});

export const forgotUsernameVerifySchema = z.object({
  phoneNumber: iranianMobileSchema,
  otp: otpCodeSchema,
});

export const forgotPasswordSchema = z.object({
  phoneNumber: iranianMobileSchema,
});

export const forgotPasswordVerifySchema = z.object({
  phoneNumber: iranianMobileSchema,
  otp: otpCodeSchema,
});

export const forgotPasswordConfirmSchema = z.object({
  resetToken: z
    .string({ error: 'توکن بازنشانی رمز عبور الزامی است' })
    .trim()
    .min(20, { message: 'توکن بازنشانی رمز عبور معتبر نیست' })
    .max(256, { message: 'توکن بازنشانی رمز عبور معتبر نیست' }),
  newPassword: strongPasswordSchema,
});

export type ForgotUsernameDto = z.infer<typeof forgotUsernameSchema>;
export type ForgotUsernameVerifyDto = z.infer<typeof forgotUsernameVerifySchema>;
export type ForgotPasswordDto = z.infer<typeof forgotPasswordSchema>;
export type ForgotPasswordVerifyDto = z.infer<typeof forgotPasswordVerifySchema>;
export type ForgotPasswordConfirmDto = z.infer<typeof forgotPasswordConfirmSchema>;
