import { z } from 'zod';

const OCCUPATION_CODE_REGEX = /^[A-Z0-9_]{2,64}$/;

export const enrollmentOccupationSchema = z.object({
  occupationCode: z
    .string({
      error: 'کد شغل الزامی است و باید به صورت رشته ارسال شود',
    })
    .trim()
    .regex(OCCUPATION_CODE_REGEX, {
      message: 'کد شغل باید از میان گزینه‌های معتبر فهرست مشاغل انتخاب شود',
    })
    .meta({
      description: 'Selected occupation code from GET /api/v1/enrollments/occupations',
      example: 'SOFTWARE_IT_SPECIALIST',
    }),
});

export type EnrollmentOccupationDto = z.infer<typeof enrollmentOccupationSchema>;

export const enrollmentOccupationItemSchema = z.object({
  code: z.string().meta({ example: 'SOFTWARE_IT_SPECIALIST' }),
  title: z.string().meta({ example: 'برنامه‌نویس / متخصص فناوری اطلاعات (IT)' }),
  category: z.string().meta({ example: 'مشاغل آزاد، تخصصی و فنی' }),
});

export const enrollmentOccupationsListResponseSchema = z
  .array(enrollmentOccupationItemSchema)
  .meta({ id: 'EnrollmentOccupationList' });

export type EnrollmentOccupationItemDto = z.infer<typeof enrollmentOccupationItemSchema>;
