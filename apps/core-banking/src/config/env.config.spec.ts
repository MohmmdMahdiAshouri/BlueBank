import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { generateKeyPairSync } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Injectable, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { AppConfigModule } from './app-config.module';
import { AppConfigService } from './app-config.service';
import { Env, getEnvFilePaths, loadEnv, validateEnv } from './env.config';

@Injectable()
class ConsumerService {
  constructor(
    readonly appConfig: AppConfigService,
    readonly configService: ConfigService<Env, true>,
  ) {}
}

@Module({
  providers: [ConsumerService],
})
class ConsumerModule {}

describe('env configuration', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it('parses valid env with defaults', () => {
    // Arrange
    const rawEnv: Record<string, unknown> = {};

    // Act
    const parsed = validateEnv(rawEnv);

    // Assert
    assert.deepEqual(parsed, {
      NODE_ENV: 'development',
      HOST: '0.0.0.0',
      PORT: 4000,
      CLIENT_URL: 'http://localhost:3000',
      PANEL_URL: 'http://localhost:3001',
      CORS_ORIGINS: [],
      TRUST_PROXY: false,
      BODY_LIMIT: 1024 * 1024,
      LOG_LEVEL: 'debug',
      DATABASE_URL: 'postgresql://bluebank:bluebank@localhost:5432/bluebank',
      REDIS_HOST: 'localhost',
      REDIS_PORT: 6379,
      REDIS_DB: 0,
      REDIS_KEY_PREFIX: 'bluebank:',
      THROTTLE_SHORT_TTL_SECONDS: 1,
      THROTTLE_SHORT_LIMIT: 10,
      THROTTLE_SHORT_BLOCK_SECONDS: 300,
      THROTTLE_LONG_TTL_MINUTES: 1,
      THROTTLE_LONG_LIMIT: 100,
      THROTTLE_LONG_BLOCK_SECONDS: 3600,
      ENROLLMENT_CHALLENGE_SECRET: 'bluebank-dev-enrollment-challenge-secret-change-me',
      AUTH_JWT_SIGNING_ALG: 'EdDSA',
      AUTH_JWT_ISSUER: 'bluebank-core-banking',
      AUTH_JWT_AUDIENCE: 'bluebank-customer-api',
      AUTH_JWT_ACTIVE_KID: 'bluebank-dev-eddsa-1',
      AUTH_JWT_PRIVATE_KEY_PEM:
        '-----BEGIN PRIVATE KEY-----\nMC4CAQAwBQYDK2VwBCIEINs/ufj20BfKRJR62q8Xhw8Vpii9bCe2hqA0jWuxxmEo\n-----END PRIVATE KEY-----',
      AUTH_JWT_VERIFICATION_KEYS: [],
      AUTH_ACCESS_TTL_SECONDS: 300,
      AUTH_REFRESH_TTL_SECONDS: 604_800,
      AUTH_PASSWORD_PEPPER: 'bluebank-dev-password-pepper-change-me-32!',
      AUTH_OTP_SECRET: 'bluebank-dev-auth-otp-secret-change-me-32!!',
      AUTH_COOKIE_NAME: 'bb_rt',
      AUTH_COOKIE_SECURE: false,
      AUTH_WEBAUTHN_RP_ID: 'localhost',
      AUTH_WEBAUTHN_RP_NAME: 'BlueBank',
      AUTH_WEBAUTHN_RP_ORIGINS: ['http://localhost:3000'],
      AUTH_STEP_UP_TOKEN_TTL_SECONDS: 60,
      AUTH_COOLING_OFF_TTL_SECONDS: 86_400,
      S3_ENDPOINT: 'http://127.0.0.1:9000',
      S3_REGION: 'us-east-1',
      S3_ACCESS_KEY_ID: 'bluebank',
      S3_SECRET_ACCESS_KEY: 'bluebank-silo-dev',
      S3_BUCKET: 'bluebank-enrollments',
      S3_FORCE_PATH_STYLE: true,
    });
    assert.equal(parsed.REDIS_PASSWORD, undefined);
    assert.equal(typeof parsed.PORT, 'number');
    assert.equal(typeof parsed.TRUST_PROXY, 'boolean');
    assert.equal(typeof parsed.BODY_LIMIT, 'number');
  });

  it('coerces PORT, BODY_LIMIT, parses CORS_ORIGINS list, and parses TRUST_PROXY when valid values are provided', () => {
    // Arrange
    const { privateKey } = generateKeyPairSync('ed25519', {
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
      publicKeyEncoding: { type: 'spki', format: 'pem' },
    });
    const rawEnv = {
      NODE_ENV: 'production',
      HOST: ' 127.0.0.1 ',
      PORT: '8080',
      CLIENT_URL: 'https://app.bluebank.local',
      PANEL_URL: 'https://panel.bluebank.local',
      CORS_ORIGINS: 'https://app.bluebank.local, https://panel.bluebank.local',
      TRUST_PROXY: 'loopback, 10.0.0.0/8',
      BODY_LIMIT: '2097152',
      DATABASE_URL: '  postgres://prod_user:secret@db.bluebank.internal:5432/core_banking  ',
      REDIS_HOST: ' redis.bluebank.internal ',
      REDIS_PORT: '6380',
      REDIS_PASSWORD: ' super-secret ',
      REDIS_DB: '2',
      REDIS_KEY_PREFIX: ' bb: ',
      THROTTLE_SHORT_TTL_SECONDS: '2',
      THROTTLE_SHORT_LIMIT: '25',
      THROTTLE_SHORT_BLOCK_SECONDS: '120',
      THROTTLE_LONG_TTL_MINUTES: '5',
      THROTTLE_LONG_LIMIT: '500',
      THROTTLE_LONG_BLOCK_SECONDS: '7200',
      ENROLLMENT_CHALLENGE_SECRET: '  prod-enrollment-secret-key-with-32-plus-chars  ',
      AUTH_JWT_ACTIVE_KID: 'prod-key-2026-01',
      AUTH_JWT_PRIVATE_KEY_PEM: privateKey,
      AUTH_PASSWORD_PEPPER: 'prod-auth-password-pepper-32-plus-chars!',
      AUTH_OTP_SECRET: 'prod-auth-otp-secret-key-with-32-plus-chars',
      AUTH_WEBAUTHN_RP_ID: 'app.bluebank.local',
      AUTH_WEBAUTHN_RP_ORIGINS: 'https://app.bluebank.local',
      S3_REGION: 'eu-central-1',
      S3_ACCESS_KEY_ID: 'prod-s3-access-key',
      S3_SECRET_ACCESS_KEY: 'prod-s3-secret-key',
      S3_BUCKET: 'bluebank-prod-enrollments',
      S3_FORCE_PATH_STYLE: 'false',
    };

    // Act
    const parsed = validateEnv(rawEnv);

    // Assert
    assert.deepEqual(parsed, {
      NODE_ENV: 'production',
      HOST: '127.0.0.1',
      PORT: 8080,
      CLIENT_URL: 'https://app.bluebank.local',
      PANEL_URL: 'https://panel.bluebank.local',
      CORS_ORIGINS: ['https://app.bluebank.local', 'https://panel.bluebank.local'],
      TRUST_PROXY: 'loopback, 10.0.0.0/8',
      BODY_LIMIT: 2097152,
      LOG_LEVEL: 'info',
      DATABASE_URL: 'postgres://prod_user:secret@db.bluebank.internal:5432/core_banking',
      REDIS_HOST: 'redis.bluebank.internal',
      REDIS_PORT: 6380,
      REDIS_PASSWORD: 'super-secret',
      REDIS_DB: 2,
      REDIS_KEY_PREFIX: 'bb:',
      THROTTLE_SHORT_TTL_SECONDS: 2,
      THROTTLE_SHORT_LIMIT: 25,
      THROTTLE_SHORT_BLOCK_SECONDS: 120,
      THROTTLE_LONG_TTL_MINUTES: 5,
      THROTTLE_LONG_LIMIT: 500,
      THROTTLE_LONG_BLOCK_SECONDS: 7200,
      ENROLLMENT_CHALLENGE_SECRET: 'prod-enrollment-secret-key-with-32-plus-chars',
      AUTH_JWT_SIGNING_ALG: 'EdDSA',
      AUTH_JWT_ISSUER: 'bluebank-core-banking',
      AUTH_JWT_AUDIENCE: 'bluebank-customer-api',
      AUTH_JWT_ACTIVE_KID: 'prod-key-2026-01',
      AUTH_JWT_PRIVATE_KEY_PEM: privateKey.trim(),
      AUTH_JWT_VERIFICATION_KEYS: [],
      AUTH_ACCESS_TTL_SECONDS: 300,
      AUTH_REFRESH_TTL_SECONDS: 604_800,
      AUTH_PASSWORD_PEPPER: 'prod-auth-password-pepper-32-plus-chars!',
      AUTH_OTP_SECRET: 'prod-auth-otp-secret-key-with-32-plus-chars',
      AUTH_COOKIE_NAME: 'bb_rt',
      AUTH_COOKIE_SECURE: true,
      AUTH_WEBAUTHN_RP_ID: 'app.bluebank.local',
      AUTH_WEBAUTHN_RP_NAME: 'BlueBank',
      AUTH_WEBAUTHN_RP_ORIGINS: ['https://app.bluebank.local'],
      AUTH_STEP_UP_TOKEN_TTL_SECONDS: 60,
      AUTH_COOLING_OFF_TTL_SECONDS: 86_400,
      S3_ENDPOINT: undefined,
      S3_REGION: 'eu-central-1',
      S3_ACCESS_KEY_ID: 'prod-s3-access-key',
      S3_SECRET_ACCESS_KEY: 'prod-s3-secret-key',
      S3_BUCKET: 'bluebank-prod-enrollments',
      S3_FORCE_PATH_STYLE: false,
    });
  });

  it('uses explicit LOG_LEVEL when provided and rejects invalid LOG_LEVEL values', () => {
    // Arrange
    const { privateKey } = generateKeyPairSync('ed25519', {
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
      publicKeyEncoding: { type: 'spki', format: 'pem' },
    });
    const validDevOverride = { NODE_ENV: 'development', LOG_LEVEL: 'warn' };
    const validProdOverride = {
      NODE_ENV: 'production',
      CLIENT_URL: 'https://app.bluebank.local',
      CORS_ORIGINS: 'https://app.bluebank.local',
      DATABASE_URL: 'postgresql://prod_user:secret@db.bluebank.internal:5432/core_banking',
      ENROLLMENT_CHALLENGE_SECRET: 'prod-enrollment-secret-key-with-32-plus-chars',
      AUTH_JWT_ACTIVE_KID: 'prod-key-2026-01',
      AUTH_JWT_PRIVATE_KEY_PEM: privateKey,
      AUTH_PASSWORD_PEPPER: 'prod-auth-password-pepper-32-plus-chars!',
      AUTH_OTP_SECRET: 'prod-auth-otp-secret-key-with-32-plus-chars',
      S3_ACCESS_KEY_ID: 'prod-s3-access-key',
      S3_SECRET_ACCESS_KEY: 'prod-s3-secret-key',
      S3_BUCKET: 'bluebank-prod-enrollments',
      LOG_LEVEL: 'debug',
    };
    const invalidLogLevel = { LOG_LEVEL: 'verbose' };
    let caughtError: unknown;

    // Act
    const devParsed = validateEnv(validDevOverride);
    const prodParsed = validateEnv(validProdOverride);
    try {
      validateEnv(invalidLogLevel);
    } catch (error) {
      caughtError = error;
    }

    // Assert
    assert.equal(devParsed.LOG_LEVEL, 'warn');
    assert.equal(prodParsed.LOG_LEVEL, 'debug');
    assert.ok(caughtError instanceof Error);
    assert.match(caughtError.message, /- LOG_LEVEL:/);
  });

  it('parses string "false" for TRUST_PROXY as boolean false and normalizes named ranges case-insensitively', () => {
    // Arrange
    const rawFalseEnv = { TRUST_PROXY: 'false' };
    const rawNamedEnv = { TRUST_PROXY: 'LOOPBACK, UniqueLocal' };

    // Act
    const parsedFalse = validateEnv(rawFalseEnv);
    const parsedNamed = validateEnv(rawNamedEnv);

    // Assert
    assert.equal(parsedFalse.TRUST_PROXY, false);
    assert.equal(parsedNamed.TRUST_PROXY, 'loopback, uniquelocal');
  });

  it('fails when CORS_ORIGINS is empty in production or contains invalid URLs', () => {
    // Arrange
    const emptyProdEnv = { NODE_ENV: 'production', CORS_ORIGINS: '' };
    const invalidOriginEnv = {
      NODE_ENV: 'development',
      CORS_ORIGINS: 'http://localhost:3000, not-a-url',
    };
    let emptyProdError: unknown;
    let invalidOriginError: unknown;

    // Act
    try {
      validateEnv(emptyProdEnv);
    } catch (error) {
      emptyProdError = error;
    }

    try {
      validateEnv(invalidOriginEnv);
    } catch (error) {
      invalidOriginError = error;
    }

    // Assert
    assert.ok(emptyProdError instanceof Error);
    assert.match(emptyProdError.message, /- CORS_ORIGINS:/);
    assert.ok(invalidOriginError instanceof Error);
    assert.match(invalidOriginError.message, /- CORS_ORIGINS:/);
  });

  it('fails with a clear message when TRUST_PROXY is true, numeric, or invalid, or BODY_LIMIT is invalid', () => {
    // Arrange
    const rawEnv = { TRUST_PROXY: 'yes', BODY_LIMIT: '0' };
    const trueEnv = { TRUST_PROXY: 'true' };
    const numericEnv = { TRUST_PROXY: '1' };
    const numericLiteralEnv = { TRUST_PROXY: 1 };
    let caughtError: unknown;
    let trueError: unknown;
    let numericError: unknown;
    let numericLiteralError: unknown;

    // Act
    try {
      validateEnv(rawEnv);
    } catch (error) {
      caughtError = error;
    }
    try {
      validateEnv(trueEnv);
    } catch (error) {
      trueError = error;
    }
    try {
      validateEnv(numericEnv);
    } catch (error) {
      numericError = error;
    }
    try {
      validateEnv(numericLiteralEnv);
    } catch (error) {
      numericLiteralError = error;
    }

    // Assert
    assert.ok(caughtError instanceof Error);
    assert.match(caughtError.message, /- TRUST_PROXY:/);
    assert.match(caughtError.message, /- BODY_LIMIT:/);
    assert.ok(trueError instanceof Error);
    assert.match(trueError.message, /- TRUST_PROXY:/);
    assert.ok(numericError instanceof Error);
    assert.match(numericError.message, /- TRUST_PROXY:/);
    assert.ok(numericLiteralError instanceof Error);
    assert.match(numericLiteralError.message, /- TRUST_PROXY:/);
  });

  it('rejects non-positive or non-integer throttle configuration values', () => {
    // Arrange
    const invalidThrottleEnv = {
      THROTTLE_SHORT_TTL_SECONDS: '0',
      THROTTLE_SHORT_LIMIT: '-5',
      THROTTLE_SHORT_BLOCK_SECONDS: '',
      THROTTLE_LONG_TTL_MINUTES: '1.5',
      THROTTLE_LONG_LIMIT: 'abc',
      THROTTLE_LONG_BLOCK_SECONDS: '-1',
    };
    let caughtError: unknown;

    // Act
    try {
      validateEnv(invalidThrottleEnv);
    } catch (error) {
      caughtError = error;
    }

    // Assert
    assert.ok(caughtError instanceof Error);
    assert.match(caughtError.message, /- THROTTLE_SHORT_TTL_SECONDS:/);
    assert.match(caughtError.message, /- THROTTLE_SHORT_LIMIT:/);
    assert.match(caughtError.message, /- THROTTLE_SHORT_BLOCK_SECONDS:/);
    assert.match(caughtError.message, /- THROTTLE_LONG_TTL_MINUTES:/);
    assert.match(caughtError.message, /- THROTTLE_LONG_LIMIT:/);
    assert.match(caughtError.message, /- THROTTLE_LONG_BLOCK_SECONDS:/);
  });

  it('fails with a clear message when PORT is invalid', () => {
    // Arrange
    const rawEnv = { PORT: 'not-a-port' };
    let caughtError: unknown;

    // Act
    try {
      validateEnv(rawEnv);
    } catch (error) {
      caughtError = error;
    }

    // Assert
    assert.ok(caughtError instanceof Error);
    assert.match(caughtError.message, /Invalid environment configuration:/);
    assert.match(caughtError.message, /- PORT:/);
    assert.match(caughtError.message, /expected number/);
  });

  it('fails when PORT is empty or out of valid TCP port range', () => {
    // Arrange
    const emptyPortEnv = { PORT: '' };
    const outOfRangePortEnv = { PORT: '70000' };
    let emptyPortError: unknown;
    let outOfRangeError: unknown;

    // Act
    try {
      validateEnv(emptyPortEnv);
    } catch (error) {
      emptyPortError = error;
    }

    try {
      validateEnv(outOfRangePortEnv);
    } catch (error) {
      outOfRangeError = error;
    }

    // Assert
    assert.ok(emptyPortError instanceof Error);
    assert.match(emptyPortError.message, /- PORT:/);
    assert.ok(outOfRangeError instanceof Error);
    assert.match(outOfRangeError.message, /- PORT:/);
  });

  it('lists every invalid variable in a readable list when multiple variables fail', () => {
    // Arrange
    const rawEnv = {
      NODE_ENV: 'staging',
      HOST: '   ',
      PORT: 'abc',
      CLIENT_URL: 'invalid-url',
      TRUST_PROXY: 'invalid-bool',
    };
    let caughtError: unknown;

    // Act
    try {
      validateEnv(rawEnv);
    } catch (error) {
      caughtError = error;
    }

    // Assert
    assert.ok(caughtError instanceof Error);
    assert.match(caughtError.message, /- NODE_ENV:/);
    assert.match(caughtError.message, /- HOST:/);
    assert.match(caughtError.message, /- PORT:/);
    assert.match(caughtError.message, /- CLIENT_URL:/);
    assert.match(caughtError.message, /- TRUST_PROXY:/);
  });

  it('resolves environment file paths in priority order and deduplicates identical directories', () => {
    // Arrange
    const dir = '/workspace/apps/core-banking';

    // Act
    const devPaths = getEnvFilePaths('development', dir, dir);
    const prodPaths = getEnvFilePaths('production', '/workspace', '/workspace/apps/core-banking');

    // Assert
    assert.deepEqual(devPaths, [
      join(dir, '.env.development.local'),
      join(dir, '.env.local'),
      join(dir, '.env.development'),
      join(dir, '.env'),
    ]);
    assert.deepEqual(prodPaths, [
      '/workspace/apps/core-banking/.env.production.local',
      '/workspace/.env.production.local',
      '/workspace/apps/core-banking/.env.local',
      '/workspace/.env.local',
      '/workspace/apps/core-banking/.env.production',
      '/workspace/.env.production',
      '/workspace/apps/core-banking/.env',
      '/workspace/.env',
    ]);
  });

  it('loads environment-specific files such as .env.development over .env', async () => {
    // Arrange
    const dir = mkdtempSync(join(tmpdir(), 'core-banking-multi-env-'));
    tempDirs.push(dir);
    writeFileSync(join(dir, '.env'), 'PORT=4000\nHOST=0.0.0.0\n', 'utf8');
    writeFileSync(join(dir, '.env.development'), 'PORT=6000\n', 'utf8');

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          override: true,
          envFilePath: getEnvFilePaths('development', dir, dir),
          validate: validateEnv,
        }),
      ],
      providers: [AppConfigService],
    }).compile();
    const appConfig = moduleRef.get(AppConfigService);

    // Act
    const port: number = appConfig.get('PORT');
    const host: string = appConfig.get('HOST');

    // Assert
    assert.equal(port, 6000);
    assert.equal(typeof port, 'number');
    assert.equal(host, '0.0.0.0');

    await moduleRef.close();
  });

  it('gives .env.<mode>.local highest file precedence over .env.<mode>', async () => {
    // Arrange
    const dir = mkdtempSync(join(tmpdir(), 'core-banking-local-env-'));
    tempDirs.push(dir);
    writeFileSync(join(dir, '.env.development'), 'PORT=6000\n', 'utf8');
    writeFileSync(join(dir, '.env.development.local'), 'PORT=7000\n', 'utf8');

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          override: true,
          envFilePath: getEnvFilePaths('development', dir, dir),
          validate: validateEnv,
        }),
      ],
      providers: [AppConfigService],
    }).compile();
    const appConfig = moduleRef.get(AppConfigService);

    // Act
    const port: number = appConfig.get('PORT');

    // Assert
    assert.equal(port, 7000);

    await moduleRef.close();
  });

  it('exposes global typed config values via AppConfigModule and ConfigService', async () => {
    // Arrange
    const moduleRef = await Test.createTestingModule({
      imports: [AppConfigModule, ConsumerModule],
    }).compile();
    const consumer = moduleRef.get(ConsumerService);

    // Act
    const port: number = consumer.appConfig.get('PORT');
    const host: string = consumer.appConfig.get('HOST');
    const nodeEnv: 'development' | 'production' = consumer.appConfig.get('NODE_ENV');
    const corsOrigins: string[] = consumer.appConfig.get('CORS_ORIGINS');
    const trustProxy: false | string = consumer.appConfig.get('TRUST_PROXY');
    const inferredPort: number = consumer.configService.get('PORT', {
      infer: true,
    });

    // Assert
    assert.equal(typeof port, 'number');
    assert.ok(port >= 1 && port <= 65535);
    assert.ok(host.length > 0);
    assert.ok(nodeEnv === 'development' || nodeEnv === 'production');
    assert.ok(Array.isArray(corsOrigins));
    assert.ok(trustProxy === false || typeof trustProxy === 'string');
    assert.equal(inferredPort, port);

    await moduleRef.close();
  });

  it('refuses to start ConfigModule when PORT is invalid in env file', async () => {
    // Arrange
    const dir = mkdtempSync(join(tmpdir(), 'core-banking-env-'));
    tempDirs.push(dir);
    const envPath = join(dir, '.env');
    writeFileSync(envPath, 'PORT=invalid-port\nNODE_ENV=staging\n', 'utf8');
    let caughtError: unknown;

    // Act
    try {
      await Test.createTestingModule({
        imports: [
          ConfigModule.forRoot({
            isGlobal: true,
            override: true,
            envFilePath: envPath,
            validate: validateEnv,
          }),
        ],
      }).compile();
    } catch (error) {
      caughtError = error;
    }

    // Assert
    assert.ok(caughtError instanceof Error);
    assert.match(caughtError.message, /- NODE_ENV:/);
    assert.match(caughtError.message, /- PORT:/);
  });

  it('normalizes empty REDIS_PASSWORD to undefined and rejects invalid REDIS_PORT or negative REDIS_DB', () => {
    // Arrange
    const emptyPasswordEnv = { REDIS_PASSWORD: '   ', REDIS_KEY_PREFIX: '' };
    const invalidRedisEnv = { REDIS_HOST: '   ', REDIS_PORT: '70000', REDIS_DB: '-1' };
    let caughtError: unknown;

    // Act
    const parsed = validateEnv(emptyPasswordEnv);
    try {
      validateEnv(invalidRedisEnv);
    } catch (error) {
      caughtError = error;
    }

    // Assert
    assert.equal(parsed.REDIS_PASSWORD, undefined);
    assert.equal(parsed.REDIS_KEY_PREFIX, '');
    assert.ok(caughtError instanceof Error);
    assert.match(caughtError.message, /- REDIS_HOST:/);
    assert.match(caughtError.message, /- REDIS_PORT:/);
    assert.match(caughtError.message, /- REDIS_DB:/);
  });

  it('requires ENROLLMENT_CHALLENGE_SECRET in production and rejects secrets shorter than 32 characters', () => {
    // Arrange
    const missingProdSecret = {
      NODE_ENV: 'production',
      CORS_ORIGINS: 'https://app.bluebank.local',
    };
    const shortDevSecret = {
      NODE_ENV: 'development',
      ENROLLMENT_CHALLENGE_SECRET: 'too-short',
    };
    let missingProdError: unknown;
    let shortDevError: unknown;

    // Act
    try {
      validateEnv(missingProdSecret);
    } catch (error) {
      missingProdError = error;
    }

    try {
      validateEnv(shortDevSecret);
    } catch (error) {
      shortDevError = error;
    }

    // Assert
    assert.ok(missingProdError instanceof Error);
    assert.match(missingProdError.message, /- ENROLLMENT_CHALLENGE_SECRET:/);
    assert.ok(shortDevError instanceof Error);
    assert.match(shortDevError.message, /- ENROLLMENT_CHALLENGE_SECRET:/);
  });

  it('requires DATABASE_URL in production and rejects invalid schemes, malformed URLs, or missing database names', () => {
    // Arrange
    const missingProdDatabase = {
      NODE_ENV: 'production',
      CORS_ORIGINS: 'https://app.bluebank.local',
      ENROLLMENT_CHALLENGE_SECRET: 'prod-enrollment-secret-key-with-32-plus-chars',
    };
    const invalidUrl = { DATABASE_URL: 'not-a-valid-url' };
    const wrongScheme = { DATABASE_URL: 'http://localhost:5432/bluebank' };
    const missingDbName = { DATABASE_URL: 'postgresql://bluebank:bluebank@localhost:5432/' };
    let missingProdError: unknown;
    let invalidUrlError: unknown;
    let wrongSchemeError: unknown;
    let missingDbNameError: unknown;

    // Act
    try {
      validateEnv(missingProdDatabase);
    } catch (error) {
      missingProdError = error;
    }
    try {
      validateEnv(invalidUrl);
    } catch (error) {
      invalidUrlError = error;
    }
    try {
      validateEnv(wrongScheme);
    } catch (error) {
      wrongSchemeError = error;
    }
    try {
      validateEnv(missingDbName);
    } catch (error) {
      missingDbNameError = error;
    }

    // Assert
    assert.ok(missingProdError instanceof Error);
    assert.match(missingProdError.message, /- DATABASE_URL:/);
    assert.ok(invalidUrlError instanceof Error);
    assert.match(invalidUrlError.message, /- DATABASE_URL:/);
    assert.ok(wrongSchemeError instanceof Error);
    assert.match(wrongSchemeError.message, /- DATABASE_URL:/);
    assert.ok(missingDbNameError instanceof Error);
    assert.match(missingDbNameError.message, /- DATABASE_URL:/);
  });

  it('loads and validates env files in precedence order via loadEnv', () => {
    // Arrange
    const dir = mkdtempSync(join(tmpdir(), 'core-banking-load-env-'));
    tempDirs.push(dir);
    writeFileSync(
      join(dir, '.env'),
      'DATABASE_URL=postgresql://u:p@localhost:5432/base_db\nPORT=4001\n',
      'utf8',
    );
    writeFileSync(
      join(dir, '.env.development'),
      'DATABASE_URL=postgresql://u:p@localhost:5432/dev_db\n',
      'utf8',
    );

    // Act
    const loaded = loadEnv('development', dir, dir, {});

    // Assert
    assert.equal(loaded.DATABASE_URL, 'postgresql://u:p@localhost:5432/dev_db');
    assert.equal(loaded.PORT, 4001);
  });

  it('rejects insecure or missing Auth JWT, cookie, pepper, and WebAuthn settings in production', () => {
    // Arrange
    const { privateKey: ecPrivateKey } = generateKeyPairSync('ec', {
      namedCurve: 'prime256v1',
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
      publicKeyEncoding: { type: 'spki', format: 'pem' },
    });
    const badProdEnv = {
      NODE_ENV: 'production',
      CORS_ORIGINS: 'https://app.bluebank.local',
      DATABASE_URL: 'postgresql://prod:secret@db.internal:5432/bluebank',
      ENROLLMENT_CHALLENGE_SECRET: 'prod-enrollment-secret-key-with-32-plus-chars',
      AUTH_JWT_SIGNING_ALG: 'EdDSA',
      AUTH_JWT_PRIVATE_KEY_PEM: ecPrivateKey,
      AUTH_COOKIE_SECURE: 'false',
      AUTH_WEBAUTHN_RP_ORIGINS: 'http://localhost:3000',
    };
    let caughtError: unknown;

    // Act
    try {
      validateEnv(badProdEnv);
    } catch (error) {
      caughtError = error;
    }

    // Assert
    assert.ok(caughtError instanceof Error);
    assert.match(caughtError.message, /- AUTH_JWT_ACTIVE_KID:/);
    assert.match(caughtError.message, /- AUTH_JWT_PRIVATE_KEY_PEM:/);
    assert.match(caughtError.message, /- AUTH_PASSWORD_PEPPER:/);
    assert.match(caughtError.message, /- AUTH_OTP_SECRET:/);
    assert.match(caughtError.message, /- AUTH_COOKIE_SECURE:/);
    assert.match(caughtError.message, /- AUTH_WEBAUTHN_RP_ORIGINS:/);
  });

  it('requires S3 credentials and bucket in production and rejects invalid S3_ENDPOINT or S3_FORCE_PATH_STYLE', () => {
    // Arrange
    const missingProdS3Env = {
      NODE_ENV: 'production',
      CORS_ORIGINS: 'https://app.bluebank.local',
      DATABASE_URL: 'postgresql://prod:secret@db.internal:5432/bluebank',
      ENROLLMENT_CHALLENGE_SECRET: 'prod-enrollment-secret-key-with-32-plus-chars',
    };
    const invalidS3FieldsEnv = {
      S3_ENDPOINT: 'ftp://silo.local:9000',
      S3_FORCE_PATH_STYLE: 'maybe',
    };
    let missingProdError: unknown;
    let invalidFieldsError: unknown;

    // Act
    try {
      validateEnv(missingProdS3Env);
    } catch (error) {
      missingProdError = error;
    }

    try {
      validateEnv(invalidS3FieldsEnv);
    } catch (error) {
      invalidFieldsError = error;
    }

    // Assert
    assert.ok(missingProdError instanceof Error);
    assert.match(missingProdError.message, /- S3_ACCESS_KEY_ID:/);
    assert.match(missingProdError.message, /- S3_SECRET_ACCESS_KEY:/);
    assert.match(missingProdError.message, /- S3_BUCKET:/);

    assert.ok(invalidFieldsError instanceof Error);
    assert.match(invalidFieldsError.message, /- S3_ENDPOINT:/);
    assert.match(invalidFieldsError.message, /- S3_FORCE_PATH_STYLE:/);
  });
});
