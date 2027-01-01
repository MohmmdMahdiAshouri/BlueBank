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
const DEV_DEFAULT_AUTH_PASSWORD_PEPPER = 'bluebank-dev-password-pepper-change-me-32!';
const DEV_DEFAULT_JWT_SECRET = 'bluebank-dev-jwt-secret-change-me-at-least-32-bytes!';
const DEV_DEFAULT_S3_ENDPOINT = 'http://127.0.0.1:9000';
const DEV_DEFAULT_S3_ACCESS_KEY_ID = 'bluebank';
const DEV_DEFAULT_S3_SECRET_ACCESS_KEY = 'bluebank-silo-dev';
const DEV_DEFAULT_S3_BUCKET = 'bluebank-enrollments';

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
    AUTH_PASSWORD_PEPPER: optionalStringEnvSchema,
    JWT_SECRET: optionalStringEnvSchema,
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

    if (data.JWT_SECRET !== undefined) {
      if (Buffer.byteLength(data.JWT_SECRET, 'utf8') < 32) {
        ctx.addIssue({
          code: 'custom',
          path: ['JWT_SECRET'],
          message: 'JWT_SECRET must be at least 32 bytes long',
        });
      }
    } else if (data.NODE_ENV === 'production') {
      ctx.addIssue({
        code: 'custom',
        path: ['JWT_SECRET'],
        message: 'JWT_SECRET is required in production and must be at least 32 bytes long',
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
    return {
      ...data,
      LOG_LEVEL: data.LOG_LEVEL ?? (data.NODE_ENV === 'development' ? 'debug' : 'info'),
      DATABASE_URL: data.DATABASE_URL ?? DEV_DEFAULT_DATABASE_URL,
      ENROLLMENT_CHALLENGE_SECRET:
        data.ENROLLMENT_CHALLENGE_SECRET ?? DEV_DEFAULT_ENROLLMENT_CHALLENGE_SECRET,
      AUTH_PASSWORD_PEPPER: data.AUTH_PASSWORD_PEPPER ?? DEV_DEFAULT_AUTH_PASSWORD_PEPPER,
      JWT_SECRET: data.JWT_SECRET ?? DEV_DEFAULT_JWT_SECRET,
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
