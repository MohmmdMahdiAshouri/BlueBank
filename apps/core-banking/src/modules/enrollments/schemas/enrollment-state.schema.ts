import { z } from 'zod';
import type { Enrollment } from '../entities/enrollment.entity';
import { EnrollmentStatus, EnrollmentStep } from '../entities/enrollment.enums';

export const enrollmentStateResponseSchema = z
  .object({
    publicId: z.uuid(),
    status: z.enum(EnrollmentStatus),
    currentStep: z.enum(EnrollmentStep),
    expiresAt: z.iso.datetime(),
  })
  .meta({ id: 'EnrollmentState' });

export type EnrollmentStateResponseDto = z.infer<typeof enrollmentStateResponseSchema>;

export function toEnrollmentState(enrollment: Enrollment): EnrollmentStateResponseDto {
  return {
    publicId: enrollment.publicId,
    status: enrollment.status,
    currentStep: enrollment.currentStep,
    expiresAt: enrollment.expiresAt.toISOString(),
  };
}
