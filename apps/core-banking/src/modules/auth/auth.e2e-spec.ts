import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { RequestMethod, VersioningType } from '@nestjs/common';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { MikroORM } from '@mikro-orm/postgresql';
import type Redis from 'ioredis';
import { SignJWT } from 'jose';
import { Logger } from 'nestjs-pino';
import { AppModule } from '../../app.module';
import { hashPassword } from '../../common/crypto/argon2id.crypto';
import { REDIS_CLIENT } from '../../common/redis/redis.constants';
import { RedisService } from '../../common/redis/redis.service';
import type { ApiErrorResponse, ApiSuccessResponse } from '../../common/result/api-result.types';
import { AppConfigService } from '../../config/app-config.service';
import { validateEnv, type Env } from '../../config/env.config';
import {
  JWT_ACCESS_TOKEN_TTL_SECONDS,
  JWT_ALGORITHM,
  JWT_AUDIENCE,
  JWT_ISSUER,
} from './auth.constants';
import { Role } from './entities/role.entity';
import { RoleCode } from './entities/role.enums';
import { User } from './entities/user.entity';
import { UserStatus } from './entities/user.enums';
import type { AuthMeResponseDto, LoginResponseDto } from './schemas/auth.schema';

const TEST_USERNAME_PREFIX = 'test_login_';
const TEST_PHONE_PREFIX = '0919777';
const TEST_PASSWORD = 'BlueBankLogin2027!';
const TEST_PEPPER = 'bluebank-e2e-login-password-pepper-32chars!';
const TEST_JWT_SECRET = 'bluebank-e2e-login-jwt-secret-key-32bytes!!';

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
    REDIS_KEY_PREFIX: `bluebank:e2e-auth-login-${randomUUID()}:`,
    THROTTLE_SHORT_TTL_SECONDS: 1,
    THROTTLE_SHORT_LIMIT: 100,
    THROTTLE_SHORT_BLOCK_SECONDS: 300,
    THROTTLE_LONG_TTL_MINUTES: 1,
    THROTTLE_LONG_LIMIT: 1000,
    THROTTLE_LONG_BLOCK_SECONDS: 3600,
    ENROLLMENT_CHALLENGE_SECRET: 'bluebank-test-enrollment-challenge-secret-32chars',
    AUTH_PASSWORD_PEPPER: TEST_PEPPER,
    JWT_SECRET: TEST_JWT_SECRET,
  };

  return {
    get: <K extends keyof Env>(key: K): Env[K] => values[key],
  };
}

async function createTestApp(): Promise<NestFastifyApplication> {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  })
    .overrideProvider(AppConfigService)
    .useValue(createMockConfigService())
    .compile();

  const app = moduleRef.createNestApplication<NestFastifyApplication>(
    new FastifyAdapter({ logger: false }),
    { bufferLogs: true },
  );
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

async function cleanupTestUsers(orm: MikroORM): Promise<void> {
  const em = orm.em.fork();
  const conn = em.getConnection();
  const testUsers = await em.find(User, {
    $or: [
      { username: { $like: `${TEST_USERNAME_PREFIX}%` } },
      { phoneNumber: { $like: `${TEST_PHONE_PREFIX}%` } },
    ],
  });

  if (testUsers.length === 0) {
    return;
  }

  const placeholders = testUsers.map(() => '?').join(', ');
  await conn.execute(
    `delete from "user_roles" where "user_id" in (${placeholders})`,
    testUsers.map((user) => user.id),
  );
  await em.nativeDelete(User, { id: { $in: testUsers.map((user) => user.id) } });
}

