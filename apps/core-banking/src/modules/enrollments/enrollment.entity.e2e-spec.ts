import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@mikro-orm/nestjs';
import { UniqueConstraintViolationException } from '@mikro-orm/core';
import { EntityRepository, MikroORM } from '@mikro-orm/postgresql';
import type Redis from 'ioredis';
import { Logger } from 'nestjs-pino';
import { AppModule } from '../../app.module';
import { REDIS_CLIENT } from '../../common/redis/redis.constants';
import { RedisService } from '../../common/redis/redis.service';
import { AppConfigService } from '../../config/app-config.service';
import { validateEnv, type Env } from '../../config/env.config';
import { Enrollment } from './entities/enrollment.entity';
import { EnrollmentStatus, EnrollmentStep } from './entities/enrollment.enums';

interface EnrollmentRawRow {
  id: string;
  created_at: string;
  updated_at: string | null;
  created_by: string | null;
  updated_by: string | null;
  phone_number: string;
}

const BIGINT_STRING_REGEX = /^\d+$/;

function createMockConfigService(): {
  get: <K extends keyof Env>(key: K) => Env[K];
} {
  const values: Env = {
    ...validateEnv({}),
    NODE_ENV: 'development',
    HOST: '127.0.0.1',
    PORT: 4000,
    CLIENT_URL: 'http://localhost:3000',
    PANEL_URL: 'http://localhost:3001',
    CORS_ORIGINS: ['https://allowed.example'],
    TRUST_PROXY: false,
    BODY_LIMIT: 1024 * 1024,
    LOG_LEVEL: 'silent',
    DATABASE_URL: 'postgresql://bluebank:bluebank@localhost:5432/bluebank',
    REDIS_HOST: 'localhost',
    REDIS_PORT: 6379,
    REDIS_PASSWORD: undefined,
    REDIS_DB: 0,
    REDIS_KEY_PREFIX: `bluebank:e2e-enrollment-${randomUUID()}:`,
    THROTTLE_SHORT_TTL_SECONDS: 1,
    THROTTLE_SHORT_LIMIT: 100,
    THROTTLE_SHORT_BLOCK_SECONDS: 300,
    THROTTLE_LONG_TTL_MINUTES: 1,
    THROTTLE_LONG_LIMIT: 1000,
    THROTTLE_LONG_BLOCK_SECONDS: 3600,
    ENROLLMENT_CHALLENGE_SECRET: 'bluebank-test-enrollment-challenge-secret-32chars',
  };

  return {
    get: <K extends keyof Env>(key: K): Env[K] => values[key],
  };
}

async function createTestModule() {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  })
    .overrideProvider(AppConfigService)
    .useValue(createMockConfigService())
    .compile();

  const app = moduleRef.createNestApplication();
  app.useLogger(app.get(Logger));
  await app.init();

  return app;
}

