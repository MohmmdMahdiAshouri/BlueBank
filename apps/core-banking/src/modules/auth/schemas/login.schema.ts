import { z } from 'zod';

const USERNAME_REGEX = /^[a-z0-9._-]{3,30}$/;

export const usernameSchema = z
  .string({
    error: 'نام کاربری الزامی است و باید به صورت رشته ارسال شود',
  })
  .trim()
  .toLowerCase()
  .regex(USERNAME_REGEX, {
    message:
      'نام کاربری باید بین ۳ تا ۳۰ کاراکتر و فقط شامل حروف انگلیسی، اعداد، نقطه، خط تیره یا زیرخط باشد',
  })
  .meta({
    description: 'Normalized lowercase customer username (3-30 characters)',
    example: 'mohammad_bb',
  });

export const loginPasswordSchema = z
  .string({
    error: 'رمز عبور الزامی است و باید به صورت رشته ارسال شود',
  })
  .min(1, { message: 'رمز عبور نمی‌تواند خالی باشد' })
  .max(128, { message: 'طول رمز عبور بیش از حد مجاز است' })
  .meta({
    description: 'Customer password',
    example: 'StrongPass#2026',
  });

export const strongPasswordSchema = z
  .string({
    error: 'رمز عبور جدید الزامی است و باید به صورت رشته ارسال شود',
  })
  .min(12, { message: 'رمز عبور باید حداقل ۱۲ کاراکتر باشد' })
  .max(128, { message: 'رمز عبور نمی‌تواند بیشتر از ۱۲۸ کاراکتر باشد' })
  .refine((val) => /[a-z]/.test(val), {
    message: 'رمز عبور باید شامل حداقل یک حرف کوچک انگلیسی باشد',
  })
  .refine((val) => /[A-Z]/.test(val), {
    message: 'رمز عبور باید شامل حداقل یک حرف بزرگ انگلیسی باشد',
  })
  .refine((val) => /\d/.test(val), {
    message: 'رمز عبور باید شامل حداقل یک عدد باشد',
  })
  .refine((val) => /[^A-Za-z0-9]/.test(val), {
    message: 'رمز عبور باید شامل حداقل یک کاراکتر ویژه باشد',
  })
  .meta({
    description: 'New strong customer password (min 12 chars with upper, lower, digit, symbol)',
    example: 'NewStrongPass#2026',
  });

export const loginSchema = z.object({
  username: usernameSchema,
  password: loginPasswordSchema,
});

export type LoginDto = z.infer<typeof loginSchema>;
