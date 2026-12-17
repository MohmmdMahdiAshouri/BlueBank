import { createPrivateKey, createPublicKey } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { isIP } from 'node:net';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { z } from 'zod';

const NAMED_TRUST_PROXY_RANGES = new Set(['loopback', 'linklocal', 'uniquelocal']);

function isValidTrustProxyEntry(entry: string): boolean {
  if (NAMED_TRUST_PROXY_RANGES.has(entry.toLowerCase())) {
    return true;
  }

  const slashIndex = entry.indexOf('/');
  if (slashIndex === -1) {
    return isIP(entry) !== 0;
  }

  if (entry.indexOf('/', slashIndex + 1) !== -1) {
    return false;
  }

  const ip = entry.slice(0, slashIndex);
  const prefixText = entry.slice(slashIndex + 1);
  const ipVersion = isIP(ip);
  if (ipVersion === 0 || !/^\d+$/.test(prefixText)) {
    return false;
  }

  const prefix = Number(prefixText);
  const maxPrefix = ipVersion === 4 ? 32 : 128;
  return prefix >= 1 && prefix <= maxPrefix;
}

const trustProxyEnvSchema = z
  .union([z.boolean(), z.number(), z.string()])
  .optional()
  .transform((value, ctx): false | string => {
    if (value === undefined) {
      return false;
    }

    if (typeof value === 'boolean') {
      if (!value) {
        return false;
      }

      ctx.addIssue({
        code: 'custom',
        message:
          'Boolean true is disallowed because trusting all proxies lets clients spoof X-Forwarded-For; set false or a proxy IP/CIDR/range (e.g. "loopback")',
      });
      return z.NEVER;
    }

    if (typeof value === 'number') {
      ctx.addIssue({
        code: 'custom',
        message:
          'Numeric hop counts are disallowed (Fastify 5.12.1+ fails closed and trusts no proxy); set false or a proxy IP/CIDR/range (e.g. "loopback")',
      });
      return z.NEVER;
    }

    const trimmed = value.trim();
    const lowered = trimmed.toLowerCase();
    if (trimmed === '' || lowered === 'false') {
      return false;
    }

    if (lowered === 'true') {
      ctx.addIssue({
        code: 'custom',
        message:
          'Boolean true is disallowed because trusting all proxies lets clients spoof X-Forwarded-For; set false or a proxy IP/CIDR/range (e.g. "loopback")',
      });
      return z.NEVER;
    }

    if (/^\d+$/.test(trimmed)) {
      ctx.addIssue({
        code: 'custom',
        message:
          'Numeric hop counts are disallowed (Fastify 5.12.1+ fails closed and trusts no proxy); set false or a proxy IP/CIDR/range (e.g. "loopback")',
      });
      return z.NEVER;
    }

    const entries = trimmed.split(',').map((item) => item.trim());
    if (entries.some((entry) => entry.length === 0 || !isValidTrustProxyEntry(entry))) {
      ctx.addIssue({
        code: 'custom',
        message:
          'Invalid TRUST_PROXY: expected "false", a named range ("loopback", "linklocal", "uniquelocal"), or a comma-separated list of IP/CIDR entries',
      });
      return z.NEVER;
    }

    const normalizedEntries = entries.map((entry) => {
      const lower = entry.toLowerCase();
      return NAMED_TRUST_PROXY_RANGES.has(lower) ? lower : entry;
    });

    return normalizedEntries.join(', ');
  });

const corsOriginsSchema = z
  .union([z.array(z.string()), z.string()])
  .optional()
  .transform((value, ctx) => {
    if (value === undefined) {
      return [];
    }

    const rawItems = Array.isArray(value) ? value : value.split(',');
    const origins = rawItems.map((item) => item.trim()).filter((item) => item.length > 0);

    for (const origin of origins) {
      if (!z.url().safeParse(origin).success) {
        ctx.addIssue({
          code: 'custom',
          message: `Invalid CORS origin URL: "${origin}"`,
        });
        return z.NEVER;
      }
    }

    return origins;
  });

const optionalStringEnvSchema = z
  .string()
  .optional()
  .transform((value) => {
    if (value === undefined) {
      return undefined;
    }

    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  });

