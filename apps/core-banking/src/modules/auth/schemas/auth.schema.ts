import { z } from 'zod';

const USERNAME_REGEX = /^[a-z][a-z0-9_]{3,29}$/;

export const loginSchema = z.object({
  username: z
    .string({
      error: 'نام کاربری الزامی است و باید به صورت رشته ارسال شود',
    })
    .trim()
    .toLowerCase()
    .regex(USERNAME_REGEX, {
      message:
        'نام کاربری باید بین ۴ تا ۳۰ کاراکتر بوده، با حرف کوچک انگلیسی شروع شود و فقط شامل حروف انگلیسی، اعداد و زیرخط باشد',
    })
    .meta({
      description: 'Account username (stored in lowercase, 4-30 characters)',
      example: 'ali_rezaei99',
    }),
  password: z
    .string({
      error: 'رمز عبور الزامی است و باید به صورت رشته ارسال شود',
    })
    .min(1, { message: 'رمز عبور الزامی است' })
    .max(64, { message: 'رمز عبور نمی‌تواند بیشتر از ۶۴ کاراکتر باشد' })
    .meta({
      description: 'Account password',
      example: 'BlueBank2026',
    }),
});

export type LoginDto = z.infer<typeof loginSchema>;

export const loginResponseSchema = z
  .object({
    accessToken: z.string().meta({
      description: 'Signed HS256 JWT access token',
      example: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...',
    }),
    expiresIn: z.number().int().positive().meta({
      description: 'Access token lifetime in seconds (7 days)',
      example: 604800,
    }),
  })
  .meta({ id: 'LoginResponse' });

export type LoginResponseDto = z.infer<typeof loginResponseSchema>;

export const authMeResponseSchema = z
  .object({
    publicId: z.uuid().meta({
      description: 'Public UUIDv7 identifier of the user',
      example: '0195f1f2-1234-7abc-8def-1234567890ab',
    }),
    username: z.string().meta({
      description: 'Lowercase username',
      example: 'ali_rezaei99',
    }),
    firstName: z.string().nullable().meta({
      description: 'User first name (null if unset)',
      example: 'علی',
    }),
    lastName: z.string().nullable().meta({
      description: 'User last name (null if unset)',
      example: 'رضایی',
    }),
    roles: z.array(z.string()).meta({
      description: 'Assigned role codes',
      example: ['CUSTOMER'],
    }),
  })
  .meta({ id: 'AuthMeResponse' });

export type AuthMeResponseDto = z.infer<typeof authMeResponseSchema>;
