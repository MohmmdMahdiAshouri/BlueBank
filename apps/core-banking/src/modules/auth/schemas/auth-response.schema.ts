import { z } from 'zod';
import { AuthSessionStatus } from '../entities/auth.enums';

export const authTokenResponseSchema = z
  .object({
    accessToken: z.string(),
    tokenType: z.literal('DPoP'),
    expiresIn: z.number().int(),
    scope: z.string(),
    sid: z.uuid(),
    userPublicId: z.uuid(),
  })
  .meta({ id: 'AuthTokenResponse' });

export const authSessionItemResponseSchema = z
  .object({
    sid: z.uuid(),
    familyId: z.uuid(),
    ipAddress: z.string(),
    userAgent: z.string().nullable(),
    status: z.enum(AuthSessionStatus),
    expiresAt: z.iso.datetime(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'AuthSessionItem' });

export const authSessionListResponseSchema = z.array(authSessionItemResponseSchema);

export const passkeyItemResponseSchema = z
  .object({
    credentialId: z.string(),
    deviceName: z.string(),
    deviceType: z.string(),
    backedUp: z.boolean(),
    createdAt: z.iso.datetime(),
    lastUsedAt: z.iso.datetime().nullable(),
  })
  .meta({ id: 'PasskeyItem' });

export const passkeyListResponseSchema = z.array(passkeyItemResponseSchema);

export const webAuthnChallengeOptionsResponseSchema = z
  .object({
    challengeId: z.uuid(),
    options: z.record(z.string(), z.unknown()),
  })
  .meta({ id: 'WebAuthnChallengeOptionsResponse' });

export const stepUpTokenResponseSchema = z
  .object({
    stepUpToken: z.string(),
    expiresIn: z.number().int(),
    action: z.string(),
    grantedScopes: z.array(z.string()),
  })
  .meta({ id: 'StepUpTokenResponse' });

export const forgotUsernameVerifyResponseSchema = z
  .object({
    maskedUsername: z.string().nullable(),
    sentViaSms: z.boolean(),
  })
  .meta({ id: 'ForgotUsernameVerifyResponse' });

export const forgotPasswordVerifyResponseSchema = z
  .object({
    resetToken: z.string(),
    expiresIn: z.number().int(),
  })
  .meta({ id: 'ForgotPasswordVerifyResponse' });

export type AuthTokenResponseDto = z.infer<typeof authTokenResponseSchema>;
export type AuthSessionItemResponseDto = z.infer<typeof authSessionItemResponseSchema>;
export type PasskeyItemResponseDto = z.infer<typeof passkeyItemResponseSchema>;
export type WebAuthnChallengeOptionsResponseDto = z.infer<
  typeof webAuthnChallengeOptionsResponseSchema
>;
export type StepUpTokenResponseDto = z.infer<typeof stepUpTokenResponseSchema>;
export type ForgotUsernameVerifyResponseDto = z.infer<typeof forgotUsernameVerifyResponseSchema>;
export type ForgotPasswordVerifyResponseDto = z.infer<typeof forgotPasswordVerifyResponseSchema>;
