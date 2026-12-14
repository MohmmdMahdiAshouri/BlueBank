import { z } from 'zod';

export const enrollmentOccupationSchema = z.object({
  occupation: z
    .string({
      error: 'شغل الزامی است و باید به صورت رشته ارسال شود',
    })
    .trim()
    .min(2, { message: 'عنوان شغل باید حداقل ۲ کاراکتر باشد' })
    .max(100, { message: 'عنوان شغل نمی‌تواند بیشتر از ۱۰۰ کاراکتر باشد' })
    .meta({
      description: 'Applicant occupation (2-100 characters, trimmed)',
      example: 'مهندس نرم‌افزار',
    }),
});

export type EnrollmentOccupationDto = z.infer<typeof enrollmentOccupationSchema>;
