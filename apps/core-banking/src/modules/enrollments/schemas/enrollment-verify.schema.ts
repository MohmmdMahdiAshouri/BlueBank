import { z } from 'zod';
import { iranianMobileSchema, otpCodeSchema } from '../../../common/schemas/iranian-mobile.schema';

export const enrollmentOtpSchema = otpCodeSchema;

export const enrollmentVerifySchema = z.object({
  phoneNumber: iranianMobileSchema,
  otp: enrollmentOtpSchema,
});

export type EnrollmentVerifyDto = z.infer<typeof enrollmentVerifySchema>;