function nonNegativeIntEnvSchema(defaultValue: number) {
  return z
    .union([z.number(), z.string()])
    .optional()
    .transform((value, ctx): number => {
      if (value === undefined) {
        return defaultValue;
      }

      if (typeof value === 'number') {
        if (Number.isInteger(value) && value >= 0) {
          return value;
        }
        ctx.addIssue({
          code: 'custom',
          message: 'Expected a non-negative integer',
        });
        return z.NEVER;
      }

      const trimmed = value.trim();
      if (!/^\d+$/.test(trimmed)) {
        ctx.addIssue({
          code: 'custom',
          message: 'Expected a non-negative integer',
        });
        return z.NEVER;
      }

      return Number(trimmed);
    });
}

export const logLevelSchema = z.enum([
  'fatal',
  'error',
  'warn',
  'info',
  'debug',
  'trace',
  'silent',
]);

export type LogLevel = z.infer<typeof logLevelSchema>;

const DEV_DEFAULT_ENROLLMENT_CHALLENGE_SECRET =
  'bluebank-dev-enrollment-challenge-secret-change-me';
const DEV_DEFAULT_DATABASE_URL = 'postgresql://bluebank:bluebank@localhost:5432/bluebank';
const DEV_DEFAULT_AUTH_JWT_ACTIVE_KID = 'bluebank-dev-eddsa-1';
const DEV_DEFAULT_AUTH_JWT_PRIVATE_KEY_PEM =
  '-----BEGIN PRIVATE KEY-----\nMC4CAQAwBQYDK2VwBCIEINs/ufj20BfKRJR62q8Xhw8Vpii9bCe2hqA0jWuxxmEo\n-----END PRIVATE KEY-----\n';
const DEV_DEFAULT_AUTH_PASSWORD_PEPPER = 'bluebank-dev-password-pepper-change-me-32!';
const DEV_DEFAULT_AUTH_OTP_SECRET = 'bluebank-dev-auth-otp-secret-change-me-32!!';
const DEV_DEFAULT_S3_ENDPOINT = 'http://127.0.0.1:9000';
const DEV_DEFAULT_S3_ACCESS_KEY_ID = 'bluebank';
const DEV_DEFAULT_S3_SECRET_ACCESS_KEY = 'bluebank-silo-dev';
const DEV_DEFAULT_S3_BUCKET = 'bluebank-enrollments';

export type JwtSigningAlgorithm = 'EdDSA' | 'ES256';

export interface VerificationKeyConfig {
  kid: string;
  alg: JwtSigningAlgorithm;
  publicKeyPem: string;
}

const verificationKeyEntrySchema = z.object({
  kid: z.string().trim().min(1),
  alg: z.enum(['EdDSA', 'ES256']),
  publicKeyPem: z.string().trim().min(1),
});

function normalizePem(value: string): string {
  return value.replace(/\\n/g, '\n').trim();
}

function validateAsymmetricKeyMatch(
  key: ReturnType<typeof createPrivateKey> | ReturnType<typeof createPublicKey>,
  alg: JwtSigningAlgorithm,
): string | undefined {
  if (alg === 'EdDSA') {
    if (key.asymmetricKeyType !== 'ed25519') {
      return 'Expected an Ed25519 key when algorithm is EdDSA';
    }
    return undefined;
  }

  if (key.asymmetricKeyType !== 'ec' || key.asymmetricKeyDetails?.namedCurve !== 'prime256v1') {
    return 'Expected a P-256 (prime256v1) EC key when algorithm is ES256';
  }

  return undefined;
}

function validatePrivateKeyPem(pem: string, alg: JwtSigningAlgorithm): string | undefined {
  let privateKey: ReturnType<typeof createPrivateKey>;
  try {
    privateKey = createPrivateKey(normalizePem(pem));
  } catch {
    return 'AUTH_JWT_PRIVATE_KEY_PEM must be a valid PKCS#8 private key PEM';
  }

  return validateAsymmetricKeyMatch(privateKey, alg);
}

