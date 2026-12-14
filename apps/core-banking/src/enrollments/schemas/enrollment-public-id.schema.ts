import { z } from 'zod';

export const enrollmentPublicIdSchema = z
  .uuid({
    error: 'شناسه پرونده ثبت‌نام باید یک UUID معتبر باشد',
  })
  .transform((value) => value.toLowerCase())
  .meta({
    description: 'Enrollment public UUID identifier',
    example: '0195a3d4-7c1b-7000-8000-000000000001',
  });

export const enrollmentPublicIdParamSchema = z.object({
  publicId: enrollmentPublicIdSchema,
});

export type EnrollmentPublicIdParamDto = z.infer<typeof enrollmentPublicIdParamSchema>;
