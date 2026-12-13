import { z } from 'zod';
import { usernameSchema } from './login.schema';

const registrationResponseJsonSchema = z.object({
  id: z.string().min(1, { message: 'شناسه کلید WebAuthn الزامی است' }),
  rawId: z.string().min(1, { message: 'شناسه خام WebAuthn الزامی است' }),
  type: z.literal('public-key'),
  authenticatorAttachment: z.enum(['platform', 'cross-platform']).optional(),
  clientExtensionResults: z.record(z.string(), z.unknown()).default({}),
  response: z.object({
    clientDataJSON: z.string().min(1, { message: 'داده clientDataJSON الزامی است' }),
    attestationObject: z.string().min(1, { message: 'داده attestationObject الزامی است' }),
    authenticatorData: z.string().optional(),
    transports: z.array(z.string()).optional(),
    publicKeyAlgorithm: z.number().optional(),
    publicKey: z.string().optional(),
  }),
});

export const authenticationResponseJsonSchema = z.object({
  id: z.string().min(1, { message: 'شناسه کلید WebAuthn الزامی است' }),
  rawId: z.string().min(1, { message: 'شناسه خام WebAuthn الزامی است' }),
  type: z.literal('public-key'),
  authenticatorAttachment: z.enum(['platform', 'cross-platform']).optional(),
  clientExtensionResults: z.record(z.string(), z.unknown()).default({}),
  response: z.object({
    clientDataJSON: z.string().min(1, { message: 'داده clientDataJSON الزامی است' }),
    authenticatorData: z.string().min(1, { message: 'داده authenticatorData الزامی است' }),
    signature: z.string().min(1, { message: 'امضای بیومتریک الزامی است' }),
    userHandle: z.string().optional(),
  }),
});

export const passkeyRegisterOptionsSchema = z.object({}).default({});

export const passkeyRegisterVerifySchema = z.object({
  challengeId: z.uuid({ message: 'شناسه چالش ثبت Passkey معتبر نیست' }),
  deviceName: z
    .string({ error: 'نام دستگاه الزامی است' })
    .trim()
    .min(2, { message: 'نام دستگاه باید حداقل ۲ کاراکتر باشد' })
    .max(100, { message: 'نام دستگاه نمی‌تواند بیشتر از ۱۰۰ کاراکتر باشد' })
    .meta({ example: 'Pixel 9 Fingerprint' }),
  response: registrationResponseJsonSchema,
});

export const passkeyLoginOptionsSchema = z.object({
  username: usernameSchema.optional(),
});

export const passkeyLoginVerifySchema = z.object({
  challengeId: z.uuid({ message: 'شناسه چالش ورود با Passkey معتبر نیست' }),
  response: authenticationResponseJsonSchema,
});

export type PasskeyRegisterVerifyDto = z.infer<typeof passkeyRegisterVerifySchema>;
export type PasskeyLoginOptionsDto = z.infer<typeof passkeyLoginOptionsSchema>;
export type PasskeyLoginVerifyDto = z.infer<typeof passkeyLoginVerifySchema>;
