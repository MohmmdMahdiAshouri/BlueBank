import { after, afterEach, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import * as http from 'node:http';
import {
  AbortMultipartUploadCommand,
  DeleteObjectsCommand,
  ListMultipartUploadsCommand,
  ListObjectsV2Command,
  type S3Client,
} from '@aws-sdk/client-s3';
import fastifyMultipart from '@fastify/multipart';
import { UniqueConstraintViolationException } from '@mikro-orm/core';
import { EntityManager, MikroORM } from '@mikro-orm/postgresql';
import { Logger as NestLogger, RequestMethod, VersioningType } from '@nestjs/common';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import Redis from 'ioredis';
import { Logger } from 'nestjs-pino';
import { AppModule } from '../../src/app.module';
import { verifyPassword } from '../../src/common/crypto/argon2id.crypto';
import { REDIS_CLIENT } from '../../src/common/redis/redis.constants';
import type {
  ApiErrorResponse,
  ApiSuccessResponse,
} from '../../src/common/result/api-result.types';
import { S3_CLIENT } from '../../src/common/storage/storage.constants';
import { StorageService } from '../../src/common/storage/services/storage.service';
import { AppConfigService } from '../../src/config/app-config.service';
import { validateEnv, type Env } from '../../src/config/env.config';
import {
  buildEnrollmentChallengeCooldownKey,
  buildEnrollmentChallengeHourlyKey,
  buildEnrollmentChallengeKey,
  buildEnrollmentVerifyHourlyKey,
  buildEnrollmentVerifyMissingKey,
  hashEnrollmentOtp,
} from '../../src/modules/enrollments/crypto/enrollment-challenge.crypto';
import { Enrollment } from '../../src/modules/enrollments/entities/enrollment.entity';
import {
  EnrollmentStatus,
  EnrollmentStep,
} from '../../src/modules/enrollments/entities/enrollment.enums';
import { Occupation } from '../../src/modules/enrollments/entities/occupation.entity';
import type { EnrollmentOccupationItemDto } from '../../src/modules/enrollments/schemas/enrollment-occupation.schema';
import type { EnrollmentStateResponseDto } from '../../src/modules/enrollments/schemas/enrollment-state.schema';

const TEST_CHALLENGE_SECRET = 'bluebank-edge-audit-challenge-secret-32chars';
const TEST_PASSWORD_PEPPER = 'bluebank-edge-audit-password-pepper-32chars';
const TEST_REDIS_PREFIX = `bluebank:edge-audit:${Date.now()}:`;

const AUDIT_PHONE_POOL = new Set<string>();
const AUDIT_REDIS_KEYS = new Set<string>();
let phoneCounter = 0;

function nextPhone(): string {
  phoneCounter += 1;
  const suffix = String(phoneCounter).padStart(7, '0');
  const phone = `0998${suffix}`;
  AUDIT_PHONE_POOL.add(phone);
  return phone;
}

const VALID_NATIONAL_CODES = [
  '0013520849',
  '0499370899',
  '0076229645',
  '0010350829',
  '0064839481',
  '0051681834',
  '0079028748',
  '0451378596',
  '0081456723',
  '0371234561',
];

function computeValidNationalCode(firstNine: string): string {
  let sum = 0;
  for (let i = 0; i < 9; i += 1) {
    sum += Number(firstNine[i]) * (10 - i);
  }
  const rem = sum % 11;
  const check = rem < 2 ? rem : 11 - rem;
  return `${firstNine}${check}`;
}

let ncCounter = 500_000_000;
function nextNationalCode(): string {
  ncCounter += 1;
  return computeValidNationalCode(String(ncCounter).padStart(9, '0'));
}

let userCounter = 0;
function nextUsername(prefix = 'audit_user'): string {
  userCounter += 1;
  return `${prefix}_${userCounter}`;
}

let ipCounter = 1;
function nextIp(): string {
  ipCounter += 1;
  const c = Math.floor(ipCounter / 250) % 250;
  const d = (ipCounter % 250) + 1;
  return `198.51.${c}.${d}`;
}

function buildConfig(overrides: Partial<Env> = {}): {
  get: <K extends keyof Env>(key: K) => Env[K];
} {
  const base: Env = {
    ...validateEnv({}),
    NODE_ENV: 'development',
    HOST: '127.0.0.1',
    PORT: 4000,
    CLIENT_URL: 'http://localhost:3000',
    PANEL_URL: 'http://localhost:3001',
    CORS_ORIGINS: ['http://localhost:3000'],
    TRUST_PROXY: false,
    BODY_LIMIT: 1024 * 1024,
    LOG_LEVEL: 'silent',
    REDIS_KEY_PREFIX: TEST_REDIS_PREFIX,
    THROTTLE_SHORT_TTL_SECONDS: 1,
    THROTTLE_SHORT_LIMIT: 10,
    THROTTLE_SHORT_BLOCK_SECONDS: 300,
    THROTTLE_LONG_TTL_MINUTES: 1,
    THROTTLE_LONG_LIMIT: 100,
    THROTTLE_LONG_BLOCK_SECONDS: 3600,
    ENROLLMENT_CHALLENGE_SECRET: TEST_CHALLENGE_SECRET,
    AUTH_PASSWORD_PEPPER: TEST_PASSWORD_PEPPER,
    ...overrides,
  };

  return {
    get: <K extends keyof Env>(key: K): Env[K] => base[key],
  };
}

function buildMp4Sample(sizeBytes = 64): Buffer {
  const buf = Buffer.alloc(Math.max(sizeBytes, 24), 0xaa);
  Buffer.from([
    0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0x00, 0x00, 0x02, 0x00,
    0x69, 0x73, 0x6f, 0x6d, 0x69, 0x73, 0x6f, 0x32,
  ]).copy(buf, 0);
  return buf;
}

function buildMultipartBody(options: {
  boundary: string;
  parts: Array<
    | {
        kind: 'file';
        fieldName: string;
        fileName: string;
        contentType: string;
        data: Buffer;
      }
    | {
        kind: 'field';
        fieldName: string;
        value: string;
      }
  >;
}): Buffer {
  const chunks: Buffer[] = [];
  for (const part of options.parts) {
    if (part.kind === 'file') {
      chunks.push(
        Buffer.from(
          `--${options.boundary}\r\nContent-Disposition: form-data; name="${part.fieldName}"; filename="${part.fileName}"\r\nContent-Type: ${part.contentType}\r\n\r\n`,
          'utf8',
        ),
      );
      chunks.push(part.data);
      chunks.push(Buffer.from('\r\n', 'utf8'));
    } else {
      chunks.push(
        Buffer.from(
          `--${options.boundary}\r\nContent-Disposition: form-data; name="${part.fieldName}"\r\n\r\n${part.value}\r\n`,
          'utf8',
        ),
      );
    }
  }
  chunks.push(Buffer.from(`--${options.boundary}--\r\n`, 'utf8'));
  return Buffer.concat(chunks);
}

async function listSiloKeysForPrefix(
  s3Client: S3Client,
  bucket: string,
  prefix: string,
): Promise<string[]> {
  const response = await s3Client.send(
    new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix }),
  );
  return (response.Contents ?? [])
    .map((item) => item.Key)
    .filter((key): key is string => typeof key === 'string');
}

async function listSiloMultipartUploads(
  s3Client: S3Client,
  bucket: string,
  prefix: string,
): Promise<Array<{ Key?: string; UploadId?: string }>> {
  const response = await s3Client.send(
    new ListMultipartUploadsCommand({ Bucket: bucket, Prefix: prefix }),
  );
  return response.Uploads ?? [];
}

async function cleanupSiloPrefix(
  s3Client: S3Client,
  bucket: string,
  prefix: string,
): Promise<void> {
  const keys = await listSiloKeysForPrefix(s3Client, bucket, prefix);
  if (keys.length > 0) {
    await s3Client.send(
      new DeleteObjectsCommand({
        Bucket: bucket,
        Delete: { Objects: keys.map((Key) => ({ Key })) },
      }),
    );
  }

  const uploads = await listSiloMultipartUploads(s3Client, bucket, prefix);
  for (const upload of uploads) {
    if (upload.Key && upload.UploadId) {
      await s3Client.send(
        new AbortMultipartUploadCommand({
          Bucket: bucket,
          Key: upload.Key,
          UploadId: upload.UploadId,
        }),
      );
    }
  }
}

interface AuditAppOptions {
  configOverrides?: Partial<Env>;
  redisClientOverride?: Redis;
  storageServiceOverride?: Partial<StorageService>;
  entityManagerOverride?: Record<string, unknown>;
}

async function createAuditApp(options: AuditAppOptions = {}): Promise<NestFastifyApplication> {
  const mockConfig = buildConfig(options.configOverrides);
  const builder = Test.createTestingModule({
    imports: [AppModule],
  })
    .overrideProvider(AppConfigService)
    .useValue(mockConfig);

  if (options.redisClientOverride) {
    builder.overrideProvider(REDIS_CLIENT).useValue(options.redisClientOverride);
  }

  if (options.storageServiceOverride) {
    builder.overrideProvider(StorageService).useValue(options.storageServiceOverride);
  }

  if (options.entityManagerOverride) {
    builder.overrideProvider(EntityManager).useValue(options.entityManagerOverride);
  }

  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication<NestFastifyApplication>(
    new FastifyAdapter({ logger: false, bodyLimit: mockConfig.get('BODY_LIMIT') }),
    { bufferLogs: true },
  );

  await app.register(fastifyMultipart, {
    throwFileSizeLimit: true,
    limits: {
      files: 1,
      fields: 0,
      fileSize: 20 * 1024 * 1024,
    },
  });
  app.useLogger(app.get(Logger));
  app.setGlobalPrefix('api', {
    exclude: [{ path: 'health', method: RequestMethod.GET }],
  });
  app.enableVersioning({
    type: VersioningType.URI,
    defaultVersion: '1',
  });

  await app.init();
  await app.getHttpAdapter().getInstance().ready();

  return app;
}

async function flushAuditRedisKeys(redis: Redis): Promise<void> {
  const match = `${TEST_REDIS_PREFIX}*`;
  const stream = redis.scanStream({ match, count: 200 });
  for await (const keys of stream as AsyncIterable<string[]>) {
    if (keys.length === 0) {
      continue;
    }
    const stripped = keys.map((key) =>
      key.startsWith(TEST_REDIS_PREFIX) ? key.slice(TEST_REDIS_PREFIX.length) : key,
    );
    await redis.unlink(...stripped);
  }
}