function parseVerificationKeysJson(raw: string | undefined): {
  keys: VerificationKeyConfig[];
  error?: string;
} {
  if (raw === undefined) {
    return { keys: [] };
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(raw);
  } catch {
    return { keys: [], error: 'AUTH_JWT_VERIFICATION_KEYS_JSON must be valid JSON' };
  }

  const result = z.array(verificationKeyEntrySchema).safeParse(parsedJson);
  if (!result.success) {
    return {
      keys: [],
      error: 'AUTH_JWT_VERIFICATION_KEYS_JSON must be an array of { kid, alg, publicKeyPem }',
    };
  }

  const keys: VerificationKeyConfig[] = [];
  for (const entry of result.data) {
    const publicKeyPem = normalizePem(entry.publicKeyPem);
    let publicKey: ReturnType<typeof createPublicKey>;
    try {
      publicKey = createPublicKey(publicKeyPem);
    } catch {
      return {
        keys: [],
        error: `AUTH_JWT_VERIFICATION_KEYS_JSON entry "${entry.kid}" contains an invalid publicKeyPem`,
      };
    }

    const mismatch = validateAsymmetricKeyMatch(publicKey, entry.alg);
    if (mismatch) {
      return {
        keys: [],
        error: `AUTH_JWT_VERIFICATION_KEYS_JSON entry "${entry.kid}": ${mismatch}`,
      };
    }

    keys.push({ kid: entry.kid, alg: entry.alg, publicKeyPem });
  }

  return { keys };
}

const optionalBooleanEnvSchema = z
  .union([z.boolean(), z.string()])
  .optional()
  .transform((value, ctx): boolean | undefined => {
    if (value === undefined) {
      return undefined;
    }

    if (typeof value === 'boolean') {
      return value;
    }

    const lowered = value.trim().toLowerCase();
    if (lowered === '') {
      return undefined;
    }
    if (lowered === 'true') {
      return true;
    }
    if (lowered === 'false') {
      return false;
    }

    ctx.addIssue({
      code: 'custom',
      message: 'Expected a boolean value ("true" or "false")',
    });
    return z.NEVER;
  });

const webAuthnOriginsSchema = z
  .union([z.array(z.string()), z.string()])
  .optional()
  .transform((value, ctx): string[] | undefined => {
    if (value === undefined) {
      return undefined;
    }

    const rawItems = Array.isArray(value) ? value : value.split(',');
    const origins = rawItems.map((item) => item.trim()).filter((item) => item.length > 0);
    if (origins.length === 0) {
      return undefined;
    }

    for (const origin of origins) {
      if (!z.url().safeParse(origin).success) {
        ctx.addIssue({
          code: 'custom',
          message: `Invalid WebAuthn RP origin URL: "${origin}"`,
        });
        return z.NEVER;
      }
    }

    return origins;
  });

function validateDatabaseUrl(value: string): string | undefined {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return 'DATABASE_URL must be a valid PostgreSQL connection URL';
  }

  if (parsed.protocol !== 'postgresql:' && parsed.protocol !== 'postgres:') {
    return 'DATABASE_URL must use the postgresql:// or postgres:// scheme';
  }

  if (!parsed.hostname) {
    return 'DATABASE_URL must include a database host';
  }

  if (!parsed.pathname || parsed.pathname === '/') {
    return 'DATABASE_URL must include a database name';
  }

  return undefined;
}

function validateS3Endpoint(value: string): string | undefined {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return 'S3_ENDPOINT must be a valid http:// or https:// URL';
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return 'S3_ENDPOINT must use the http:// or https:// scheme';
  }

  if (!parsed.hostname) {
    return 'S3_ENDPOINT must include a hostname';
  }

  return undefined;
}

