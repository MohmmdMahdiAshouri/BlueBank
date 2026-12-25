import { z } from 'zod';

function emptyToUndefined(value: string | undefined): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

const booleanFlagSchema = z
  .enum(['0', '1', 'true', 'false'])
  .optional()
  .transform((value) => value === '1' || value === 'true');

const ClientEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  NEXT_PUBLIC_API_URL: z.string().url().default('http://localhost:4000'),
  NEXT_PUBLIC_ENROLLMENT_SERVICE: z.enum(['mock', 'http']).default('mock'),
  NEXT_PUBLIC_FIXTURES: booleanFlagSchema,
  NEXT_PUBLIC_BRAND_APP_NAME: z.string().min(1).default('نئوبانک نمونه'),
  NEXT_PUBLIC_BRAND_SHORT_NAME: z.string().min(1).default('نئو'),
  NEXT_PUBLIC_BRAND_WORDMARK: z.string().min(1).default('neo'),
  NEXT_PUBLIC_BRAND_CARD_NAME: z.string().min(1).default('نئوکارت'),
  NEXT_PUBLIC_BRAND_SUPPORT_NAME: z.string().min(1).default('نئولاین'),
  NEXT_PUBLIC_BRAND_TAGLINE: z.string().min(1).default('همیشه به وقت همه جا'),
  NEXT_PUBLIC_BRAND_SUPPORT_PHONE: z.string().min(1).default('021-00000000'),
});

export type ClientEnv = z.infer<typeof ClientEnvSchema>;

export function validateClientEnv(): ClientEnv {
  const result = ClientEnvSchema.safeParse({
    NODE_ENV: emptyToUndefined(process.env.NODE_ENV),
    PORT: emptyToUndefined(process.env.PORT),
    NEXT_PUBLIC_API_URL: emptyToUndefined(process.env.NEXT_PUBLIC_API_URL),
    NEXT_PUBLIC_ENROLLMENT_SERVICE: emptyToUndefined(process.env.NEXT_PUBLIC_ENROLLMENT_SERVICE),
    NEXT_PUBLIC_FIXTURES: emptyToUndefined(process.env.NEXT_PUBLIC_FIXTURES),
    NEXT_PUBLIC_BRAND_APP_NAME: emptyToUndefined(process.env.NEXT_PUBLIC_BRAND_APP_NAME),
    NEXT_PUBLIC_BRAND_SHORT_NAME: emptyToUndefined(process.env.NEXT_PUBLIC_BRAND_SHORT_NAME),
    NEXT_PUBLIC_BRAND_WORDMARK: emptyToUndefined(process.env.NEXT_PUBLIC_BRAND_WORDMARK),
    NEXT_PUBLIC_BRAND_CARD_NAME: emptyToUndefined(process.env.NEXT_PUBLIC_BRAND_CARD_NAME),
    NEXT_PUBLIC_BRAND_SUPPORT_NAME: emptyToUndefined(process.env.NEXT_PUBLIC_BRAND_SUPPORT_NAME),
    NEXT_PUBLIC_BRAND_TAGLINE: emptyToUndefined(process.env.NEXT_PUBLIC_BRAND_TAGLINE),
    NEXT_PUBLIC_BRAND_SUPPORT_PHONE: emptyToUndefined(process.env.NEXT_PUBLIC_BRAND_SUPPORT_PHONE),
  });

  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `  - ${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid client environment configuration:\n${issues}`);
  }

  return result.data;
}

export const env = validateClientEnv();

export const isFixturesEnabled = env.NODE_ENV !== 'production' || env.NEXT_PUBLIC_FIXTURES;