describe('Enrollment entity & BaseEntity audit fields (e2e)', () => {
  const createdIds: string[] = [];
  let app: Awaited<ReturnType<typeof createTestModule>> | undefined;

  afterEach(async () => {
    if (!app) {
      return;
    }

    const orm = app.get(MikroORM);
    if (createdIds.length > 0) {
      const em = orm.em.fork();
      await em.nativeDelete(Enrollment, { id: { $in: createdIds } });
      createdIds.length = 0;
    }

    const redisClient = app.get<Redis>(REDIS_CLIENT);
    if (redisClient.status === 'ready') {
      await app.get(RedisService).delByPattern('throttle:*');
    }

    await app.close();
    app = undefined;
  });

  it('registers Enrollment without creating a BaseEntity table, populates defaults, and enforces partial unique phone_number index', async () => {
    // Arrange
    app = await createTestModule();
    const orm = app.get(MikroORM);
    const repo = app.get<EntityRepository<Enrollment>>(getRepositoryToken(Enrollment));
    const em = orm.em.fork();

    // Act
    const tables = await em
      .getConnection()
      .execute<{ tablename: string }[]>(
        `SELECT tablename FROM pg_tables WHERE schemaname = 'public'`,
      );
    const first = em.create(Enrollment, { phoneNumber: '09121234567' });
    await em.flush();
    createdIds.push(first.id);

    const duplicateEm = orm.em.fork();
    duplicateEm.create(Enrollment, { phoneNumber: '09121234567' });
    let duplicateError: unknown;
    try {
      await duplicateEm.flush();
    } catch (error) {
      duplicateError = error;
    }

    const expireEm = orm.em.fork();
    const firstToExpire = await expireEm.findOneOrFail(Enrollment, { id: first.id });
    firstToExpire.status = EnrollmentStatus.EXPIRED;
    await expireEm.flush();

    const afterExpiryEm = orm.em.fork();
    const second = afterExpiryEm.create(Enrollment, { phoneNumber: '09121234567' });
    await afterExpiryEm.flush();
    createdIds.push(second.id);

    // Assert
    const tableNames = tables.map((row) => row.tablename);
    assert.ok(repo instanceof EntityRepository);
    assert.ok(tableNames.includes('enrollments'));
    assert.equal(tableNames.includes('base_entity'), false);
    assert.equal(typeof first.id, 'string');
    assert.equal(typeof second.id, 'string');
    assert.match(first.id, BIGINT_STRING_REGEX);
    assert.match(second.id, BIGINT_STRING_REGEX);
    assert.notEqual(first.id, second.id);
    assert.match(
      first.publicId,
      /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
    assert.ok(first.expiresAt instanceof Date);
    assert.ok(first.expiresAt.getTime() > first.createdAt.getTime());
    assert.equal(first.status, EnrollmentStatus.INITIAL);
    assert.equal(first.currentStep, EnrollmentStep.NATIONAL_CODE);
    assert.equal(first.version, 1);
    assert.ok(duplicateError instanceof UniqueConstraintViolationException);
    assert.notEqual(second.publicId, first.publicId);
    assert.equal(JSON.stringify({ id: first.id }), JSON.stringify({ id: first.id }));
  });

  it('sets createdAt on creation and leaves updatedAt, createdBy, and updatedBy as null', async () => {
    // Arrange
    app = await createTestModule();
    const orm = app.get(MikroORM);
    const em = orm.em.fork();

    // Act
    const enrollment = em.create(Enrollment, { phoneNumber: '09121234567' });
    await em.flush();
    createdIds.push(enrollment.id);

    const readEm = orm.em.fork();
    const loaded = await readEm.findOneOrFail(Enrollment, { id: enrollment.id });
    const [rawRow] = await readEm
      .getConnection()
      .execute<EnrollmentRawRow[]>(
        `SELECT id, created_at, updated_at, created_by, updated_by, phone_number FROM enrollments WHERE id = ?`,
        [enrollment.id],
      );

    // Assert
    assert.ok(rawRow);
    assert.equal(rawRow.id, enrollment.id);
    assert.equal(rawRow.phone_number, '09121234567');
    assert.equal(rawRow.updated_at, null);
    assert.equal(rawRow.created_by, null);
    assert.equal(rawRow.updated_by, null);
    assert.ok(loaded.createdAt instanceof Date);
    assert.equal(loaded.updatedAt, null);
    assert.equal(loaded.createdBy, null);
    assert.equal(loaded.updatedBy, null);
    assert.ok(!Number.isNaN(Date.parse(rawRow.created_at)));
  });

  it('sets updatedAt on update while keeping createdAt unchanged and createdBy/updatedBy null', async () => {
    // Arrange
    app = await createTestModule();
    const orm = app.get(MikroORM);
    const createEm = orm.em.fork();
    const enrollment = createEm.create(Enrollment, { phoneNumber: '09121234567' });
    await createEm.flush();
    createdIds.push(enrollment.id);
    const initialCreatedAt = enrollment.createdAt;

    await delay(15);

    // Act
    const updateEm = orm.em.fork();
    const loadedForUpdate = await updateEm.findOneOrFail(Enrollment, { id: enrollment.id });
    loadedForUpdate.phoneNumber = '09129999999';
    await updateEm.flush();

    const readEm = orm.em.fork();
    const loaded = await readEm.findOneOrFail(Enrollment, { id: enrollment.id });
    const [rawRow] = await readEm
      .getConnection()
      .execute<EnrollmentRawRow[]>(
        `SELECT id, created_at, updated_at, created_by, updated_by, phone_number FROM enrollments WHERE id = ?`,
        [enrollment.id],
      );

    // Assert
    assert.ok(rawRow);
    assert.equal(rawRow.phone_number, '09129999999');
    assert.equal(rawRow.created_by, null);
    assert.equal(rawRow.updated_by, null);
    assert.ok(rawRow.updated_at !== null);
    assert.equal(loaded.createdBy, null);
    assert.equal(loaded.updatedBy, null);
    assert.equal(loaded.createdAt.getTime(), initialCreatedAt.getTime());
    assert.ok(loaded.updatedAt instanceof Date);
    assert.ok(loaded.updatedAt.getTime() > initialCreatedAt.getTime());
    assert.equal(new Date(rawRow.created_at).getTime(), initialCreatedAt.getTime());
    assert.ok(new Date(rawRow.updated_at).getTime() > initialCreatedAt.getTime());
  });
});
