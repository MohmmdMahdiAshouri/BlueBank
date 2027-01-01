import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import {
  ForeignKeyConstraintViolationException,
  UniqueConstraintViolationException,
} from '@mikro-orm/core';
import { MikroORM } from '@mikro-orm/postgresql';
import type Redis from 'ioredis';
import { Logger } from 'nestjs-pino';
import { AppModule } from '../../app.module';
import { REDIS_CLIENT } from '../../common/redis/redis.constants';
import { RedisService } from '../../common/redis/redis.service';
import { AppConfigService } from '../../config/app-config.service';
import { validateEnv, type Env } from '../../config/env.config';
import { Role } from './entities/role.entity';
import { RoleCode } from './entities/role.enums';
import { User } from './entities/user.entity';
import { UserStatus } from './entities/user.enums';

const UUID_V7_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TEST_ROLE_PREFIX = 'TEST_AUTH_';
const TEST_USERNAME_PREFIX = 'test_auth_';
const TEST_PHONE_PREFIX = '0919888';
const DUMMY_PASSWORD_HASH =
  '$argon2id$v=19$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';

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
    REDIS_KEY_PREFIX: `bluebank:e2e-auth-tables-${randomUUID()}:`,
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

async function createTestApp() {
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

async function cleanupTestRows(orm: MikroORM): Promise<void> {
  const em = orm.em.fork();
  const conn = em.getConnection();
  const testRoles = await em.find(Role, { code: { $like: `${TEST_ROLE_PREFIX}%` } });
  const testUsers = await em.find(User, {
    $or: [
      { username: { $like: `${TEST_USERNAME_PREFIX}%` } },
      { phoneNumber: { $like: `${TEST_PHONE_PREFIX}%` } },
    ],
  });

  if (testRoles.length > 0) {
    const placeholders = testRoles.map(() => '?').join(', ');
    await conn.execute(
      `delete from "user_roles" where "role_id" in (${placeholders})`,
      testRoles.map((role) => role.id),
    );
  }

  if (testUsers.length > 0) {
    const placeholders = testUsers.map(() => '?').join(', ');
    await conn.execute(
      `delete from "user_roles" where "user_id" in (${placeholders})`,
      testUsers.map((user) => user.id),
    );
    await em.nativeDelete(User, { id: { $in: testUsers.map((user) => user.id) } });
  }

  if (testRoles.length > 0) {
    await em.nativeDelete(Role, { id: { $in: testRoles.map((role) => role.id) } });
  }
}

describe('Auth tables: users, roles, and user_roles (e2e)', () => {
  let app: Awaited<ReturnType<typeof createTestApp>>;
  let orm: MikroORM;

  before(async () => {
    app = await createTestApp();
    orm = app.get(MikroORM);
    await cleanupTestRows(orm);
  });

  after(async () => {
    await cleanupTestRows(orm);

    const redisClient = app.get<Redis>(REDIS_CLIENT);
    if (redisClient.status === 'ready') {
      await app.get(RedisService).delByPattern('throttle:*');
    }

    await app.close();
  });

  it('contains the seeded default roles matching RoleCode', async () => {
    // Arrange
    const em = orm.em.fork();
    const expectedCodes = Object.values(RoleCode).sort();

    // Act
    const roles = await em.find(Role, { code: { $in: expectedCodes } });

    // Assert
    assert.deepEqual(roles.map((role) => role.code).sort(), expectedCodes);
    for (const role of roles) {
      assert.ok(role.title.trim().length > 0);
    }
  });

  it('models user_roles as a pure composite-PK junction table with NO ACTION FKs', async () => {
    // Arrange
    const em = orm.em.fork();
    const conn = em.getConnection();

    // Act
    const columns = await conn.execute<{ column_name: string }[]>(
      `select column_name
       from information_schema.columns
       where table_schema = 'public' and table_name = 'user_roles'
       order by ordinal_position`,
    );
    const primaryKeys = await conn.execute<{ attname: string }[]>(
      `select a.attname
       from pg_index i
       join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
       where i.indrelid = 'public.user_roles'::regclass and i.indisprimary
       order by array_position(i.indkey, a.attnum)`,
    );
    const foreignKeys = await conn.execute<
      { conname: string; confdeltype: string; confupdtype: string }[]
    >(
      `select conname, confdeltype, confupdtype
       from pg_constraint
       where conrelid = 'public.user_roles'::regclass and contype = 'f'
       order by conname`,
    );

    // Assert
    assert.deepEqual(
      columns.map((column) => column.column_name),
      ['user_id', 'role_id'],
    );
    assert.deepEqual(
      primaryKeys.map((pk) => pk.attname),
      ['user_id', 'role_id'],
    );
    assert.equal(foreignKeys.length, 2);
    for (const fk of foreignKeys) {
      // 'a' in pg_constraint represents NO ACTION.
      assert.equal(fk.confdeltype, 'a');
      assert.equal(fk.confupdtype, 'a');
    }
  });

  it('creates a user with two roles in one flush and loads them back with role.code', async () => {
    // Arrange
    const em = orm.em.fork();
    const firstRole = em.create(Role, {
      code: `${TEST_ROLE_PREFIX}ONE`,
      title: 'نقش آزمایشی یک',
    });
    const secondRole = em.create(Role, {
      code: `${TEST_ROLE_PREFIX}TWO`,
      title: 'نقش آزمایشی دو',
    });
    const user = em.create(User, {
      username: `${TEST_USERNAME_PREFIX}multi_role`,
      phoneNumber: `${TEST_PHONE_PREFIX}0001`,
      passwordHash: DUMMY_PASSWORD_HASH,
      nationalCode: '0013520849',
      firstName: 'علی',
      lastName: 'رضایی',
      birthDate: '1998-05-14',
    });
    user.roles.add(firstRole, secondRole);

    // Act
    await em.flush();

    const readEm = orm.em.fork();
    const loadedUser = await readEm.findOneOrFail(User, { id: user.id }, { populate: ['roles'] });
    const loadedCodes = loadedUser.roles
      .getItems()
      .map((role) => role.code)
      .sort();

    // Assert
    assert.match(loadedUser.publicId, UUID_V7_REGEX);
    assert.equal(loadedUser.status, UserStatus.ACTIVE);
    assert.equal(loadedUser.nationalCode, '0013520849');
    assert.equal(loadedUser.firstName, 'علی');
    assert.equal(loadedUser.lastName, 'رضایی');
    assert.equal(loadedUser.birthDate, '1998-05-14');
    assert.equal(loadedUser.lastLoginAt, null);
    assert.ok(loadedUser.createdAt instanceof Date);
    assert.equal(loadedUser.updatedAt, null);
    assert.equal(loadedUser.createdBy, null);
    assert.equal(loadedUser.updatedBy, null);
    assert.deepEqual(loadedCodes, [`${TEST_ROLE_PREFIX}ONE`, `${TEST_ROLE_PREFIX}TWO`]);
  });

  it('throws UniqueConstraintViolationException when granting the same role twice', async () => {
    // Arrange
    const setupEm = orm.em.fork();
    const role = setupEm.create(Role, {
      code: `${TEST_ROLE_PREFIX}DUP_GRANT`,
      title: 'نقش تکراری',
    });
    const user = setupEm.create(User, {
      username: `${TEST_USERNAME_PREFIX}dup_grant`,
      phoneNumber: `${TEST_PHONE_PREFIX}0002`,
      passwordHash: DUMMY_PASSWORD_HASH,
    });
    user.roles.add(role);
    await setupEm.flush();

    const duplicateEm = orm.em.fork();

    // Act
    let caughtError: unknown;
    try {
      await duplicateEm
        .getDriver()
        .execute(`insert into "user_roles" ("user_id", "role_id") values (?, ?)`, [
          user.id,
          role.id,
        ]);
    } catch (error) {
      caughtError = error;
    }

    // Assert
    assert.ok(caughtError instanceof UniqueConstraintViolationException);
  });

  it('throws UniqueConstraintViolationException for duplicate username, phoneNumber, nationalCode, and role code', async () => {
    // Arrange
    const setupEm = orm.em.fork();
    setupEm.create(Role, {
      code: `${TEST_ROLE_PREFIX}UNIQUE_CODE`,
      title: 'نقش یکتا',
    });
    setupEm.create(User, {
      username: `${TEST_USERNAME_PREFIX}unique_user`,
      phoneNumber: `${TEST_PHONE_PREFIX}0003`,
      passwordHash: DUMMY_PASSWORD_HASH,
      nationalCode: '0499370899',
    });
    await setupEm.flush();

    const dupUsernameEm = orm.em.fork();
    dupUsernameEm.create(User, {
      username: `${TEST_USERNAME_PREFIX}unique_user`,
      phoneNumber: `${TEST_PHONE_PREFIX}0004`,
      passwordHash: DUMMY_PASSWORD_HASH,
    });

    const dupPhoneEm = orm.em.fork();
    dupPhoneEm.create(User, {
      username: `${TEST_USERNAME_PREFIX}other_phone`,
      phoneNumber: `${TEST_PHONE_PREFIX}0003`,
      passwordHash: DUMMY_PASSWORD_HASH,
    });

    const dupNationalCodeEm = orm.em.fork();
    dupNationalCodeEm.create(User, {
      username: `${TEST_USERNAME_PREFIX}other_nid`,
      phoneNumber: `${TEST_PHONE_PREFIX}0005`,
      passwordHash: DUMMY_PASSWORD_HASH,
      nationalCode: '0499370899',
    });

    const dupRoleEm = orm.em.fork();
    dupRoleEm.create(Role, {
      code: `${TEST_ROLE_PREFIX}UNIQUE_CODE`,
      title: 'نقش تکراری',
    });

    // Act
    const errors: unknown[] = [];
    for (const candidateEm of [dupUsernameEm, dupPhoneEm, dupNationalCodeEm, dupRoleEm]) {
      try {
        await candidateEm.flush();
        errors.push(undefined);
      } catch (error) {
        errors.push(error);
      }
    }

    // Assert
    for (const error of errors) {
      assert.ok(error instanceof UniqueConstraintViolationException);
    }
  });

  it('throws ForeignKeyConstraintViolationException when deleting a role that is in use', async () => {
    // Arrange
    const setupEm = orm.em.fork();
    const role = setupEm.create(Role, {
      code: `${TEST_ROLE_PREFIX}IN_USE`,
      title: 'نقش در حال استفاده',
    });
    const user = setupEm.create(User, {
      username: `${TEST_USERNAME_PREFIX}role_in_use`,
      phoneNumber: `${TEST_PHONE_PREFIX}0006`,
      passwordHash: DUMMY_PASSWORD_HASH,
    });
    user.roles.add(role);
    await setupEm.flush();

    const deleteEm = orm.em.fork();

    // Act
    let caughtError: unknown;
    try {
      await deleteEm.nativeDelete(Role, { id: role.id });
    } catch (error) {
      caughtError = error;
    }

    // Assert
    assert.ok(caughtError instanceof ForeignKeyConstraintViolationException);
  });

  it('blocks deleting a user while roles remain granted (NO ACTION) and succeeds after detaching', async () => {
    // Arrange
    const setupEm = orm.em.fork();
    const role = setupEm.create(Role, {
      code: `${TEST_ROLE_PREFIX}NO_ACTION`,
      title: 'نقش آزمایشی عدم حذف آبشاری',
    });
    const user = setupEm.create(User, {
      username: `${TEST_USERNAME_PREFIX}no_action`,
      phoneNumber: `${TEST_PHONE_PREFIX}0007`,
      passwordHash: DUMMY_PASSWORD_HASH,
    });
    user.roles.add(role);
    await setupEm.flush();

    // Act
    const blockedDeleteEm = orm.em.fork();
    let deleteError: unknown;
    try {
      await blockedDeleteEm.nativeDelete(User, { id: user.id });
    } catch (error) {
      deleteError = error;
    }

    const detachEm = orm.em.fork();
    const userToDetach = await detachEm.findOneOrFail(
      User,
      { id: user.id },
      { populate: ['roles'] },
    );
    userToDetach.roles.removeAll();
    await detachEm.flush();

    const deleteEm = orm.em.fork();
    await deleteEm.nativeDelete(User, { id: user.id });

    const verifyEm = orm.em.fork();
    const deletedUser = await verifyEm.findOne(User, { id: user.id });
    const remainingRole = await verifyEm.findOne(Role, { id: role.id });

    // Assert
    assert.ok(deleteError instanceof ForeignKeyConstraintViolationException);
    assert.equal(deletedUser, null);
    assert.ok(remainingRole !== null);
  });
});