describe('Auth login & JWT guard (e2e)', () => {
  let app: NestFastifyApplication;
  let orm: MikroORM;
  let activeUserPublicId: string;
  let activeUsername: string;
  let disabledUsername: string;

  before(async () => {
    app = await createTestApp();
    orm = app.get(MikroORM);
    await cleanupTestUsers(orm);

    const em = orm.em.fork();
    const customerRole = await em.findOneOrFail(Role, { code: RoleCode.CUSTOMER });
    const adminRole = await em.findOneOrFail(Role, { code: RoleCode.ADMIN });
    const passwordHash = await hashPassword(TEST_PASSWORD, TEST_PEPPER);

    activeUsername = `${TEST_USERNAME_PREFIX}active`;
    disabledUsername = `${TEST_USERNAME_PREFIX}disabled`;

    const activeUser = em.create(User, {
      username: activeUsername,
      phoneNumber: `${TEST_PHONE_PREFIX}0001`,
      passwordHash,
      firstName: 'سارا',
      lastName: 'محمدی',
      nationalCode: '0013520849',
      status: UserStatus.ACTIVE,
    });
    activeUser.roles.add(customerRole, adminRole);

    const disabledUser = em.create(User, {
      username: disabledUsername,
      phoneNumber: `${TEST_PHONE_PREFIX}0002`,
      passwordHash,
      status: UserStatus.DISABLED,
    });
    disabledUser.roles.add(customerRole);

    await em.flush();
    activeUserPublicId = activeUser.publicId;
  });

  after(async () => {
    await cleanupTestUsers(orm);

    const redisClient = app.get<Redis>(REDIS_CLIENT);
    if (redisClient.status === 'ready') {
      await app.get(RedisService).delByPattern('throttle:*');
    }

    await app.close();
  });

  it('logs in, updates lastLoginAt, and returns public user info from GET /auth/me', async () => {
    // Arrange
    const loginPayload = {
      username: activeUsername.toUpperCase(),
      password: TEST_PASSWORD,
    };

    // Act
    const loginResponse = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: loginPayload,
    });
    const loginBody = loginResponse.json<ApiSuccessResponse<LoginResponseDto>>();

    const meResponse = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: {
        authorization: `Bearer ${loginBody.data.accessToken}`,
      },
    });
    const meBody = meResponse.json<ApiSuccessResponse<AuthMeResponseDto>>();

    const checkEm = orm.em.fork();
    const persistedUser = await checkEm.findOneOrFail(User, { publicId: activeUserPublicId });

    // Assert
    assert.equal(loginResponse.statusCode, 200);
    assert.equal(loginBody.success, true);
    assert.equal(typeof loginBody.data.accessToken, 'string');
    assert.ok(loginBody.data.accessToken.length > 0);
    assert.equal(loginBody.data.expiresIn, JWT_ACCESS_TOKEN_TTL_SECONDS);
    assert.ok(persistedUser.lastLoginAt instanceof Date);

    assert.equal(meResponse.statusCode, 200);
    assert.equal(meBody.success, true);
    assert.deepEqual(meBody.data.publicId, activeUserPublicId);
    assert.equal(meBody.data.username, activeUsername);
    assert.equal(meBody.data.firstName, 'سارا');
    assert.equal(meBody.data.lastName, 'محمدی');
    assert.deepEqual([...meBody.data.roles].sort(), [RoleCode.ADMIN, RoleCode.CUSTOMER]);
    assert.deepEqual(Object.keys(meBody.data).sort(), [
      'firstName',
      'lastName',
      'publicId',
      'roles',
      'username',
    ]);
  });

  it('rejects GET /auth/me with 401 AUTH_TOKEN_INVALID when token is missing, malformed, tampered, or expired', async () => {
    // Arrange
    const nowSeconds = Math.floor(Date.now() / 1000);
    const expiredToken = await new SignJWT({ roles: [RoleCode.CUSTOMER] })
      .setProtectedHeader({ alg: JWT_ALGORITHM })
      .setSubject(activeUserPublicId)
      .setIssuer(JWT_ISSUER)
      .setAudience(JWT_AUDIENCE)
      .setIssuedAt(nowSeconds - 3600)
      .setExpirationTime(nowSeconds - 60)
      .sign(new TextEncoder().encode(TEST_JWT_SECRET));

    const headerCases: Array<Record<string, string>> = [
      {},
      { authorization: 'Bearer not-a-valid-jwt' },
      { authorization: 'Basic dXNlcjpwYXNz' },
      { authorization: `Bearer ${expiredToken}` },
    ];

    // Act
    const responses = [];
    for (const headers of headerCases) {
      responses.push(
        await app.inject({
          method: 'GET',
          url: '/api/v1/auth/me',
          headers,
        }),
      );
    }

    // Assert
    for (const response of responses) {
      assert.equal(response.statusCode, 401);
      const body = response.json<ApiErrorResponse>();
      assert.equal(body.success, false);
      assert.equal(body.error.code, 'AUTH_TOKEN_INVALID');
    }
  });

  it('returns identical 401 INVALID_CREDENTIALS for wrong password and unknown username', async () => {
    // Arrange
    const wrongPasswordRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: {
        username: activeUsername,
        password: 'WrongPassword123',
      },
    });
    const unknownUserRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: {
        username: `${TEST_USERNAME_PREFIX}missing`,
        password: TEST_PASSWORD,
      },
    });

    // Act
    const wrongPasswordBody = wrongPasswordRes.json<ApiErrorResponse>();
    const unknownUserBody = unknownUserRes.json<ApiErrorResponse>();

    // Assert
    assert.equal(wrongPasswordRes.statusCode, 401);
    assert.equal(unknownUserRes.statusCode, 401);
    assert.equal(wrongPasswordBody.error.code, 'INVALID_CREDENTIALS');
    assert.equal(unknownUserBody.error.code, 'INVALID_CREDENTIALS');
    assert.equal(wrongPasswordBody.message, unknownUserBody.message);
  });

  it('returns 403 USER_DISABLED when a disabled user signs in with valid credentials', async () => {
    // Arrange
    const payload = {
      username: disabledUsername,
      password: TEST_PASSWORD,
    };

    // Act
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload,
    });
    const body = response.json<ApiErrorResponse>();

    // Assert
    assert.equal(response.statusCode, 403);
    assert.equal(body.success, false);
    assert.equal(body.error.code, 'USER_DISABLED');
  });
});