const s3EndpointEnvSchema = optionalStringEnvSchema.superRefine((value, ctx) => {
  if (value === undefined) {
    return;
  }

  const errorMessage = validateS3Endpoint(value);
  if (errorMessage) {
    ctx.addIssue({
      code: 'custom',
      message: errorMessage,
    });
  }
});

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'production']).default('development'),
    HOST: z.string().trim().min(1).default('0.0.0.0'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    CLIENT_URL: z.url().default('http://localhost:3000'),
    PANEL_URL: z.url().default('http://localhost:3001'),
    CORS_ORIGINS: corsOriginsSchema,
    TRUST_PROXY: trustProxyEnvSchema,
    BODY_LIMIT: z.coerce
      .number()
      .int()
      .min(1)
      .default(1024 * 1024),
    LOG_LEVEL: logLevelSchema.optional(),
    DATABASE_URL: optionalStringEnvSchema,
    REDIS_HOST: z.string().trim().min(1).default('localhost'),
    REDIS_PORT: z.coerce.number().int().min(1).max(65535).default(6379),
    REDIS_PASSWORD: optionalStringEnvSchema,
    REDIS_DB: z.coerce.number().int().min(0).default(0),
    REDIS_KEY_PREFIX: z.string().trim().default('bluebank:'),
    THROTTLE_SHORT_TTL_SECONDS: z.coerce.number().int().min(1).default(1),
    THROTTLE_SHORT_LIMIT: z.coerce.number().int().min(1).default(10),
    THROTTLE_SHORT_BLOCK_SECONDS: nonNegativeIntEnvSchema(300),
    THROTTLE_LONG_TTL_MINUTES: z.coerce.number().int().min(1).default(1),
    THROTTLE_LONG_LIMIT: z.coerce.number().int().min(1).default(100),
    THROTTLE_LONG_BLOCK_SECONDS: nonNegativeIntEnvSchema(3600),
    ENROLLMENT_CHALLENGE_SECRET: optionalStringEnvSchema,
    AUTH_JWT_SIGNING_ALG: z.enum(['EdDSA', 'ES256']).default('EdDSA'),
    AUTH_JWT_ISSUER: z.string().trim().min(1).default('bluebank-core-banking'),
    AUTH_JWT_AUDIENCE: z.string().trim().min(1).default('bluebank-customer-api'),
    AUTH_JWT_ACTIVE_KID: optionalStringEnvSchema,
    AUTH_JWT_PRIVATE_KEY_PEM: optionalStringEnvSchema,
    AUTH_JWT_VERIFICATION_KEYS_JSON: optionalStringEnvSchema,
    AUTH_ACCESS_TTL_SECONDS: z.coerce.number().int().min(60).max(900).default(300),
    AUTH_REFRESH_TTL_SECONDS: z.coerce.number().int().min(300).max(2_592_000).default(604_800),
    AUTH_PASSWORD_PEPPER: optionalStringEnvSchema,
    AUTH_OTP_SECRET: optionalStringEnvSchema,
    AUTH_COOKIE_NAME: z.string().trim().min(1).default('bb_rt'),
    AUTH_COOKIE_SECURE: optionalBooleanEnvSchema,
    AUTH_WEBAUTHN_RP_ID: z.string().trim().min(1).default('localhost'),
    AUTH_WEBAUTHN_RP_NAME: z.string().trim().min(1).default('BlueBank'),
    AUTH_WEBAUTHN_RP_ORIGINS: webAuthnOriginsSchema,
    AUTH_STEP_UP_TOKEN_TTL_SECONDS: z.coerce.number().int().min(15).max(300).default(60),
    AUTH_COOLING_OFF_TTL_SECONDS: z.coerce.number().int().min(60).default(86_400),
    S3_ENDPOINT: s3EndpointEnvSchema,
    S3_REGION: z.string().trim().min(1).default('us-east-1'),
    S3_ACCESS_KEY_ID: optionalStringEnvSchema,
    S3_SECRET_ACCESS_KEY: optionalStringEnvSchema,
    S3_BUCKET: optionalStringEnvSchema,
    S3_FORCE_PATH_STYLE: optionalBooleanEnvSchema,
  })
  .superRefine((data, ctx) => {
    if (data.NODE_ENV === 'production' && data.CORS_ORIGINS.length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['CORS_ORIGINS'],
        message:
          'CORS_ORIGINS is required in production and must include at least one allowed origin',
      });
    }

    if (data.DATABASE_URL !== undefined) {
      const databaseUrlError = validateDatabaseUrl(data.DATABASE_URL);
      if (databaseUrlError) {
        ctx.addIssue({
          code: 'custom',
          path: ['DATABASE_URL'],
          message: databaseUrlError,
        });
      }
    } else if (data.NODE_ENV === 'production') {
      ctx.addIssue({
        code: 'custom',
        path: ['DATABASE_URL'],
        message: 'DATABASE_URL is required in production',
      });
    }

    if (data.ENROLLMENT_CHALLENGE_SECRET !== undefined) {
      if (data.ENROLLMENT_CHALLENGE_SECRET.length < 32) {
        ctx.addIssue({
          code: 'custom',
          path: ['ENROLLMENT_CHALLENGE_SECRET'],
          message: 'ENROLLMENT_CHALLENGE_SECRET must be at least 32 characters long',
        });
      }
    } else if (data.NODE_ENV === 'production') {
      ctx.addIssue({
        code: 'custom',
        path: ['ENROLLMENT_CHALLENGE_SECRET'],
        message:
          'ENROLLMENT_CHALLENGE_SECRET is required in production and must be at least 32 characters long',
      });
    }

    if (data.NODE_ENV === 'production' && data.AUTH_JWT_ACTIVE_KID === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['AUTH_JWT_ACTIVE_KID'],
        message: 'AUTH_JWT_ACTIVE_KID is required in production',
      });
    }

    if (data.AUTH_JWT_PRIVATE_KEY_PEM !== undefined) {
      const keyError = validatePrivateKeyPem(
        data.AUTH_JWT_PRIVATE_KEY_PEM,
        data.AUTH_JWT_SIGNING_ALG,
      );
      if (keyError) {
        ctx.addIssue({
          code: 'custom',
          path: ['AUTH_JWT_PRIVATE_KEY_PEM'],
          message: keyError,
        });
      }
    } else if (data.NODE_ENV === 'production' || data.AUTH_JWT_SIGNING_ALG !== 'EdDSA') {
      ctx.addIssue({
        code: 'custom',
        path: ['AUTH_JWT_PRIVATE_KEY_PEM'],
        message:
          data.NODE_ENV === 'production'
            ? 'AUTH_JWT_PRIVATE_KEY_PEM is required in production'
            : 'AUTH_JWT_PRIVATE_KEY_PEM must be provided when AUTH_JWT_SIGNING_ALG is not EdDSA',
      });
    }

    const parsedVerificationKeys = parseVerificationKeysJson(data.AUTH_JWT_VERIFICATION_KEYS_JSON);
    if (parsedVerificationKeys.error) {
      ctx.addIssue({
        code: 'custom',
        path: ['AUTH_JWT_VERIFICATION_KEYS_JSON'],
        message: parsedVerificationKeys.error,
      });
    }

    if (data.AUTH_PASSWORD_PEPPER !== undefined) {
      if (data.AUTH_PASSWORD_PEPPER.length < 32) {
        ctx.addIssue({
          code: 'custom',
          path: ['AUTH_PASSWORD_PEPPER'],
          message: 'AUTH_PASSWORD_PEPPER must be at least 32 characters long',
        });
      }
    } else if (data.NODE_ENV === 'production') {
      ctx.addIssue({
        code: 'custom',
        path: ['AUTH_PASSWORD_PEPPER'],
        message:
          'AUTH_PASSWORD_PEPPER is required in production and must be at least 32 characters long',
      });
    }

    if (data.AUTH_OTP_SECRET !== undefined) {
      if (data.AUTH_OTP_SECRET.length < 32) {
        ctx.addIssue({
          code: 'custom',
          path: ['AUTH_OTP_SECRET'],
          message: 'AUTH_OTP_SECRET must be at least 32 characters long',
        });
      }
    } else if (data.NODE_ENV === 'production') {
      ctx.addIssue({
        code: 'custom',
        path: ['AUTH_OTP_SECRET'],
        message:
          'AUTH_OTP_SECRET is required in production and must be at least 32 characters long',
      });
    }

    if (data.NODE_ENV === 'production' && data.AUTH_COOKIE_SECURE === false) {
      ctx.addIssue({
        code: 'custom',
        path: ['AUTH_COOKIE_SECURE'],
        message: 'AUTH_COOKIE_SECURE cannot be false in production',
      });
    }

    const effectiveRpOrigins = data.AUTH_WEBAUTHN_RP_ORIGINS ?? [data.CLIENT_URL];
    if (
      data.NODE_ENV === 'production' &&
      effectiveRpOrigins.some((origin) => !origin.startsWith('https://'))
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['AUTH_WEBAUTHN_RP_ORIGINS'],
        message: 'AUTH_WEBAUTHN_RP_ORIGINS must use https:// in production',
      });
    }

    if (data.NODE_ENV === 'production' && data.S3_ACCESS_KEY_ID === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['S3_ACCESS_KEY_ID'],
        message: 'S3_ACCESS_KEY_ID is required in production',
      });
    }

    if (data.NODE_ENV === 'production' && data.S3_SECRET_ACCESS_KEY === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['S3_SECRET_ACCESS_KEY'],
        message: 'S3_SECRET_ACCESS_KEY is required in production',
      });
    }

    if (data.NODE_ENV === 'production' && data.S3_BUCKET === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['S3_BUCKET'],
        message: 'S3_BUCKET is required in production',
      });
    }
  })
  .transform((data) => {
    const verificationKeys = parseVerificationKeysJson(data.AUTH_JWT_VERIFICATION_KEYS_JSON).keys;

    return {
      ...data,
      LOG_LEVEL: data.LOG_LEVEL ?? (data.NODE_ENV === 'development' ? 'debug' : 'info'),
      DATABASE_URL: data.DATABASE_URL ?? DEV_DEFAULT_DATABASE_URL,
      ENROLLMENT_CHALLENGE_SECRET:
        data.ENROLLMENT_CHALLENGE_SECRET ?? DEV_DEFAULT_ENROLLMENT_CHALLENGE_SECRET,
      AUTH_JWT_ACTIVE_KID: data.AUTH_JWT_ACTIVE_KID ?? DEV_DEFAULT_AUTH_JWT_ACTIVE_KID,
      AUTH_JWT_PRIVATE_KEY_PEM: normalizePem(
        data.AUTH_JWT_PRIVATE_KEY_PEM ?? DEV_DEFAULT_AUTH_JWT_PRIVATE_KEY_PEM,
      ),
      AUTH_JWT_VERIFICATION_KEYS: verificationKeys,
      AUTH_PASSWORD_PEPPER: data.AUTH_PASSWORD_PEPPER ?? DEV_DEFAULT_AUTH_PASSWORD_PEPPER,
      AUTH_OTP_SECRET: data.AUTH_OTP_SECRET ?? DEV_DEFAULT_AUTH_OTP_SECRET,
      AUTH_COOKIE_SECURE: data.AUTH_COOKIE_SECURE ?? data.NODE_ENV === 'production',
      AUTH_WEBAUTHN_RP_ORIGINS: data.AUTH_WEBAUTHN_RP_ORIGINS ?? [data.CLIENT_URL],
      S3_ENDPOINT:
        data.S3_ENDPOINT ?? (data.NODE_ENV === 'development' ? DEV_DEFAULT_S3_ENDPOINT : undefined),
      S3_ACCESS_KEY_ID: data.S3_ACCESS_KEY_ID ?? DEV_DEFAULT_S3_ACCESS_KEY_ID,
      S3_SECRET_ACCESS_KEY: data.S3_SECRET_ACCESS_KEY ?? DEV_DEFAULT_S3_SECRET_ACCESS_KEY,
      S3_BUCKET: data.S3_BUCKET ?? DEV_DEFAULT_S3_BUCKET,
      S3_FORCE_PATH_STYLE: data.S3_FORCE_PATH_STYLE ?? data.NODE_ENV === 'development',
    };
  });