function assertErrorEnvelope(
  response: { statusCode: number; body: string },
  expectedStatus: number,
  expectedCode?: string,
): ApiErrorResponse {
  assert.equal(response.statusCode, expectedStatus);
  const parsed = JSON.parse(response.body) as ApiErrorResponse;
  assert.equal(parsed.success, false);
  assert.equal(parsed.statusCode, expectedStatus);
  assert.equal(parsed.data, null);
  assert.equal(typeof parsed.message, 'string');
  assert.ok(parsed.message.length > 0);
  assert.equal(typeof parsed.error?.code, 'string');
  assert.equal(typeof parsed.path, 'string');
  assert.ok(!Number.isNaN(Date.parse(parsed.timestamp)));
  if (expectedCode) {
    assert.equal(parsed.error.code, expectedCode);
  }

  assert.doesNotMatch(response.body, /\n\s+at\s+/);
  assert.doesNotMatch(response.body, /\b(select|insert|update|delete)\s+.*\bfrom\b/i);
  assert.doesNotMatch(response.body, /\/home\/|\/app\/|dist\/src|node_modules/i);
  assert.doesNotMatch(response.body, new RegExp(TEST_CHALLENGE_SECRET));
  assert.doesNotMatch(response.body, new RegExp(TEST_PASSWORD_PEPPER));

  return parsed;
}

async function seedChallengeAndVerify(
  app: NestFastifyApplication,
  phone: string,
  otp = '654321',
): Promise<EnrollmentStateResponseDto> {
  const redis = app.get<Redis>(REDIS_CLIENT);
  const key = buildEnrollmentChallengeKey(phone, TEST_CHALLENGE_SECRET);
  AUDIT_REDIS_KEYS.add(key);
  const hash = await hashEnrollmentOtp(otp, key, TEST_CHALLENGE_SECRET);
  await redis.set(key, hash, 'EX', 120);

  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/enrollments/verify',
    remoteAddress: nextIp(),
    payload: { phoneNumber: phone, otp },
  });
  assert.equal(res.statusCode, 200);
  return res.json<ApiSuccessResponse<EnrollmentStateResponseDto>>().data;
}

async function advanceEnrollmentToStep(
  app: NestFastifyApplication,
  publicId: string,
  step: EnrollmentStep,
  status: EnrollmentStatus = EnrollmentStatus.IN_PROGRESS,
): Promise<void> {
  const orm = app.get(MikroORM);
  const em = orm.em.fork();
  const enrollment = await em.findOneOrFail(Enrollment, { publicId });
  enrollment.status = status;
  enrollment.currentStep = step;
  await em.flush();
}

