import { z } from 'zod';

const ENROLLMENT_USERNAME_REGEX = /^[a-z][a-z0-9_]{3,29}$/;

export const enrollmentUsernameSchema = z.object({
  username: z
    .string({
      error: 'نام کاربری الزامی است و باید به صورت رشته ارسال شود',
    })
    .trim()
    .toLowerCase()
    .regex(ENROLLMENT_USERNAME_REGEX, {
      message:
        'نام کاربری باید بین ۴ تا ۳۰ کاراکتر بوده، با حرف کوچک انگلیسی شروع شود و فقط شامل حروف انگلیسی، اعداد و زیرخط باشد',
    })
    .meta({
      description:
        'Customer username (4-30 characters, starts with lowercase letter, lowercase alphanumeric and underscore)',
      example: 'ali_rezaei99',
    }),
});

export type EnrollmentUsernameDto = z.infer<typeof enrollmentUsernameSchema>;
