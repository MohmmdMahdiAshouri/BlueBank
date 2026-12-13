import { z } from 'zod';
import { STEP_UP_ACTIONS } from '../auth.constants';
import { authenticationResponseJsonSchema } from './passkey.schema';

const stepUpActionNames = Object.keys(STEP_UP_ACTIONS) as [
  keyof typeof STEP_UP_ACTIONS,
  ...Array<keyof typeof STEP_UP_ACTIONS>,
];

export const stepUpChallengeSchema = z.object({
  action: z.enum(stepUpActionNames, {
    error: 'نوع عملیات حساس برای تایید دومرحله‌ای معتبر نیست',
  }),
  payloadSummary: z.record(z.string(), z.unknown(), {
    error: 'خلاصه اطلاعات تراکنش (payloadSummary) الزامی است',
  }),
});

export const stepUpVerifySchema = z.object({
  challengeId: z.uuid({ message: 'شناسه چالش تایید دومرحله‌ای معتبر نیست' }),
  response: authenticationResponseJsonSchema,
});

export type StepUpChallengeDto = z.infer<typeof stepUpChallengeSchema>;
export type StepUpVerifyDto = z.infer<typeof stepUpVerifySchema>;