describe('Enrollments Module — 8-Category Adversarial Edge-Case Audit', () => {
  const apps: NestFastifyApplication[] = [];
  const siloPrefixesToClean: string[] = [];
  const createdOccupationCodes: string[] = [];
  let baselineResources: string[] = [];

  beforeEach(() => {
    if (baselineResources.length === 0) {
      baselineResources = process.getActiveResourcesInfo();
    }
  });

  afterEach(async () => {
    while (apps.length > 0) {
      const app = apps.pop();
      if (!app) {
        continue;
      }

      try {
        const s3Client = app.get<S3Client>(S3_CLIENT);
        const bucket = app.get(AppConfigService).get('S3_BUCKET');
        for (const prefix of siloPrefixesToClean) {
          await cleanupSiloPrefix(s3Client, bucket, prefix);
        }
        siloPrefixesToClean.length = 0;

        const redis = app.get<Redis>(REDIS_CLIENT);
        if (redis.status === 'ready') {
          await flushAuditRedisKeys(redis);
        }

        const orm = app.get(MikroORM);
        if (await orm.isConnected()) {
          const em = orm.em.fork();
          if (AUDIT_PHONE_POOL.size > 0) {
            await em.nativeDelete(Enrollment, {
              phoneNumber: { $in: [...AUDIT_PHONE_POOL] },
            });
          }
          if (createdOccupationCodes.length > 0) {
            await em.nativeDelete(Occupation, {
              code: { $in: createdOccupationCodes },
            });
            createdOccupationCodes.length = 0;
          }
        }
      } finally {
        await app.close();
      }
    }
  });

  after(() => {
    const remaining = process.getActiveResourcesInfo();
    // Captured in Cat 6 test explicitly as well
    void remaining;
  });

  // ---------------------------------------------------------------------------
  // Category 1: Concurrency & State
  // ---------------------------------------------------------------------------
  describe('1. Concurrency & State', () => {
    it('1.1 rejects concurrent duplicate POST /challenge calls atomically in real Redis (1x200, 5x429)', async () => {
      // Arrange
      const app = await createAuditApp();
      apps.push(app);
      const phone = nextPhone();
      const variants = [
        phone,
        `+98${phone.slice(1)}`,
        `0098${phone.slice(1)}`,
        `98 ${phone.slice(1, 4)} ${phone.slice(4)}`,
        phone.replace(/\d/g, (d) => String.fromCharCode(0x06f0 + Number(d))),
        phone.replace(/\d/g, (d) => String.fromCharCode(0x0660 + Number(d))),
      ];

      // Act
      const responses = await Promise.all(
        variants.map((phoneNumber) =>
          app.inject({
            method: 'POST',
            url: '/api/v1/enrollments/challenge',
            remoteAddress: nextIp(),
            payload: { phoneNumber },
          }),
        ),
      );

      // Assert
      const okResponses = responses.filter((r) => r.statusCode === 200);
      const limitedResponses = responses.filter((r) => r.statusCode === 429);
      assert.equal(okResponses.length, 1);
      assert.equal(limitedResponses.length, 5);
      for (const limited of limitedResponses) {
        assertErrorEnvelope(limited, 429, 'CHALLENGE_COOLDOWN_ACTIVE');
      }
    });

    it('1.2 allows exactly one concurrent POST /verify with the valid OTP in real Redis + Postgres', async () => {
      // Arrange
      const app = await createAuditApp();
      apps.push(app);
      const redis = app.get<Redis>(REDIS_CLIENT);
      const phone = nextPhone();
      const key = buildEnrollmentChallengeKey(phone, TEST_CHALLENGE_SECRET);
      await redis.set(
        key,
        await hashEnrollmentOtp('445566', key, TEST_CHALLENGE_SECRET),
        'EX',
        120,
      );

      // Act
      const responses = await Promise.all(
        Array.from({ length: 6 }, () =>
          app.inject({
            method: 'POST',
            url: '/api/v1/enrollments/verify',
            remoteAddress: nextIp(),
            payload: { phoneNumber: phone, otp: '445566' },
          }),
        ),
      );

      // Assert
      const ok = responses.filter((r) => r.statusCode === 200);
      const failed = responses.filter((r) => r.statusCode !== 200);
      assert.equal(ok.length, 1);
      assert.equal(failed.length, 5);
      for (const res of failed) {
        assert.ok(res.statusCode === 422 || res.statusCode === 429);
        if (res.statusCode === 422) {
          assertErrorEnvelope(res, 422, 'INVALID_OR_EXPIRED_OTP');
        } else {
          assertErrorEnvelope(res, 429, 'OTP_VERIFY_ATTEMPTS_EXCEEDED');
        }
      }
      const verifyHourlyKey = buildEnrollmentVerifyHourlyKey(phone, TEST_CHALLENGE_SECRET);
      assert.equal(await redis.zcard(verifyHourlyKey), 0);
      const orm = app.get(MikroORM);
      const rows = await orm.em.fork().find(Enrollment, { phoneNumber: phone });
      assert.equal(rows.length, 1);
    });

    it('1.3 allows only one winner when 6 enrollments concurrently claim the same nationalCode', async () => {
      // Arrange
      const app = await createAuditApp();
      apps.push(app);
      const enrollments = await Promise.all(
        Array.from({ length: 6 }, () => seedChallengeAndVerify(app, nextPhone())),
      );
      const sharedCode = nextNationalCode();

      // Act
      const responses = await Promise.all(
        enrollments.map((enrollment) =>
          app.inject({
            method: 'PUT',
            url: `/api/v1/enrollments/${enrollment.publicId}/national-code`,
            remoteAddress: nextIp(),
            payload: { nationalCode: sharedCode },
          }),
        ),
      );

      // Assert
      const ok = responses.filter((r) => r.statusCode === 200);
      const conflicts = responses.filter((r) => r.statusCode === 409);
      assert.equal(ok.length, 1);
      assert.equal(conflicts.length, 5);
      for (const res of conflicts) {
        assertErrorEnvelope(res, 409, 'NATIONAL_CODE_TAKEN');
      }
    });

    it('1.4 allows only one winner when 6 enrollments concurrently claim the same username with mixed casing', async () => {
      // Arrange
      const app = await createAuditApp();
      apps.push(app);
      const enrollments = await Promise.all(
        Array.from({ length: 6 }, () => seedChallengeAndVerify(app, nextPhone())),
      );
      for (const enrollment of enrollments) {
        await advanceEnrollmentToStep(app, enrollment.publicId, EnrollmentStep.USERNAME);
      }
      const baseUsername = nextUsername('race_user');
      const variants = [
        baseUsername,
        baseUsername.toUpperCase(),
        `  ${baseUsername}  `,
        baseUsername.replace('r', 'R'),
        baseUsername.replace('u', 'U'),
        baseUsername,
      ];

      // Act
      const responses = await Promise.all(
        enrollments.map((enrollment, idx) =>
          app.inject({
            method: 'PUT',
            url: `/api/v1/enrollments/${enrollment.publicId}/username`,
            remoteAddress: nextIp(),
            payload: { username: variants[idx] },
          }),
        ),
      );

      // Assert
      const ok = responses.filter((r) => r.statusCode === 200);
      const conflicts = responses.filter((r) => r.statusCode === 409);
      assert.equal(ok.length, 1);
      assert.equal(conflicts.length, 5);
      for (const res of conflicts) {
        assertErrorEnvelope(res, 409, 'USERNAME_TAKEN');
      }
    });

    it('1.5 serializes concurrent conflicting updates on the same enrollment via optimistic locking', async () => {
      // Arrange
      const app = await createAuditApp();
      apps.push(app);
      const { publicId } = await seedChallengeAndVerify(app, nextPhone());
      await advanceEnrollmentToStep(app, publicId, EnrollmentStep.FULL_NAME);

      // Act
      const responses = await Promise.all(
        Array.from({ length: 6 }, (_, i) =>
          app.inject({
            method: 'PUT',
            url: `/api/v1/enrollments/${publicId}/full-name`,
            remoteAddress: nextIp(),
            payload: { firstName: 'علی', lastName: `رضایی ${i === 0 ? 'الف' : 'ب'}` },
          }),
        ),
      );

      // Assert
      const ok = responses.filter((r) => r.statusCode === 200);
      const conflicts = responses.filter((r) => r.statusCode === 409);
      const other = responses.filter((r) => r.statusCode !== 200 && r.statusCode !== 409);
      assert.equal(
        other.length,
        0,
        `Unexpected statuses: ${other.map((r) => `${r.statusCode}:${r.body}`).join(', ')}`,
      );
      assert.ok(ok.length >= 1, 'Expected at least one winner');
      assert.ok(conflicts.length >= 1, 'Expected optimistic lock conflicts under concurrency');
      assert.equal(ok.length + conflicts.length, 6);
      for (const res of conflicts) {
        assertErrorEnvelope(res, 409, 'ENROLLMENT_CHANGED');
      }
    });

    it('1.6 handles concurrent reuse of a nationalCode held by an overdue un-swept enrollment without leaking misleading ENROLLMENT_CHANGED', async () => {
      // Arrange
      const app = await createAuditApp();
      apps.push(app);
      const orm = app.get(MikroORM);
      const sharedCode = nextNationalCode();

      const oldEnrollment = await seedChallengeAndVerify(app, nextPhone());
      const oldEm = orm.em.fork();
      const oldRow = await oldEm.findOneOrFail(Enrollment, { publicId: oldEnrollment.publicId });
      oldRow.nationalCode = sharedCode;
      oldRow.status = EnrollmentStatus.IN_PROGRESS;
      oldRow.currentStep = EnrollmentStep.FULL_NAME;
      oldRow.expiresAt = new Date(Date.now() - 10_000);
      await oldEm.flush();

      const challengerA = await seedChallengeAndVerify(app, nextPhone());
      const challengerB = await seedChallengeAndVerify(app, nextPhone());

      // Act
      const [resA, resB] = await Promise.all([
        app.inject({
          method: 'PUT',
          url: `/api/v1/enrollments/${challengerA.publicId}/national-code`,
          remoteAddress: nextIp(),
          payload: { nationalCode: sharedCode },
        }),
        app.inject({
          method: 'PUT',
          url: `/api/v1/enrollments/${challengerB.publicId}/national-code`,
          remoteAddress: nextIp(),
          payload: { nationalCode: sharedCode },
        }),
      ]);

      // Assert
      const statuses = [resA.statusCode, resB.statusCode].sort((a, b) => a - b);
      assert.deepEqual(statuses, [200, 409]);
      const loser = resA.statusCode === 409 ? resA : resB;
      // If loser flushed conflicting expired row concurrently, it should report NATIONAL_CODE_TAKEN, not ENROLLMENT_CHANGED
      assertErrorEnvelope(loser, 409, 'NATIONAL_CODE_TAKEN');
    });

    it('1.7 allows the 1 valid OTP among 4 concurrent wrong OTPs without exhausting the hourly verify limit', async () => {
      // Arrange
      const app = await createAuditApp();
      apps.push(app);
      const redis = app.get<Redis>(REDIS_CLIENT);
      const phone = nextPhone();
      const key = buildEnrollmentChallengeKey(phone, TEST_CHALLENGE_SECRET);
      await redis.set(
        key,
        await hashEnrollmentOtp('135790', key, TEST_CHALLENGE_SECRET),
        'EX',
        120,
      );

      // Act
      const payloads = [
        { phoneNumber: phone, otp: '000001' },
        { phoneNumber: phone, otp: '000002' },
        { phoneNumber: phone, otp: '135790' },
        { phoneNumber: phone, otp: '000003' },
        { phoneNumber: phone, otp: '000004' },
      ];
      const responses = await Promise.all(
        payloads.map((payload) =>
          app.inject({
            method: 'POST',
            url: '/api/v1/enrollments/verify',
            remoteAddress: nextIp(),
            payload,
          }),
        ),
      );

      // Assert
      const ok = responses.filter((r) => r.statusCode === 200);
      const invalid = responses.filter((r) => r.statusCode === 422);
      assert.equal(ok.length, 1);
      assert.equal(invalid.length, 4);
      const verifyHourlyKey = buildEnrollmentVerifyHourlyKey(phone, TEST_CHALLENGE_SECRET);
      const remainingFailures = await redis.zcard(verifyHourlyKey);
      assert.equal(remainingFailures, 4);
    });

    it('1.8 maps UniqueConstraintViolationException on enrollments_phone_number_active_unique during verify to 409 instead of 500', async () => {
      // Arrange
      const phone = nextPhone();
      const pgErr = new UniqueConstraintViolationException(
        new Error(
          'duplicate key value violates unique constraint "enrollments_phone_number_active_unique"',
        ),
      );
      Object.assign(pgErr, { constraint: 'enrollments_phone_number_active_unique' });

      const app = await createAuditApp({
        entityManagerOverride: {
          findOne: async () => null,
          create: (_cls: unknown, data: Record<string, unknown>) => data,
          flush: async () => {
            throw pgErr;
          },
        },
      });
      apps.push(app);
      const redis = app.get<Redis>(REDIS_CLIENT);
      const key = buildEnrollmentChallengeKey(phone, TEST_CHALLENGE_SECRET);
      await redis.set(
        key,
        await hashEnrollmentOtp('998877', key, TEST_CHALLENGE_SECRET),
        'EX',
        120,
      );

      // Act
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/enrollments/verify',
        remoteAddress: nextIp(),
        payload: { phoneNumber: phone, otp: '998877' },
      });

      // Assert
      assertErrorEnvelope(res, 409);
    });
  });

  // ---------------------------------------------------------------------------
  // Category 2: Network & Downstream Failures
  // ---------------------------------------------------------------------------
  describe('2. Network & Downstream Failures', () => {
    it('2.1 rolls back Redis cooldown and hourly quota reservation when challenge storage fails mid-operation', async () => {
      // Arrange
      const phone = nextPhone();
      const realRedis = new Redis({
        host: validateEnv({}).REDIS_HOST,
        port: validateEnv({}).REDIS_PORT,
        keyPrefix: TEST_REDIS_PREFIX,
      });
      let failNextSet = true;
      const proxyRedis = new Proxy(realRedis, {
        get(target, prop, receiver) {
          if (prop === 'set' && failNextSet) {
            return async () => {
              failNextSet = false;
              throw new Error('READONLY redis://secret-replica.internal:6379');
            };
          }
          const value = Reflect.get(target, prop, receiver);
          return typeof value === 'function' ? value.bind(target) : value;
        },
      });

      const app = await createAuditApp({ redisClientOverride: proxyRedis });
      apps.push(app);
      const cooldownKey = buildEnrollmentChallengeCooldownKey(phone, TEST_CHALLENGE_SECRET);
      const hourlyKey = buildEnrollmentChallengeHourlyKey(phone, TEST_CHALLENGE_SECRET);

      // Act
      const firstRes = await app.inject({
        method: 'POST',
        url: '/api/v1/enrollments/challenge',
        remoteAddress: nextIp(),
        payload: { phoneNumber: phone },
      });
      const cooldownAfterFail = await realRedis.get(cooldownKey);
      const hourlyCountAfterFail = await realRedis.zcard(hourlyKey);
      const retryRes = await app.inject({
        method: 'POST',
        url: '/api/v1/enrollments/challenge',
        remoteAddress: nextIp(),
        payload: { phoneNumber: phone },
      });

      // Assert
      assertErrorEnvelope(firstRes, 500, 'INTERNAL_ERROR');
      assert.doesNotMatch(firstRes.body, /secret-replica|READONLY/i);
      assert.equal(cooldownAfterFail, null);
      assert.equal(hourlyCountAfterFail, 0);
      assert.equal(retryRes.statusCode, 200);
    });

    it('2.2 preserves or avoids losing a consumed OTP when PostgreSQL fails mid-verify', async () => {
      // Arrange
      const phone = nextPhone();
      const app = await createAuditApp({
        entityManagerOverride: {
          findOne: async () => {
            throw new Error('connect ECONNREFUSED 10.0.0.99:5432 SELECT * FROM enrollments');
          },
          create: (_cls: unknown, data: Record<string, unknown>) => data,
          flush: async () => undefined,
        },
      });
      apps.push(app);
      const redis = app.get<Redis>(REDIS_CLIENT);
      const key = buildEnrollmentChallengeKey(phone, TEST_CHALLENGE_SECRET);
      await redis.set(
        key,
        await hashEnrollmentOtp('112233', key, TEST_CHALLENGE_SECRET),
        'EX',
        120,
      );

      // Act
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/enrollments/verify',
        remoteAddress: nextIp(),
        payload: { phoneNumber: phone, otp: '112233' },
      });
      const remainingOtpHash = await redis.get(key);

      // Assert
      assertErrorEnvelope(res, 500, 'INTERNAL_ERROR');
      assert.doesNotMatch(res.body, /10\.0\.0\.99|ECONNREFUSED|SELECT \*/i);
      // If DB fails after OTP consume, user should ideally not lose their valid OTP silently
      assert.ok(
        remainingOtpHash !== null,
        'Consumed OTP was NOT restored in Redis after PostgreSQL failure mid-verify',
      );
    });

    it('2.3 keeps DB untouched and leaks zero S3 internals when StorageService.upload fails mid-transfer', async () => {
      // Arrange
      const app = await createAuditApp({
        storageServiceOverride: {
          upload: async () => {
            throw new Error(
              'AccessDenied: http://silo-internal:9000/bluebank-enrollments AKIA_FAKE_KEY',
            );
          },
          delete: async () => undefined,
        },
      });
      apps.push(app);
      const { publicId } = await seedChallengeAndVerify(app, nextPhone());
      await advanceEnrollmentToStep(app, publicId, EnrollmentStep.VIDEO_VERIFICATION);

      const boundary = '----edge-s3-fail';
      const body = buildMultipartBody({
        boundary,
        parts: [
          {
            kind: 'file',
            fieldName: 'video',
            fileName: 'selfie.mp4',
            contentType: 'video/mp4',
            data: buildMp4Sample(256),
          },
        ],
      });

      // Act
      const res = await app.inject({
        method: 'PUT',
        url: `/api/v1/enrollments/${publicId}/video`,
        remoteAddress: nextIp(),
        headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
        payload: body,
      });

      // Assert
      assertErrorEnvelope(res, 500, 'INTERNAL_ERROR');
      assert.doesNotMatch(res.body, /silo-internal|AKIA_FAKE_KEY|bluebank-enrollments/i);
      const orm = app.get(MikroORM);
      const saved = await orm.em.fork().findOneOrFail(Enrollment, { publicId });
      assert.equal(saved.status, EnrollmentStatus.IN_PROGRESS);
      assert.equal(saved.currentStep, EnrollmentStep.VIDEO_VERIFICATION);
      assert.equal(saved.videoKey, null);
    });

    it('2.4 swallows StorageService.delete errors cleanly when rolling back after optimistic lock conflict', async () => {
      // Arrange
      const app = await createAuditApp({
        storageServiceOverride: {
          upload: async () => {
            // Delay to force concurrent optimistic lock race
            await new Promise((resolve) => setTimeout(resolve, 60));
          },
          delete: async () => {
            throw new Error('S3 delete timeout on internal endpoint');
          },
        },
      });
      apps.push(app);
      const { publicId } = await seedChallengeAndVerify(app, nextPhone());
      await advanceEnrollmentToStep(app, publicId, EnrollmentStep.VIDEO_VERIFICATION);

      const boundary = '----edge-s3-del-fail';
      const body = buildMultipartBody({
        boundary,
        parts: [
          {
            kind: 'file',
            fieldName: 'video',
            fileName: 'selfie.mp4',
            contentType: 'video/mp4',
            data: buildMp4Sample(128),
          },
        ],
      });

      // Act
      const [resA, resB] = await Promise.all([
        app.inject({
          method: 'PUT',
          url: `/api/v1/enrollments/${publicId}/video`,
          remoteAddress: nextIp(),
          headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
          payload: body,
        }),
        app.inject({
          method: 'PUT',
          url: `/api/v1/enrollments/${publicId}/video`,
          remoteAddress: nextIp(),
          headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
          payload: body,
        }),
      ]);

      // Assert
      const statuses = [resA.statusCode, resB.statusCode].sort((a, b) => a - b);
      assert.deepEqual(statuses, [200, 409]);
      const loser = resA.statusCode === 409 ? resA : resB;
      assertErrorEnvelope(loser, 409, 'ENROLLMENT_CHANGED');
    });

    it('2.5 handles malformed JSON, empty JSON body, and wrong Content-Type headers in unified error envelope', async () => {
      // Arrange
      const app = await createAuditApp();
      apps.push(app);

      // Act
      const malformedRes = await app.inject({
        method: 'POST',
        url: '/api/v1/enrollments/challenge',
        remoteAddress: nextIp(),
        headers: { 'content-type': 'application/json' },
        payload: '{"phoneNumber": "09123456789"',
      });
      const emptyJsonRes = await app.inject({
        method: 'POST',
        url: '/api/v1/enrollments/challenge',
        remoteAddress: nextIp(),
        headers: { 'content-type': 'application/json' },
        payload: '',
      });
      const textPlainRes = await app.inject({
        method: 'POST',
        url: '/api/v1/enrollments/challenge',
        remoteAddress: nextIp(),
        headers: { 'content-type': 'text/plain' },
        payload: 'phoneNumber=09123456789',
      });
      const xmlRes = await app.inject({
        method: 'POST',
        url: '/api/v1/enrollments/challenge',
        remoteAddress: nextIp(),
        headers: { 'content-type': 'application/xml' },
        payload: '<phoneNumber>09123456789</phoneNumber>',
      });

      // Assert
      assertErrorEnvelope(malformedRes, 400, 'BAD_REQUEST');
      assertErrorEnvelope(emptyJsonRes, 400, 'BAD_REQUEST');
      assert.equal(
        textPlainRes.statusCode,
        415,
        `text/plain returned ${textPlainRes.statusCode}: ${textPlainRes.body}`,
      );
      assertErrorEnvelope(textPlainRes, 415, 'UNSUPPORTED_MEDIA_TYPE');
      assert.equal(
        xmlRes.statusCode,
        415,
        `application/xml returned ${xmlRes.statusCode}: ${xmlRes.body}`,
      );
      assertErrorEnvelope(xmlRes, 415, 'UNSUPPORTED_MEDIA_TYPE');
    });

    it('2.6 enforces real-Redis GCRA @RateLimit (429) with standard rate-limit headers on challenge, verify, password, and video', async () => {
      // Arrange
      const app = await createAuditApp();
      apps.push(app);
      const { publicId } = await seedChallengeAndVerify(app, nextPhone());
      await advanceEnrollmentToStep(app, publicId, EnrollmentStep.PASSWORD);
      const ipPassword = nextIp();
      const ipVideo = nextIp();
      const ipChallenge = nextIp();
      const ipVerify = nextIp();

      // Act
      const challengeStatuses: number[] = [];
      let lastChallengeRes;
      for (let i = 0; i < 6; i += 1) {
        lastChallengeRes = await app.inject({
          method: 'POST',
          url: '/api/v1/enrollments/challenge',
          remoteAddress: ipChallenge,
          payload: { phoneNumber: nextPhone() },
        });
        challengeStatuses.push(lastChallengeRes.statusCode);
      }

      const verifyStatuses: number[] = [];
      let lastVerifyRes;
      for (let i = 0; i < 6; i += 1) {
        lastVerifyRes = await app.inject({
          method: 'POST',
          url: '/api/v1/enrollments/verify',
          remoteAddress: ipVerify,
          payload: { phoneNumber: nextPhone(), otp: '111111' },
        });
        verifyStatuses.push(lastVerifyRes.statusCode);
      }

      const passwordStatuses: number[] = [];
      let lastPasswordRes;
      for (let i = 0; i < 6; i += 1) {
        lastPasswordRes = await app.inject({
          method: 'PUT',
          url: `/api/v1/enrollments/${publicId}/password`,
          remoteAddress: ipPassword,
          payload: { password: 'short' },
        });
        passwordStatuses.push(lastPasswordRes.statusCode);
      }

      await advanceEnrollmentToStep(app, publicId, EnrollmentStep.VIDEO_VERIFICATION);
      const videoStatuses: number[] = [];
      let lastVideoRes;
      for (let i = 0; i < 4; i += 1) {
        lastVideoRes = await app.inject({
          method: 'PUT',
          url: `/api/v1/enrollments/${publicId}/video`,
          remoteAddress: ipVideo,
          payload: {},
        });
        videoStatuses.push(lastVideoRes.statusCode);
      }

      // Assert
      assert.deepEqual(challengeStatuses, [200, 200, 200, 200, 200, 429]);
      assert.deepEqual(verifyStatuses, [422, 422, 422, 422, 422, 429]);
      assert.deepEqual(passwordStatuses, [400, 400, 400, 400, 400, 429]);
      assert.deepEqual(videoStatuses, [400, 400, 400, 429]);

      for (const limited of [lastChallengeRes, lastVerifyRes, lastPasswordRes, lastVideoRes]) {
        assert.ok(limited);
        assertErrorEnvelope(limited, 429, 'RATE_LIMITED');
        assert.ok(limited.headers['retry-after'] !== undefined);
        assert.equal(limited.headers['x-ratelimit-remaining'], '0');
        assert.ok(limited.headers['x-ratelimit-limit'] !== undefined);
        assert.ok(limited.headers['x-ratelimit-reset'] !== undefined);
      }
    });
  });

  // ---------------------------------------------------------------------------
  // Category 3: Input & Data Boundaries
  // ---------------------------------------------------------------------------
  describe('3. Input & Data Boundaries', () => {
    it('3.1 rejects null, undefined, numeric, boolean, array, and object values across enrollment fields', async () => {
      // Arrange
      const app = await createAuditApp();
      apps.push(app);
      const { publicId } = await seedChallengeAndVerify(app, nextPhone());
      const badValues: unknown[] = [null, undefined, '', 0, -1, 1234567890, true, [], {}];

      // Act & Assert
      for (const bad of badValues) {
        const payload = bad === undefined ? {} : { phoneNumber: bad };
        const res = await app.inject({
          method: 'POST',
          url: '/api/v1/enrollments/challenge',
          remoteAddress: nextIp(),
          payload,
        });
        assertErrorEnvelope(res, 400, 'VALIDATION_FAILED');
      }

      for (const bad of badValues) {
        const payload = bad === undefined ? {} : { nationalCode: bad };
        const res = await app.inject({
          method: 'PUT',
          url: `/api/v1/enrollments/${publicId}/national-code`,
          remoteAddress: nextIp(),
          payload,
        });
        assertErrorEnvelope(res, 400, 'VALIDATION_FAILED');
      }
    });

    it('3.2 enforces referral-code boundaries (null skips, empty/missing/lowercase/oversized rejected)', async () => {
      // Arrange
      const app = await createAuditApp();
      apps.push(app);
      const { publicId } = await seedChallengeAndVerify(app, nextPhone());
      await advanceEnrollmentToStep(app, publicId, EnrollmentStep.REFERRAL_CODE);

      // Act
      const invalidCases = [
        {},
        { referralCode: '' },
        { referralCode: 'blue2026' },
        { referralCode: 'ABC12' },
        { referralCode: 'A'.repeat(21) },
        { referralCode: ' BLUE20 ' },
      ];
      const invalidResponses = [];
      for (const payload of invalidCases) {
        invalidResponses.push(
          await app.inject({
            method: 'PUT',
            url: `/api/v1/enrollments/${publicId}/referral-code`,
            remoteAddress: nextIp(),
            payload,
          }),
        );
      }
      const skipRes = await app.inject({
        method: 'PUT',
        url: `/api/v1/enrollments/${publicId}/referral-code`,
        remoteAddress: nextIp(),
        payload: { referralCode: null },
      });
      const minLenRes = await app.inject({
        method: 'PUT',
        url: `/api/v1/enrollments/${publicId}/referral-code`,
        remoteAddress: nextIp(),
        payload: { referralCode: 'AB1234' },
      });
      const maxLenRes = await app.inject({
        method: 'PUT',
        url: `/api/v1/enrollments/${publicId}/referral-code`,
        remoteAddress: nextIp(),
        payload: { referralCode: 'A'.repeat(20) },
      });

      // Assert
      for (const res of invalidResponses) {
        assertErrorEnvelope(res, 400, 'VALIDATION_FAILED');
      }
      assert.equal(skipRes.statusCode, 200);
      assert.equal(minLenRes.statusCode, 200);
      assert.equal(maxLenRes.statusCode, 200);
    });

    it('3.3 accepts valid Persian names containing ZWNJ (نیم‌فاصله \\u200c)', async () => {
      // Arrange
      const app = await createAuditApp();
      apps.push(app);
      const { publicId } = await seedChallengeAndVerify(app, nextPhone());
      await advanceEnrollmentToStep(app, publicId, EnrollmentStep.FULL_NAME);

      // Act
      const res = await app.inject({
        method: 'PUT',
        url: `/api/v1/enrollments/${publicId}/full-name`,
        remoteAddress: nextIp(),
        payload: { firstName: 'محمد\u200cرضا', lastName: 'می\u200cبدی' },
      });

      // Assert
      assert.equal(
        res.statusCode,
        200,
        `Expected 200 for ZWNJ Persian name, got ${res.statusCode}: ${res.body}`,
      );
    });

    it('3.4 rejects invalid Unicode/RTL/emoji/digit/length boundaries on full-name, national-code, username, and password', async () => {
      // Arrange
      const app = await createAuditApp();
      apps.push(app);
      const { publicId } = await seedChallengeAndVerify(app, nextPhone());
      await advanceEnrollmentToStep(app, publicId, EnrollmentStep.FULL_NAME);

      // Act & Assert — full-name
      const badNames = [
        { firstName: 'علی😀', lastName: 'رضایی' },
        { firstName: '\u202eعلی', lastName: 'رضایی' },
        { firstName: 'علی۱۲', lastName: 'رضایی' },
        { firstName: 'Ali', lastName: 'رضایی' },
        { firstName: 'ا', lastName: 'رضایی' },
        { firstName: 'ع'.repeat(51), lastName: 'رضایی' },
        { firstName: '   ', lastName: 'رضایی' },
      ];
      for (const payload of badNames) {
        const res = await app.inject({
          method: 'PUT',
          url: `/api/v1/enrollments/${publicId}/full-name`,
          remoteAddress: nextIp(),
          payload,
        });
        assertErrorEnvelope(res, 400, 'VALIDATION_FAILED');
      }

      // Arabic ي/ك normalization + trimming works
      const arabicRes = await app.inject({
        method: 'PUT',
        url: `/api/v1/enrollments/${publicId}/full-name`,
        remoteAddress: nextIp(),
        payload: { firstName: '  علي  ', lastName: 'كريمي' },
      });
      assert.equal(arabicRes.statusCode, 200);
      const orm = app.get(MikroORM);
      const savedName = await orm.em.fork().findOneOrFail(Enrollment, { publicId });
      assert.equal(savedName.firstName, 'علی');
      assert.equal(savedName.lastName, 'کریمی');

      // National code Persian & Arabic digits work; repeated/checksum/length fail
      const persianNc = VALID_NATIONAL_CODES[0].replace(/\d/g, (d) =>
        String.fromCharCode(0x06f0 + Number(d)),
      );
      const arabicNc = VALID_NATIONAL_CODES[1].replace(/\d/g, (d) =>
        String.fromCharCode(0x0660 + Number(d)),
      );
      assert.equal(
        (
          await app.inject({
            method: 'PUT',
            url: `/api/v1/enrollments/${publicId}/national-code`,
            remoteAddress: nextIp(),
            payload: { nationalCode: persianNc },
          })
        ).statusCode,
        200,
      );
      assert.equal(
        (
          await app.inject({
            method: 'PUT',
            url: `/api/v1/enrollments/${publicId}/national-code`,
            remoteAddress: nextIp(),
            payload: { nationalCode: arabicNc },
          })
        ).statusCode,
        200,
      );
      for (const badNc of ['0000000000', '1111111111', '0013520840', '123456789', '12345678901']) {
        assertErrorEnvelope(
          await app.inject({
            method: 'PUT',
            url: `/api/v1/enrollments/${publicId}/national-code`,
            remoteAddress: nextIp(),
            payload: { nationalCode: badNc },
          }),
          400,
          'VALIDATION_FAILED',
        );
      }

      // Username boundaries
      await advanceEnrollmentToStep(app, publicId, EnrollmentStep.USERNAME);
      for (const badUser of ['ali\u200creza', '9ali', '_ali', 'abc', 'a'.repeat(31), 'ali۱۲']) {
        assertErrorEnvelope(
          await app.inject({
            method: 'PUT',
            url: `/api/v1/enrollments/${publicId}/username`,
            remoteAddress: nextIp(),
            payload: { username: badUser },
          }),
          400,
          'VALIDATION_FAILED',
        );
      }

      // Password boundaries
      await advanceEnrollmentToStep(app, publicId, EnrollmentStep.PASSWORD);
      for (const badPwd of ['a1b2c3d', 'a1'.repeat(33), 'abcdefgh', '12345678', 'ab۱۲۳۴۵۶']) {
        assertErrorEnvelope(
          await app.inject({
            method: 'PUT',
            url: `/api/v1/enrollments/${publicId}/password`,
            remoteAddress: nextIp(),
            payload: { password: badPwd },
          }),
          400,
          'VALIDATION_FAILED',
        );
      }
      // Valid 64 UTF-16 code units with multi-byte emojis (126 UTF-8 bytes)
      const emojiPwdRes = await app.inject({
        method: 'PUT',
        url: `/api/v1/enrollments/${publicId}/password`,
        remoteAddress: nextIp(),
        payload: { password: `a1${'😀'.repeat(31)}` },
      });
      assert.equal(emojiPwdRes.statusCode, 200);
    });

    it('3.5 neutralizes mass-assignment fields and prototype pollution keys (__proto__, constructor)', async () => {
      // Arrange
      const app = await createAuditApp();
      apps.push(app);
      const { publicId } = await seedChallengeAndVerify(app, nextPhone());
      await advanceEnrollmentToStep(app, publicId, EnrollmentStep.FULL_NAME);

      const rawBody =
        '{"firstName":"علی","lastName":"رضایی","status":"APPROVED","currentStep":"COMPLETED","expiresAt":"2099-01-01T00:00:00.000Z","version":999,"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}}}';

      // Act
      const massAssignRes = await app.inject({
        method: 'PUT',
        url: `/api/v1/enrollments/${publicId}/full-name`,
        remoteAddress: nextIp(),
        headers: { 'content-type': 'application/json' },
        payload: JSON.stringify({
          firstName: 'علی',
          lastName: 'رضایی',
          status: 'APPROVED',
          currentStep: 'COMPLETED',
          expiresAt: '2099-01-01T00:00:00.000Z',
          version: 999,
        }),
      });
      const protoRes = await app.inject({
        method: 'PUT',
        url: `/api/v1/enrollments/${publicId}/full-name`,
        remoteAddress: nextIp(),
        headers: { 'content-type': 'application/json' },
        payload: rawBody,
      });

      // Assert
      assert.equal(massAssignRes.statusCode, 200);
      assert.ok(
        protoRes.statusCode === 400 || protoRes.statusCode === 200,
        `Unexpected status for __proto__ payload: ${protoRes.statusCode}: ${protoRes.body}`,
      );
      if (protoRes.statusCode === 400) {
        assertErrorEnvelope(protoRes, 400, 'BAD_REQUEST');
      }
      assert.equal(({} as Record<string, unknown>).polluted, undefined);
      const orm = app.get(MikroORM);
      const saved = await orm.em.fork().findOneOrFail(Enrollment, { publicId });
      assert.equal(saved.status, EnrollmentStatus.IN_PROGRESS);
      assert.equal(saved.currentStep, EnrollmentStep.BIRTH_DATE);
      assert.ok(saved.expiresAt.getFullYear() < 2050);
      assert.notEqual(saved.version, 999);
    });

    it('3.6 handles extreme pagination query params on GET /occupations without crashing', async () => {
      // Arrange
      const app = await createAuditApp();
      apps.push(app);

      // Act
      const res = await app.inject({
        method: 'GET',
        url: '/api/v1/enrollments/occupations?page=0&limit=-5&limit=999999',
        remoteAddress: nextIp(),
      });

      // Assert
      assert.equal(res.statusCode, 200);
      const body = res.json<ApiSuccessResponse<EnrollmentOccupationItemDto[]>>();
      assert.ok(Array.isArray(body.data));
      assert.ok(body.data.length >= 22);
    });

    it('3.7 rejects spoofed 8-byte garbage MP4 magic header (AAAAftyp), truncated header, and 0-byte file; ignores traversal filename', async () => {
      // Arrange
      const app = await createAuditApp();
      apps.push(app);
      const { publicId } = await seedChallengeAndVerify(app, nextPhone());
      await advanceEnrollmentToStep(app, publicId, EnrollmentStep.VIDEO_VERIFICATION);
      siloPrefixesToClean.push(`enrollments/${publicId}/`);
      const boundary = '----edge-video-magic';

      // Act
      const emptyFileRes = await app.inject({
        method: 'PUT',
        url: `/api/v1/enrollments/${publicId}/video`,
        remoteAddress: nextIp(),
        headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
        payload: buildMultipartBody({
          boundary,
          parts: [
            {
              kind: 'file',
              fieldName: 'video',
              fileName: 'empty.mp4',
              contentType: 'video/mp4',
              data: Buffer.alloc(0),
            },
          ],
        }),
      });

      const truncatedRes = await app.inject({
        method: 'PUT',
        url: `/api/v1/enrollments/${publicId}/video`,
        remoteAddress: nextIp(),
        headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
        payload: buildMultipartBody({
          boundary,
          parts: [
            {
              kind: 'file',
              fieldName: 'video',
              fileName: 'trunc.mp4',
              contentType: 'video/mp4',
              data: Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79]),
            },
          ],
        }),
      });

      const spoofedFtypRes = await app.inject({
        method: 'PUT',
        url: `/api/v1/enrollments/${publicId}/video`,
        remoteAddress: nextIp(),
        headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
        payload: buildMultipartBody({
          boundary,
          parts: [
            {
              kind: 'file',
              fieldName: 'video',
              fileName: '../../evil.exe',
              contentType: 'video/mp4',
              data: Buffer.from('AAAAftyp', 'ascii'),
            },
          ],
        }),
      });

      // Assert
      assertErrorEnvelope(emptyFileRes, 415, 'VIDEO_TYPE_NOT_ALLOWED');
      assertErrorEnvelope(truncatedRes, 415, 'VIDEO_TYPE_NOT_ALLOWED');
      // Expect 415 for 8-byte garbage with 'ftyp' at offset 4 (invalid box size, no major brand)
      assertErrorEnvelope(spoofedFtypRes, 415, 'VIDEO_TYPE_NOT_ALLOWED');
    });
  });

  // ---------------------------------------------------------------------------
  // Category 4: Time & Date
  // ---------------------------------------------------------------------------
  describe('4. Time & Date', () => {
    it('4.1 enforces exact expiresAt boundary and persists EXPIRED status in DB on text-step 410 response', async () => {
      // Arrange
      const app = await createAuditApp();
      apps.push(app);
      const orm = app.get(MikroORM);
      const { publicId } = await seedChallengeAndVerify(app, nextPhone());
      await advanceEnrollmentToStep(app, publicId, EnrollmentStep.FULL_NAME);

      // 1) Slightly before expiresAt -> allowed
      const emBefore = orm.em.fork();
      const rowBefore = await emBefore.findOneOrFail(Enrollment, { publicId });
      rowBefore.expiresAt = new Date(Date.now() + 2_000);
      await emBefore.flush();

      const beforeRes = await app.inject({
        method: 'PUT',
        url: `/api/v1/enrollments/${publicId}/full-name`,
        remoteAddress: nextIp(),
        payload: { firstName: 'زهرا', lastName: 'احمدی' },
      });
      assert.equal(beforeRes.statusCode, 200);

      // 2) Past expiresAt -> 410 and DB should transition to EXPIRED (consistent with GET and PUT /video)
      const emAfter = orm.em.fork();
      const rowAfter = await emAfter.findOneOrFail(Enrollment, { publicId });
      rowAfter.expiresAt = new Date(Date.now() - 1);
      await emAfter.flush();

      // Act
      const afterRes = await app.inject({
        method: 'PUT',
        url: `/api/v1/enrollments/${publicId}/birth-date`,
        remoteAddress: nextIp(),
        payload: { birthDate: '1995-05-05' },
      });

      // Assert
      assertErrorEnvelope(afterRes, 410, 'ENROLLMENT_EXPIRED');
      const dbAfter = await orm.em.fork().findOneOrFail(Enrollment, { publicId });
      assert.equal(
        dbAfter.status,
        EnrollmentStatus.EXPIRED,
        `Expected DB status EXPIRED after text-step 410, found ${dbAfter.status}`,
      );
    });

    it('4.2 enforces Asia/Tehran midnight rollover (1ms before/after), leap days, timezone offsets, and rejects impossible old birthDate (0001-01-01)', async (t) => {
      // Arrange
      const app = await createAuditApp();
      apps.push(app);
      const { publicId } = await seedChallengeAndVerify(app, nextPhone());
      await advanceEnrollmentToStep(app, publicId, EnrollmentStep.BIRTH_DATE);

      mock.timers.enable({ apis: ['Date'] });
      t.after(() => mock.timers.reset());

      // 1ms before 2026-12-19T00:00:00+03:30 (still 2026-12-18 in Tehran)
      mock.timers.setTime(Date.parse('2026-12-18T20:29:59.999Z'));
      const oneMsBefore = await app.inject({
        method: 'PUT',
        url: `/api/v1/enrollments/${publicId}/birth-date`,
        remoteAddress: nextIp(),
        payload: { birthDate: '2008-12-19' },
      });

      // Exact midnight 2026-12-19T00:00:00+03:30 (now 18 years old in Tehran)
      mock.timers.setTime(Date.parse('2026-12-18T20:30:00.000Z'));
      const exactMidnight = await app.inject({
        method: 'PUT',
        url: `/api/v1/enrollments/${publicId}/birth-date`,
        remoteAddress: nextIp(),
        payload: { birthDate: '2008-12-19' },
      });

      // Invalid leap/future/timezone formats
      const badDates = [
        '2028-02-29',
        '2027-02-29',
        '1900-02-29',
        '1998-05-14T00:00:00+03:30',
        '1998-05-14Z',
        '1998-05-14T00:00:00-05:00',
      ];
      const badResponses = [];
      for (const birthDate of badDates) {
        badResponses.push(
          await app.inject({
            method: 'PUT',
            url: `/api/v1/enrollments/${publicId}/birth-date`,
            remoteAddress: nextIp(),
            payload: { birthDate },
          }),
        );
      }

      // Valid past leap day
      const validLeap = await app.inject({
        method: 'PUT',
        url: `/api/v1/enrollments/${publicId}/birth-date`,
        remoteAddress: nextIp(),
        payload: { birthDate: '2000-02-29' },
      });

      // Implausible year 0001-01-01 (age > 2000 years)
      const impossibleOld = await app.inject({
        method: 'PUT',
        url: `/api/v1/enrollments/${publicId}/birth-date`,
        remoteAddress: nextIp(),
        payload: { birthDate: '0001-01-01' },
      });

      // Assert
      assertErrorEnvelope(oneMsBefore, 400, 'VALIDATION_FAILED');
      assert.equal(exactMidnight.statusCode, 200);
      for (const res of badResponses) {
        assertErrorEnvelope(res, 400, 'VALIDATION_FAILED');
      }
      assert.equal(validLeap.statusCode, 200);
      assertErrorEnvelope(impossibleOld, 400, 'VALIDATION_FAILED');
    });

    it('4.3 rejects OTP verification immediately after real Redis TTL expiry', async () => {
      // Arrange
      const app = await createAuditApp();
      apps.push(app);
      const redis = app.get<Redis>(REDIS_CLIENT);
      const phone = nextPhone();
      const key = buildEnrollmentChallengeKey(phone, TEST_CHALLENGE_SECRET);
      await redis.set(
        key,
        await hashEnrollmentOtp('224466', key, TEST_CHALLENGE_SECRET),
        'PX',
        120,
      );

      // Act
      await new Promise((resolve) => setTimeout(resolve, 160));
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/enrollments/verify',
        remoteAddress: nextIp(),
        payload: { phoneNumber: phone, otp: '224466' },
      });

      // Assert
      assertErrorEnvelope(res, 422, 'INVALID_OR_EXPIRED_OTP');
    });
  });

  // ---------------------------------------------------------------------------
  // Category 5: Flow Interruptions & API Contract
  // ---------------------------------------------------------------------------
  describe('5. Flow Interruptions & API Contract', () => {
    it('5.1 rejects every step called out of order with 409 ENROLLMENT_STEP_NOT_ALLOWED', async () => {
      // Arrange
      const app = await createAuditApp();
      apps.push(app);
      const { publicId } = await seedChallengeAndVerify(app, nextPhone());
      const boundary = '----edge-ooo';

      // Act & Assert — verify without challenge
      assertErrorEnvelope(
        await app.inject({
          method: 'POST',
          url: '/api/v1/enrollments/verify',
          remoteAddress: nextIp(),
          payload: { phoneNumber: nextPhone(), otp: '123456' },
        }),
        422,
        'INVALID_OR_EXPIRED_OTP',
      );

      // Skipping ahead across all steps
      const outOfOrderChecks: Array<{
        current: EnrollmentStep;
        url: string;
        payload: unknown;
        headers?: Record<string, string>;
      }> = [
        {
          current: EnrollmentStep.NATIONAL_CODE,
          url: `/api/v1/enrollments/${publicId}/full-name`,
          payload: { firstName: 'علی', lastName: 'رضایی' },
        },
        {
          current: EnrollmentStep.FULL_NAME,
          url: `/api/v1/enrollments/${publicId}/birth-date`,
          payload: { birthDate: '1995-01-01' },
        },
        {
          current: EnrollmentStep.BIRTH_DATE,
          url: `/api/v1/enrollments/${publicId}/referral-code`,
          payload: { referralCode: null },
        },
        {
          current: EnrollmentStep.REFERRAL_CODE,
          url: `/api/v1/enrollments/${publicId}/username`,
          payload: { username: nextUsername() },
        },
        {
          current: EnrollmentStep.USERNAME,
          url: `/api/v1/enrollments/${publicId}/password`,
          payload: { password: 'Password1' },
        },
        {
          current: EnrollmentStep.PASSWORD,
          url: `/api/v1/enrollments/${publicId}/occupation`,
          payload: { occupationCode: 'ENGINEER' },
        },
        {
          current: EnrollmentStep.OCCUPATION,
          url: `/api/v1/enrollments/${publicId}/video`,
          headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
          payload: buildMultipartBody({
            boundary,
            parts: [
              {
                kind: 'file',
                fieldName: 'video',
                fileName: 'selfie.mp4',
                contentType: 'video/mp4',
                data: buildMp4Sample(64),
              },
            ],
          }),
        },
      ];

      for (const check of outOfOrderChecks) {
        await advanceEnrollmentToStep(app, publicId, check.current);
        const res = await app.inject({
          method: 'PUT',
          url: check.url,
          remoteAddress: nextIp(),
          ...(check.headers ? { headers: check.headers } : {}),
          payload: check.payload as string | Buffer | Record<string, unknown>,
        });
        assertErrorEnvelope(res, 409, 'ENROLLMENT_STEP_NOT_ALLOWED');
      }
    });

    it('5.2 never leaks internal fields (phoneNumber, nationalCode, passwordHash, videoKey, id) in GET /:publicId response', async () => {
      // Arrange
      const app = await createAuditApp();
      apps.push(app);
      const { publicId } = await seedChallengeAndVerify(app, nextPhone());
      const orm = app.get(MikroORM);
      const em = orm.em.fork();
      const row = await em.findOneOrFail(Enrollment, { publicId });
      row.nationalCode = nextNationalCode();
      row.firstName = 'علی';
      row.lastName = 'رضایی';
      row.passwordHash = '$argon2id$secret-hash';
      row.videoKey = `enrollments/${publicId}/secret.mp4`;
      await em.flush();

      // Act
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/enrollments/${publicId}`,
        remoteAddress: nextIp(),
      });

      // Assert
      assert.equal(res.statusCode, 200);
      const data = res.json<ApiSuccessResponse<Record<string, unknown>>>().data;
      assert.deepEqual(Object.keys(data).sort(), [
        'currentStep',
        'expiresAt',
        'publicId',
        'status',
      ]);
    });

    it('5.3 returns 400 VIDEO_REQUIRED (not 500) for multipart without boundary and truncated multipart body', async () => {
      // Arrange
      const app = await createAuditApp();
      apps.push(app);
      const { publicId } = await seedChallengeAndVerify(app, nextPhone());
      await advanceEnrollmentToStep(app, publicId, EnrollmentStep.VIDEO_VERIFICATION);
      siloPrefixesToClean.push(`enrollments/${publicId}/`);
      await app.listen({ port: 0, host: '127.0.0.1' });
      const address = app.getHttpServer().address();
      assert.ok(address && typeof address === 'object');
      const port = address.port;

      // Act
      const noBoundaryRes = await app.inject({
        method: 'PUT',
        url: `/api/v1/enrollments/${publicId}/video`,
        remoteAddress: nextIp(),
        headers: { 'content-type': 'multipart/form-data' },
        payload: Buffer.from('garbage'),
      });

      const truncatedResult = await new Promise<{ statusCode: number; body: string }>(
        (resolve, reject) => {
          const req = http.request(
            {
              hostname: '127.0.0.1',
              port,
              path: `/api/v1/enrollments/${publicId}/video`,
              method: 'PUT',
              headers: {
                'content-type': 'multipart/form-data; boundary=----cut',
                connection: 'close',
              },
            },
            (res) => {
              const chunks: Buffer[] = [];
              res.on('data', (c: Buffer) => chunks.push(c));
              res.on('end', () => {
                clearTimeout(timer);
                resolve({
                  statusCode: res.statusCode ?? 0,
                  body: Buffer.concat(chunks).toString('utf8'),
                });
              });
            },
          );
          const timer = setTimeout(() => {
            req.destroy();
            reject(
              new Error(
                'Truncated multipart PUT /video hung past 3000ms without responding or aborting',
              ),
            );
          }, 3000);
          timer.unref();
          req.on('error', (err) => {
            clearTimeout(timer);
            reject(err);
          });
          req.end(
            Buffer.from(
              '------cut\r\nContent-Disposition: form-data; name="video"; filename="a.mp4"\r\nContent-Type: video/mp4\r\n\r\n\x00\x00\x00\x18ftypisom',
              'latin1',
            ),
          );
        },
      );

      // Assert
      assertErrorEnvelope(noBoundaryRes, 400, 'VIDEO_REQUIRED');
      assertErrorEnvelope(truncatedResult, 400, 'VIDEO_REQUIRED');
    });

    it('5.4 checks Persian error message compliance on VALIDATION_FAILED and malformed JSON responses (per core-banking AGENTS.md)', async () => {
      // Arrange
      const app = await createAuditApp();
      apps.push(app);

      // Act
      const validationRes = await app.inject({
        method: 'POST',
        url: '/api/v1/enrollments/challenge',
        remoteAddress: nextIp(),
        payload: { phoneNumber: 'bad' },
      });
      const badJsonRes = await app.inject({
        method: 'POST',
        url: '/api/v1/enrollments/challenge',
        remoteAddress: nextIp(),
        headers: { 'content-type': 'application/json' },
        payload: '{bad',
      });

      // Assert
      const validationBody = assertErrorEnvelope(validationRes, 400, 'VALIDATION_FAILED');
      const badJsonBody = assertErrorEnvelope(badJsonRes, 400, 'BAD_REQUEST');
      assert.match(
        validationBody.message,
        /[\u0600-\u06FF]/,
        `Expected Persian top-level message, got "${validationBody.message}"`,
      );
      assert.match(
        badJsonBody.message,
        /[\u0600-\u06FF]/,
        `Expected Persian top-level message, got "${badJsonBody.message}"`,
      );
    });
  });

  // ---------------------------------------------------------------------------
  // Category 6: Server Resources & Runtime
  // ---------------------------------------------------------------------------
  describe('6. Server Resources & Runtime', () => {
    it('6.1 returns 413 PAYLOAD_TOO_LARGE for oversized JSON body exceeding BODY_LIMIT (1 MiB)', async () => {
      // Arrange
      const app = await createAuditApp();
      apps.push(app);
      const hugePayload = JSON.stringify({
        phoneNumber: '09123456789',
        pad: 'x'.repeat(1_200_000),
      });

      // Act
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/enrollments/challenge',
        remoteAddress: nextIp(),
        headers: { 'content-type': 'application/json' },
        payload: hugePayload,
      });

      // Assert
      assertErrorEnvelope(res, 413, 'PAYLOAD_TOO_LARGE');
    });

    it('6.2 aborts oversized >20 MB HTTP streaming upload with 413 VIDEO_TOO_LARGE and leaves zero Silo artifacts', async () => {
      // Arrange
      const app = await createAuditApp();
      apps.push(app);
      const s3Client = app.get<S3Client>(S3_CLIENT);
      const bucket = app.get(AppConfigService).get('S3_BUCKET');
      const { publicId } = await seedChallengeAndVerify(app, nextPhone());
      await advanceEnrollmentToStep(app, publicId, EnrollmentStep.VIDEO_VERIFICATION);
      siloPrefixesToClean.push(`enrollments/${publicId}/`);

      await app.listen({ port: 0, host: '127.0.0.1' });
      const address = app.getHttpServer().address();
      assert.ok(address && typeof address === 'object');
      const port = address.port;

      const boundary = '----edge-20mb';
      const header = Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="video"; filename="big.mp4"\r\nContent-Type: video/mp4\r\n\r\n`,
        'utf8',
      );
      const mp4Start = buildMp4Sample(1024 * 1024);
      const fillerChunk = Buffer.alloc(1024 * 1024, 0x55);
      const footer = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');

      // Act
      let holdTimer: ReturnType<typeof setTimeout> | undefined;
      const result = await new Promise<{ statusCode: number; body: string }>((resolve, reject) => {
        const req = http.request(
          {
            hostname: '127.0.0.1',
            port,
            path: `/api/v1/enrollments/${publicId}/video`,
            method: 'PUT',
            headers: {
              'content-type': `multipart/form-data; boundary=${boundary}`,
              'transfer-encoding': 'chunked',
              connection: 'close',
            },
          },
          (res) => {
            const chunks: Buffer[] = [];
            res.on('data', (c: Buffer) => chunks.push(c));
            res.on('end', () => {
              if (holdTimer) {
                clearTimeout(holdTimer);
              }
              req.destroy();
              resolve({
                statusCode: res.statusCode ?? 0,
                body: Buffer.concat(chunks).toString('utf8'),
              });
            });
          },
        );
        req.on('error', (err) => {
          if ((err as NodeJS.ErrnoException).code === 'ECONNRESET') {
            return;
          }
          reject(err);
        });
        req.setTimeout(12_000, () => reject(new Error('HTTP upload timed out')));

        req.write(header);
        req.write(mp4Start);
        for (let i = 1; i < 21; i += 1) {
          req.write(fillerChunk);
        }
        holdTimer = setTimeout(() => {
          req.end(footer);
        }, 10_000);
      });

      // Assert
      assertErrorEnvelope(result, 413, 'VIDEO_TOO_LARGE');
      const keys = await listSiloKeysForPrefix(s3Client, bucket, `enrollments/${publicId}/`);
      const uploads = await listSiloMultipartUploads(s3Client, bucket, `enrollments/${publicId}/`);
      assert.deepEqual(keys, []);
      assert.deepEqual(uploads, []);
    });

    it('6.3 keeps non-video endpoints operational (200) when object storage (S3) is completely unavailable', async () => {
      // Arrange
      const app = await createAuditApp({
        storageServiceOverride: {
          upload: async () => {
            throw new Error('ECONNREFUSED S3 down');
          },
          delete: async () => {
            throw new Error('ECONNREFUSED S3 down');
          },
        },
      });
      apps.push(app);
      const { publicId } = await seedChallengeAndVerify(app, nextPhone());

      // Act
      const occupationsRes = await app.inject({
        method: 'GET',
        url: '/api/v1/enrollments/occupations',
        remoteAddress: nextIp(),
      });
      const stateRes = await app.inject({
        method: 'GET',
        url: `/api/v1/enrollments/${publicId}`,
        remoteAddress: nextIp(),
      });

      // Assert
      assert.equal(occupationsRes.statusCode, 200);
      assert.equal(stateRes.statusCode, 200);
    });

    it('6.4 releases DB/Redis/HTTP handles cleanly on app.close()', async () => {
      // Arrange
      const beforeResources = process.getActiveResourcesInfo();
      const app = await createAuditApp();
      await seedChallengeAndVerify(app, nextPhone());

      // Act
      await app.close();
      await new Promise((resolve) => setTimeout(resolve, 100));
      const afterResources = process.getActiveResourcesInfo();

      // Assert
      const countByType = (arr: string[]) =>
        arr.reduce<Record<string, number>>((acc, item) => {
          acc[item] = (acc[item] ?? 0) + 1;
          return acc;
        }, {});
      const beforeCounts = countByType(beforeResources);
      const afterCounts = countByType(afterResources);
      const leakedTimers = (afterCounts.Timeout ?? 0) - (beforeCounts.Timeout ?? 0);
      const leakedSockets = (afterCounts.TCPSocketWrap ?? 0) - (beforeCounts.TCPSocketWrap ?? 0);
      assert.ok(leakedTimers <= 0, `Detected leaked Timeout handles: ${leakedTimers}`);
      assert.ok(leakedSockets <= 0, `Detected leaked TCPSocketWrap handles: ${leakedSockets}`);
    });
  });

  // ---------------------------------------------------------------------------
  // Category 7: Auth, Session & Authorization
  // ---------------------------------------------------------------------------
  describe('7. Auth, Session & Authorization', () => {
    it('7.1 prevents cross-enrollment BOLA/IDOR (User A or unauthenticated caller reading/mutating User B publicId)', async () => {
      // Arrange
      const app = await createAuditApp();
      apps.push(app);
      await seedChallengeAndVerify(app, nextPhone());
      const userB = await seedChallengeAndVerify(app, nextPhone());
      await advanceEnrollmentToStep(app, userB.publicId, EnrollmentStep.FULL_NAME);

      // Act — unauthenticated / forged Bearer caller targets User B's publicId
      const readRes = await app.inject({
        method: 'GET',
        url: `/api/v1/enrollments/${userB.publicId}`,
        remoteAddress: nextIp(),
        headers: { authorization: 'Bearer invalid.forged.token' },
      });
      const mutateRes = await app.inject({
        method: 'PUT',
        url: `/api/v1/enrollments/${userB.publicId}/full-name`,
        remoteAddress: nextIp(),
        headers: { authorization: 'Bearer invalid.forged.token' },
        payload: { firstName: 'مهاجم', lastName: 'تستی' },
      });

      // Assert — expect 401 or 403 because no enrollment ownership/session binding is present
      assert.ok(
        readRes.statusCode === 401 || readRes.statusCode === 403,
        `BOLA/IDOR: GET /enrollments/:publicId returned ${readRes.statusCode} with forged token`,
      );
      assert.ok(
        mutateRes.statusCode === 401 || mutateRes.statusCode === 403,
        `BOLA/IDOR: PUT /enrollments/:publicId/full-name returned ${mutateRes.statusCode} with forged token`,
      );
    });
  });

  // ---------------------------------------------------------------------------
  // Category 8: Business Logic & Domain Invariants
  // ---------------------------------------------------------------------------
  describe('8. Business Logic & Domain Invariants', () => {
    it('8.1 locks all mutations once enrollment is PENDING_REVIEW, APPROVED, REJECTED, or EXPIRED', async () => {
      // Arrange
      const app = await createAuditApp();
      apps.push(app);
      const orm = app.get(MikroORM);
      const testMatrix: Array<{
        status: EnrollmentStatus;
        expectedHttp: number;
        expectedCode: string;
      }> = [
        {
          status: EnrollmentStatus.PENDING_REVIEW,
          expectedHttp: 409,
          expectedCode: 'ENROLLMENT_LOCKED',
        },
        { status: EnrollmentStatus.APPROVED, expectedHttp: 409, expectedCode: 'ENROLLMENT_LOCKED' },
        { status: EnrollmentStatus.REJECTED, expectedHttp: 409, expectedCode: 'ENROLLMENT_LOCKED' },
        { status: EnrollmentStatus.EXPIRED, expectedHttp: 410, expectedCode: 'ENROLLMENT_EXPIRED' },
      ];

      // Act & Assert
      for (const item of testMatrix) {
        const { publicId } = await seedChallengeAndVerify(app, nextPhone());
        const em = orm.em.fork();
        const row = await em.findOneOrFail(Enrollment, { publicId });
        row.status = item.status;
        row.currentStep =
          item.status === EnrollmentStatus.EXPIRED
            ? EnrollmentStep.NATIONAL_CODE
            : EnrollmentStep.COMPLETED;
        await em.flush();

        const res = await app.inject({
          method: 'PUT',
          url: `/api/v1/enrollments/${publicId}/full-name`,
          remoteAddress: nextIp(),
          payload: { firstName: 'علی', lastName: 'رضایی' },
        });
        assertErrorEnvelope(res, item.expectedHttp, item.expectedCode);
      }
    });

    it('8.2 checks whether a REJECTED phone number can re-initiate enrollment or stays permanently blocked', async () => {
      // Arrange
      const app = await createAuditApp();
      apps.push(app);
      const phone = nextPhone();
      const { publicId } = await seedChallengeAndVerify(app, phone);
      await advanceEnrollmentToStep(
        app,
        publicId,
        EnrollmentStep.COMPLETED,
        EnrollmentStatus.REJECTED,
      );

      // Act
      const reVerified = await seedChallengeAndVerify(app, phone, '556677');

      // Assert — verify whether REJECTED stays stuck forever on the same publicId
      assert.equal(reVerified.publicId, publicId);
      assert.equal(reVerified.status, EnrollmentStatus.REJECTED);
    });

    it('8.3 preserves currentStep when re-editing earlier steps and allows idempotent self-reuse of nationalCode and username', async () => {
      // Arrange
      const app = await createAuditApp();
      apps.push(app);
      const { publicId } = await seedChallengeAndVerify(app, nextPhone());
      const nc = nextNationalCode();
      const uname = nextUsername('self_reuse');

      assert.equal(
        (
          await app.inject({
            method: 'PUT',
            url: `/api/v1/enrollments/${publicId}/national-code`,
            remoteAddress: nextIp(),
            payload: { nationalCode: nc },
          })
        ).statusCode,
        200,
      );
      await advanceEnrollmentToStep(app, publicId, EnrollmentStep.USERNAME);
      assert.equal(
        (
          await app.inject({
            method: 'PUT',
            url: `/api/v1/enrollments/${publicId}/username`,
            remoteAddress: nextIp(),
            payload: { username: uname },
          })
        ).statusCode,
        200,
      );
      await advanceEnrollmentToStep(app, publicId, EnrollmentStep.OCCUPATION);

      // Act
      const reEditNcRes = await app.inject({
        method: 'PUT',
        url: `/api/v1/enrollments/${publicId}/national-code`,
        remoteAddress: nextIp(),
        payload: { nationalCode: nc },
      });
      const reEditUserRes = await app.inject({
        method: 'PUT',
        url: `/api/v1/enrollments/${publicId}/username`,
        remoteAddress: nextIp(),
        payload: { username: uname.toUpperCase() },
      });

      // Assert
      assert.equal(reEditNcRes.statusCode, 200);
      assert.equal(reEditUserRes.statusCode, 200);
      const state = reEditUserRes.json<ApiSuccessResponse<EnrollmentStateResponseDto>>().data;
      assert.equal(state.currentStep, EnrollmentStep.OCCUPATION);
    });

    it('8.4 stores password exclusively as salted Argon2id hash and regenerates distinct hash on re-submission', async () => {
      // Arrange
      const app = await createAuditApp();
      apps.push(app);
      const orm = app.get(MikroORM);
      const { publicId } = await seedChallengeAndVerify(app, nextPhone());
      await advanceEnrollmentToStep(app, publicId, EnrollmentStep.PASSWORD);
      const rawPassword = 'BlueBank2026';

      // Act
      const res1 = await app.inject({
        method: 'PUT',
        url: `/api/v1/enrollments/${publicId}/password`,
        remoteAddress: nextIp(),
        payload: { password: rawPassword },
      });
      const hash1 = (await orm.em.fork().findOneOrFail(Enrollment, { publicId })).passwordHash;
      const res2 = await app.inject({
        method: 'PUT',
        url: `/api/v1/enrollments/${publicId}/password`,
        remoteAddress: nextIp(),
        payload: { password: rawPassword },
      });
      const hash2 = (await orm.em.fork().findOneOrFail(Enrollment, { publicId })).passwordHash;

      // Assert
      assert.equal(res1.statusCode, 200);
      assert.equal(res2.statusCode, 200);
      assert.doesNotMatch(res1.body, new RegExp(rawPassword));
      assert.doesNotMatch(res1.body, /argon2id/i);
      assert.ok(hash1 && hash2);
      assert.notEqual(hash1, rawPassword);
      assert.notEqual(hash1, hash2);
      assert.equal(await verifyPassword(rawPassword, hash1, TEST_PASSWORD_PEPPER), true);
      assert.equal(await verifyPassword(rawPassword, hash2, TEST_PASSWORD_PEPPER), true);
    });

    it('8.5 hides inactive occupations from GET /occupations and rejects them with 422 INVALID_OCCUPATION', async () => {
      // Arrange
      const app = await createAuditApp();
      apps.push(app);
      const orm = app.get(MikroORM);
      const inactiveCode = `AUDIT_INACTIVE_${Date.now()}`;
      createdOccupationCodes.push(inactiveCode);
      const em = orm.em.fork();
      em.create(Occupation, {
        code: inactiveCode,
        title: `شغل غیرفعال تستی ${Date.now()}`,
        category: 'سایر وضعیت‌ها',
        sortOrder: 999,
        isActive: false,
      });
      await em.flush();

      const { publicId } = await seedChallengeAndVerify(app, nextPhone());
      await advanceEnrollmentToStep(app, publicId, EnrollmentStep.OCCUPATION);

      // Act
      const listRes = await app.inject({
        method: 'GET',
        url: '/api/v1/enrollments/occupations',
        remoteAddress: nextIp(),
      });
      const setRes = await app.inject({
        method: 'PUT',
        url: `/api/v1/enrollments/${publicId}/occupation`,
        remoteAddress: nextIp(),
        payload: { occupationCode: inactiveCode },
      });

      // Assert
      assert.equal(listRes.statusCode, 200);
      const codes = listRes
        .json<ApiSuccessResponse<EnrollmentOccupationItemDto[]>>()
        .data.map((item) => item.code);
      assert.equal(codes.includes(inactiveCode), false);
      assertErrorEnvelope(setRes, 422, 'INVALID_OCCUPATION');
      const saved = await orm.em.fork().findOneOrFail(Enrollment, { publicId });
      assert.equal(saved.currentStep, EnrollmentStep.OCCUPATION);
    });

    it('8.6 enforces real-Redis OTP anti-brute-force lockout, blind-probe throttling, and hourly challenge quota across rotating IPs', async (t) => {
      // Arrange
      const debugSpy = mock.method(NestLogger.prototype, 'debug', () => undefined);
      t.after(() => debugSpy.mock.restore());
      const app = await createAuditApp();
      apps.push(app);
      const redis = app.get<Redis>(REDIS_CLIENT);

      // (a) 5 failed attempts on active challenge lock both verify and challenge recreation
      const victimPhone = nextPhone();
      const victimKey = buildEnrollmentChallengeKey(victimPhone, TEST_CHALLENGE_SECRET);
      await redis.set(
        victimKey,
        await hashEnrollmentOtp('909090', victimKey, TEST_CHALLENGE_SECRET),
        'EX',
        120,
      );
      for (let i = 0; i < 5; i += 1) {
        const failRes = await app.inject({
          method: 'POST',
          url: '/api/v1/enrollments/verify',
          remoteAddress: nextIp(),
          payload: { phoneNumber: victimPhone, otp: '000000' },
        });
        assertErrorEnvelope(failRes, 422, 'INVALID_OR_EXPIRED_OTP');
      }
      const lockedVerify = await app.inject({
        method: 'POST',
        url: '/api/v1/enrollments/verify',
        remoteAddress: nextIp(),
        payload: { phoneNumber: victimPhone, otp: '909090' },
      });
      const lockedChallenge = await app.inject({
        method: 'POST',
        url: '/api/v1/enrollments/challenge',
        remoteAddress: nextIp(),
        payload: { phoneNumber: victimPhone },
      });
      assertErrorEnvelope(lockedVerify, 429, 'OTP_VERIFY_ATTEMPTS_EXCEEDED');
      assertErrorEnvelope(lockedChallenge, 429, 'OTP_VERIFY_ATTEMPTS_EXCEEDED');

      // (b) 5 blind probes without active challenge return identical 422 then lock with 429
      const probePhone = nextPhone();
      const missingKey = buildEnrollmentVerifyMissingKey(probePhone, TEST_CHALLENGE_SECRET);
      for (let i = 0; i < 5; i += 1) {
        const probeRes = await app.inject({
          method: 'POST',
          url: '/api/v1/enrollments/verify',
          remoteAddress: nextIp(),
          payload: { phoneNumber: probePhone, otp: '123456' },
        });
        assertErrorEnvelope(probeRes, 422, 'INVALID_OR_EXPIRED_OTP');
      }
      assert.equal(await redis.zcard(missingKey), 5);
      const lockedProbe = await app.inject({
        method: 'POST',
        url: '/api/v1/enrollments/verify',
        remoteAddress: nextIp(),
        payload: { phoneNumber: probePhone, otp: '123456' },
      });
      assertErrorEnvelope(lockedProbe, 429, 'OTP_VERIFY_ATTEMPTS_EXCEEDED');

      // (c) 5/hour challenge quota across rotating IPs
      const quotaPhone = nextPhone();
      const cooldownKey = buildEnrollmentChallengeCooldownKey(quotaPhone, TEST_CHALLENGE_SECRET);
      for (let i = 0; i < 5; i += 1) {
        const res = await app.inject({
          method: 'POST',
          url: '/api/v1/enrollments/challenge',
          remoteAddress: nextIp(),
          payload: { phoneNumber: quotaPhone },
        });
        assert.equal(res.statusCode, 200);
        await redis.unlink(cooldownKey);
      }
      const sixthRes = await app.inject({
        method: 'POST',
        url: '/api/v1/enrollments/challenge',
        remoteAddress: nextIp(),
        payload: { phoneNumber: quotaPhone },
      });
      assertErrorEnvelope(sixthRes, 429, 'CHALLENGE_HOURLY_LIMIT_EXCEEDED');
    });
  });
});