export type Env = z.infer<typeof envSchema>;

export function getEnvFilePaths(
  nodeEnv: string = process.env.NODE_ENV || 'development',
  cwd: string = process.cwd(),
  appRoot: string = resolve(__dirname, '../..'),
): string[] {
  const fileNames = [`.env.${nodeEnv}.local`, '.env.local', `.env.${nodeEnv}`, '.env'];

  const paths: string[] = [];
  const seen = new Set<string>();

  for (const fileName of fileNames) {
    for (const dir of [appRoot, cwd]) {
      const filePath = resolve(dir, fileName);
      if (!seen.has(filePath)) {
        seen.add(filePath);
        paths.push(filePath);
      }
    }
  }

  return paths;
}

function formatEnvIssues(issues: z.ZodIssue[]): string {
  return issues
    .map((issue) => {
      const variable = issue.path.length > 0 ? issue.path.join('.') : 'ENV';
      return `  - ${variable}: ${issue.message}`;
    })
    .join('\n');
}

export function validateEnv(config: Record<string, unknown>): Env {
  const result = envSchema.safeParse(config);

  if (!result.success) {
    throw new Error(`Invalid environment configuration:\n${formatEnvIssues(result.error.issues)}`);
  }

  return result.data;
}

export function loadEnv(
  nodeEnv: string = process.env.NODE_ENV || 'development',
  cwd: string = process.cwd(),
  appRoot: string = resolve(__dirname, '../..'),
  envOverrides: Record<string, unknown> = process.env,
): Env {
  const fileValues: Record<string, string | undefined> = {};
  const paths = getEnvFilePaths(nodeEnv, cwd, appRoot);

  for (let index = paths.length - 1; index >= 0; index -= 1) {
    const filePath = paths[index];
    if (!existsSync(filePath)) {
      continue;
    }

    const parsed = parseEnv(readFileSync(filePath, 'utf8'));
    Object.assign(fileValues, parsed);
  }

  return validateEnv({
    ...fileValues,
    ...envOverrides,
  });
}
