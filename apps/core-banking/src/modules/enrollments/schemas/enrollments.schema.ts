import { z } from 'zod';
import { iranianMobileSchema, toAsciiDigits } from '../../../common/schemas/iranian-mobile.schema';

export { iranianMobileSchema, toAsciiDigits };

export const enrollmentChallengeSchema = z.object({
  phoneNumber: iranianMobileSchema,
});

export type EnrollmentChallengeDto = z.infer<typeof enrollmentChallengeSchema>;
