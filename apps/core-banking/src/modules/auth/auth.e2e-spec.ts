import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createHash,
  createSign,
  generateKeyPairSync,
  randomBytes,
  randomUUID,
  type KeyObject,
} from 'node:crypto';
import { EntityManager } from '@mikro-orm/postgresql';
import fastifyCookie from '@fastify/cookie';
import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  RequestMethod,
  VersioningType,
} from '@nestjs/common';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server';
import { calculateJwkThumbprint, exportJWK, SignJWT, type JWK } from 'jose';
import type Redis from 'ioredis';
import { Logger } from 'nestjs-pino';
import { AppModule } from '../../app.module';
import { hashPassword } from '../../common/crypto/argon2id.crypto';
import { REDIS_CLIENT } from '../../common/redis/redis.constants';
import { RedisService } from '../../common/redis/redis.service';
import type { ApiErrorResponse, ApiSuccessResponse } from '../../common/result/api-result.types';
import { AppConfigService } from '../../config/app-config.service';
import { validateEnv, type Env } from '../../config/env.config';
import { EnrollmentApprovalService } from '../enrollments/services/enrollment-approval.service';
import { Enrollment } from '../enrollments/entities/enrollment.entity';
import { EnrollmentStatus, EnrollmentStep } from '../enrollments/entities/enrollment.enums';
import { Occupation } from '../enrollments/entities/occupation.entity';
import { User } from '../users/entities/user.entity';
import { SMS_PROVIDER_TOKEN } from './auth.constants';
import { BlockDuringCoolingOff } from './decorators/block-during-cooling-off.decorator';
import { RequireScopes } from './decorators/require-scopes.decorator';
import { RequireStepUp } from './decorators/require-step-up.decorator';
import { AuthCredential } from './entities/auth-credential.entity';
import { AuthSession } from './entities/auth-session.entity';
import { AuthSessionStatus, SecurityAuditEventType } from './entities/auth.enums';
import { SecurityAuditLog } from './entities/security-audit-log.entity';
import { WebAuthnCredential } from './entities/webauthn-credential.entity';
import type { SmsOtpPurpose, SmsProvider } from './interfaces/sms-provider.interface';
import type {
  AuthTokenResponseDto,
  ForgotPasswordVerifyResponseDto,
  ForgotUsernameVerifyResponseDto,
  PasskeyItemResponseDto,
  StepUpTokenResponseDto,
  WebAuthnChallengeOptionsResponseDto,
} from './schemas/auth-response.schema';

const TEST_ORIGIN = 'http://localhost:3000';
const TEST_RP_ID = 'localhost';
const TEST_HOST = '127.0.0.1:4000';
const TEST_PASSWORD_PEPPER = 'bluebank-e2e-password-pepper-32-chars!!';
const TEST_OTP_SECRET = 'bluebank-e2e-auth-otp-secret-32-chars!!';

@Controller('probe-transfers')
class TransferSecurityProbeController {
  @Post('execute')
  @HttpCode(HttpStatus.OK)
  @RequireStepUp('TRANSFER_EXECUTE')
  @RequireScopes('transfers:execute')
  executeTransfer(@Body() body: { amount: number; destinationAccount: string; currency: string }) {
    return { executed: true, amount: body.amount, destinationAccount: body.destinationAccount };
  }

  @Post('execute-cooling-protected')
  @HttpCode(HttpStatus.OK)
  @BlockDuringCoolingOff()
  @RequireScopes('transfers:initiate')
  executeCoolingProtected(@Body() body: { amount: number }) {
    return { initiated: true, amount: body.amount };
  }

  @Post('elevated-scope-only')
  @HttpCode(HttpStatus.OK)
  @RequireScopes('transfers:execute')
  elevatedScopeOnly() {
    return { ok: true };
  }
}

interface CapturedSms {
  phoneNumber: string;
  otp?: string;
  purpose?: SmsOtpPurpose;
  usernameReminder?: string;
}

class SpySmsProvider implements SmsProvider {
  readonly messages: CapturedSms[] = [];

  async sendOtp(phoneNumber: string, code: string, purpose: SmsOtpPurpose): Promise<void> {
    await Promise.resolve();
    this.messages.push({ phoneNumber, otp: code, purpose });
  }

  async sendUsernameReminder(phoneNumber: string, username: string): Promise<void> {
    await Promise.resolve();
    this.messages.push({ phoneNumber, usernameReminder: username });
  }
}

interface VirtualPasskeyAuthenticator {
  credentialId: string;
  privateKey: KeyObject;
  publicKey: KeyObject;
  counter: number;
}

async function createVirtualPasskey(): Promise<VirtualPasskeyAuthenticator> {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  await Promise.resolve();
  return {
    credentialId: randomBytes(32).toString('base64url'),
    privateKey,
    publicKey,
    counter: 0,
  };
}

async function buildRegistrationResponse(
  authenticator: VirtualPasskeyAuthenticator,
  challenge: string,
): Promise<RegistrationResponseJSON> {
  const jwk = await exportJWK(authenticator.publicKey);
  const x = Buffer.from(jwk.x!, 'base64url');
  const y = Buffer.from(jwk.y!, 'base64url');

  // CBOR map: { 1: 2 (EC2), 3: -7 (ES256), -1: 1 (P-256), -2: x, -3: y }
  const cosePublicKey = Buffer.concat([
    Buffer.from([0xa5]),
    Buffer.from([0x01, 0x02]),
    Buffer.from([0x03, 0x26]),
    Buffer.from([0x20, 0x01]),
    Buffer.from([0x21, 0x58, 0x20]),
    x,
    Buffer.from([0x22, 0x58, 0x20]),
    y,
  ]);

  const credIdBuf = Buffer.from(authenticator.credentialId, 'base64url');
  const rpIdHash = createHash('sha256').update(TEST_RP_ID, 'utf8').digest();
  const flags = Buffer.from([0x45]); // UP (0x01) + UV (0x04) + AT (0x40)
  const signCount = Buffer.alloc(4);
  signCount.writeUInt32BE(authenticator.counter, 0);
  const aaguid = Buffer.alloc(16);
  const credIdLen = Buffer.alloc(2);
  credIdLen.writeUInt16BE(credIdBuf.length, 0);

  const authData = Buffer.concat([
    rpIdHash,
    flags,
    signCount,
    aaguid,
    credIdLen,
    credIdBuf,
    cosePublicKey,
  ]);

  // CBOR map: { "fmt": "none", "attStmt": {}, "authData": authData }
  const cborBytesHeader =
    authData.length < 256
      ? Buffer.from([0x58, authData.length])
      : Buffer.from([0x59, (authData.length >> 8) & 0xff, authData.length & 0xff]);

  const attestationObject = Buffer.concat([
    Buffer.from([0xa3]),
    Buffer.from([0x63]),
    Buffer.from('fmt', 'utf8'),
    Buffer.from([0x64]),
    Buffer.from('none', 'utf8'),
    Buffer.from([0x67]),
    Buffer.from('attStmt', 'utf8'),
    Buffer.from([0xa0]),
    Buffer.from([0x68]),
    Buffer.from('authData', 'utf8'),
    cborBytesHeader,
    authData,
  ]);

  const clientDataJSON = Buffer.from(
    JSON.stringify({
      type: 'webauthn.create',
      challenge,
      origin: TEST_ORIGIN,
      crossOrigin: false,
    }),
    'utf8',
  );

  return {
    id: authenticator.credentialId,
    rawId: authenticator.credentialId,
    type: 'public-key',
    authenticatorAttachment: 'platform',
    clientExtensionResults: {},
    response: {
      clientDataJSON: clientDataJSON.toString('base64url'),
      attestationObject: attestationObject.toString('base64url'),
      transports: ['internal'],
    },
  };
}

function buildAuthenticationResponse(
  authenticator: VirtualPasskeyAuthenticator,
  challenge: string,
  overrideCounter?: number,
): AuthenticationResponseJSON {
  if (overrideCounter === undefined) {
    authenticator.counter += 1;
  }
  const counterValue = overrideCounter ?? authenticator.counter;

  const rpIdHash = createHash('sha256').update(TEST_RP_ID, 'utf8').digest();
  const flags = Buffer.from([0x05]); // UP (0x01) + UV (0x04)
  const signCount = Buffer.alloc(4);
  signCount.writeUInt32BE(counterValue, 0);
  const authenticatorData = Buffer.concat([rpIdHash, flags, signCount]);

  const clientDataJSON = Buffer.from(
    JSON.stringify({
      type: 'webauthn.get',
      challenge,
      origin: TEST_ORIGIN,
      crossOrigin: false,
    }),
    'utf8',
  );
  const clientDataHash = createHash('sha256').update(clientDataJSON).digest();

  const signature = createSign('SHA256')
    .update(Buffer.concat([authenticatorData, clientDataHash]))
    .sign(authenticator.privateKey);

  return {
    id: authenticator.credentialId,
    rawId: authenticator.credentialId,
    type: 'public-key',
    authenticatorAttachment: 'platform',
    clientExtensionResults: {},
    response: {
      clientDataJSON: clientDataJSON.toString('base64url'),
      authenticatorData: authenticatorData.toString('base64url'),
      signature: signature.toString('base64url'),
    },
  };
}

interface DpopClientKey {
  privateKey: KeyObject;
  publicJwk: JWK;
  jkt: string;
}

async function createDpopClientKey(): Promise<DpopClientKey> {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const publicJwk = await exportJWK(publicKey);
  const jkt = await calculateJwkThumbprint(publicJwk, 'sha256');
  return { privateKey, publicJwk, jkt };
}

async function signDpopProof(
  key: DpopClientKey,
  method: string,
  path: string,
  options: { accessToken?: string; jti?: string } = {},
): Promise<string> {
  const ath = options.accessToken
    ? createHash('sha256').update(options.accessToken, 'utf8').digest('base64url')
    : undefined;

  return new SignJWT({
    jti: options.jti ?? randomUUID(),
    htm: method.toUpperCase(),
    htu: `http://${TEST_HOST}${path}`,
    ...(ath ? { ath } : {}),
  })
    .setProtectedHeader({ alg: 'ES256', typ: 'dpop+jwt', jwk: key.publicJwk })
    .setIssuedAt()
    .sign(key.privateKey);
}

function extractCookieValue(setCookieHeader: string | string[] | undefined, cookieName: string) {
  const headers = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : setCookieHeader
      ? [setCookieHeader]
      : [];

  for (const header of headers) {
    if (header.startsWith(`${cookieName}=`)) {
      const valuePart = header.slice(cookieName.length + 1).split(';')[0];
      return { value: valuePart, rawHeader: header };
    }
  }

  return null;
}

describe('AuthModule Security & Enrollment Integration (e2e)', () => {
  let app: NestFastifyApplication;
  let smsSpy: SpySmsProvider;
  let redisPrefix: string;
  const createdPhones: string[] = [];

  function createMockConfigService(prefix: string): AppConfigService {
    const values: Env = {
      ...validateEnv({}),
      NODE_ENV: 'development',
      HOST: '127.0.0.1',
      PORT: 4000,
      CLIENT_URL: TEST_ORIGIN,
      PANEL_URL: 'http://localhost:3001',
      CORS_ORIGINS: [TEST_ORIGIN],
      TRUST_PROXY: 'loopback',
      LOG_LEVEL: 'silent',
      DATABASE_URL: 'postgresql://bluebank:bluebank@localhost:5432/bluebank',
      REDIS_KEY_PREFIX: prefix,
      THROTTLE_SHORT_TTL_SECONDS: 1,
      THROTTLE_SHORT_LIMIT: 500,
      THROTTLE_LONG_TTL_MINUTES: 1,
      THROTTLE_LONG_LIMIT: 5000,
      AUTH_PASSWORD_PEPPER: TEST_PASSWORD_PEPPER,
      AUTH_OTP_SECRET: TEST_OTP_SECRET,
      AUTH_COOKIE_SECURE: false,
      AUTH_WEBAUTHN_RP_ID: TEST_RP_ID,
      AUTH_WEBAUTHN_RP_ORIGINS: [TEST_ORIGIN],
      AUTH_COOLING_OFF_TTL_SECONDS: 86_400,
    };

    return {
      get: <K extends keyof Env>(key: K): Env[K] => values[key],
    } as unknown as AppConfigService;
  }

  async function seedApprovedCustomer(options?: {
    phoneNumber?: string;
    username?: string;
    password?: string;
  }) {
    const suffix = String(Math.floor(10_000_000 + Math.random() * 89_999_999));
    const phoneNumber = options?.phoneNumber ?? `091${suffix}`;
    const username = options?.username ?? `user_${suffix}`;
    const password = options?.password ?? 'CustomerPass#2026';
    createdPhones.push(phoneNumber);

    const em = app.get(EntityManager).fork();
    const passwordHash = await hashPassword(password, TEST_PASSWORD_PEPPER);
    const engineerOccupation = await em.findOneOrFail(Occupation, { code: 'ENGINEER' });

    const enrollment = em.create(Enrollment, {
      phoneNumber,
      nationalCode: `${suffix}12`.slice(0, 10),
      firstName: 'محمد',
      lastName: 'احمدی',
      birthDate: '1994-03-21',
      username,
      passwordHash,
      occupation: engineerOccupation,
      videoKey: `videos/${suffix}.mp4`,
      status: EnrollmentStatus.PENDING_REVIEW,
      currentStep: EnrollmentStep.COMPLETED,
    });
    await em.flush();

    const approvalService = app.get(EnrollmentApprovalService);
    const provisioned = await approvalService.approveAndProvision(enrollment.publicId);

    return {
      phoneNumber,
      username,
      password,
      enrollmentPublicId: enrollment.publicId,
      user: provisioned.user,
      credential: provisioned.credential,
    };
  }

  beforeEach(async () => {
    redisPrefix = `bluebank:e2e-auth-${randomUUID()}:`;
    smsSpy = new SpySmsProvider();

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [TransferSecurityProbeController],
    })
      .overrideProvider(AppConfigService)
      .useValue(createMockConfigService(redisPrefix))
      .overrideProvider(SMS_PROVIDER_TOKEN)
      .useValue(smsSpy)
      .compile();

    app = moduleRef.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter({ logger: false, trustProxy: 'loopback' }),
      { bufferLogs: true },
    );
    await app.register(fastifyCookie);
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
  });

  afterEach(async () => {
    const redisClient = app.get<Redis>(REDIS_CLIENT);
    if (redisClient.status === 'ready') {
      await app.get(RedisService).delByPattern('*');
    }

    if (createdPhones.length > 0) {
      const em = app.get(EntityManager).fork();
      const users = await em.find(User, { phoneNumber: { $in: createdPhones } });
      const userIds = users.map((u) => u.id);

      if (userIds.length > 0) {
        await em.nativeDelete(SecurityAuditLog, { userId: { $in: userIds } });
        await em.nativeDelete(AuthSession, { user: { $in: userIds } });
        await em.nativeDelete(WebAuthnCredential, { user: { $in: userIds } });
        await em.nativeDelete(AuthCredential, { user: { $in: userIds } });
        await em.nativeDelete(User, { id: { $in: userIds } });
      }
      await em.nativeDelete(Enrollment, { phoneNumber: { $in: createdPhones } });
      createdPhones.length = 0;
    }

    await app.close();
  });

  it('provisions User & AuthCredential from approved Enrollment, logs in with DPoP + cookie, and rejects DPoP replay', async () => {
    // Arrange
    const seeded = await seedApprovedCustomer();
    const dpopKey = await createDpopClientKey();
    const loginPath = '/api/v1/auth/login';
    const sessionsPath = '/api/v1/auth/sessions';
    const loginDpop = await signDpopProof(dpopKey, 'POST', loginPath);

    // Act
    const loginRes = await app.inject({
      method: 'POST',
      url: loginPath,
      headers: { host: TEST_HOST, dpop: loginDpop },
      payload: { username: seeded.username, password: seeded.password },
    });

    const loginBody = loginRes.json<ApiSuccessResponse<AuthTokenResponseDto>>();
    const refreshCookie = extractCookieValue(loginRes.headers['set-cookie'], 'bb_rt');
    const reusedJti = `replay-jti-${randomUUID()}`;
    const firstSessionsDpop = await signDpopProof(dpopKey, 'GET', sessionsPath, {
      accessToken: loginBody.data.accessToken,
      jti: reusedJti,
    });

    const firstSessionsRes = await app.inject({
      method: 'GET',
      url: sessionsPath,
      headers: {
        host: TEST_HOST,
        authorization: `DPoP ${loginBody.data.accessToken}`,
        dpop: firstSessionsDpop,
      },
    });

    const replaySessionsRes = await app.inject({
      method: 'GET',
      url: sessionsPath,
      headers: {
        host: TEST_HOST,
        authorization: `DPoP ${loginBody.data.accessToken}`,
        dpop: firstSessionsDpop,
      },
    });

    const wrongKey = await createDpopClientKey();
    const wrongKeyDpop = await signDpopProof(wrongKey, 'GET', sessionsPath, {
      accessToken: loginBody.data.accessToken,
    });
    const wrongKeyRes = await app.inject({
      method: 'GET',
      url: sessionsPath,
      headers: {
        host: TEST_HOST,
        authorization: `DPoP ${loginBody.data.accessToken}`,
        dpop: wrongKeyDpop,
      },
    });

    // Assert
    assert.equal(loginRes.statusCode, 200);
    assert.equal(loginBody.data.tokenType, 'DPoP');
    assert.equal(loginBody.data.userPublicId, seeded.user.publicId);
    assert.ok(refreshCookie);
    assert.match(refreshCookie.rawHeader, /HttpOnly/i);
    assert.match(refreshCookie.rawHeader, /SameSite=Strict/i);
    assert.match(refreshCookie.rawHeader, /Path=\/api\/v1\/auth\/refresh/);

    assert.equal(firstSessionsRes.statusCode, 200);
    assert.equal(replaySessionsRes.statusCode, 401);
    assert.equal(replaySessionsRes.json<ApiErrorResponse>().error.code, 'DPOP_REPLAY_DETECTED');
    assert.equal(wrongKeyRes.statusCode, 401);
    assert.equal(wrongKeyRes.json<ApiErrorResponse>().error.code, 'DPOP_KEY_MISMATCH');
  });

  it('detects refresh token reuse, marks entire family COMPROMISED in Postgres, and revokes active sids in Redis', async () => {
    // Arrange
    const seeded = await seedApprovedCustomer();
    const dpopKey = await createDpopClientKey();
    const loginPath = '/api/v1/auth/login';
    const refreshPath = '/api/v1/auth/refresh';
    const sessionsPath = '/api/v1/auth/sessions';

    const loginRes = await app.inject({
      method: 'POST',
      url: loginPath,
      headers: { host: TEST_HOST, dpop: await signDpopProof(dpopKey, 'POST', loginPath) },
      payload: { username: seeded.username, password: seeded.password },
    });
    const originalCookie = extractCookieValue(loginRes.headers['set-cookie'], 'bb_rt')!;

    const refreshRes = await app.inject({
      method: 'POST',
      url: refreshPath,
      headers: {
        host: TEST_HOST,
        cookie: `bb_rt=${originalCookie.value}`,
        dpop: await signDpopProof(dpopKey, 'POST', refreshPath),
      },
    });
    const rotatedBody = refreshRes.json<ApiSuccessResponse<AuthTokenResponseDto>>();

    // Act — Attacker replays the OLD refresh token
    const reuseRes = await app.inject({
      method: 'POST',
      url: refreshPath,
      headers: {
        host: TEST_HOST,
        cookie: `bb_rt=${originalCookie.value}`,
        dpop: await signDpopProof(dpopKey, 'POST', refreshPath),
      },
    });

    const postReuseAccessRes = await app.inject({
      method: 'GET',
      url: sessionsPath,
      headers: {
        host: TEST_HOST,
        authorization: `DPoP ${rotatedBody.data.accessToken}`,
        dpop: await signDpopProof(dpopKey, 'GET', sessionsPath, {
          accessToken: rotatedBody.data.accessToken,
        }),
      },
    });

    // Assert
    assert.equal(refreshRes.statusCode, 200);
    assert.equal(reuseRes.statusCode, 401);
    assert.equal(reuseRes.json<ApiErrorResponse>().error.code, 'TOKEN_REUSE_DETECTED');
    assert.equal(postReuseAccessRes.statusCode, 401);
    assert.equal(postReuseAccessRes.json<ApiErrorResponse>().error.code, 'TOKEN_REVOKED');

    const em = app.get(EntityManager).fork();
    const sessions = await em.find(AuthSession, { user: seeded.user });
    assert.equal(sessions.length, 2);
    for (const s of sessions) {
      assert.equal(s.status, AuthSessionStatus.COMPROMISED);
    }

    const reuseAudit = await em.findOne(SecurityAuditLog, {
      userId: seeded.user.id,
      eventType: SecurityAuditEventType.TOKEN_REUSE_DETECTED,
    });
    assert.ok(reuseAudit);

    const redisClient = app.get<Redis>(REDIS_CLIENT);
    const revokedFlag = await redisClient.get(`revoked:sid:${rotatedBody.data.sid}`);
    assert.equal(revokedFlag, '1');
  });

  it('enforces ScopesGuard, WebAuthn Step-Up Dynamic Linking, Cooling-Off on passkey registration, and counter anti-cloning', async () => {
    // Arrange
    const seeded = await seedApprovedCustomer();
    const dpopKey = await createDpopClientKey();
    const authenticator = await createVirtualPasskey();

    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: {
        host: TEST_HOST,
        dpop: await signDpopProof(dpopKey, 'POST', '/api/v1/auth/login'),
      },
      payload: { username: seeded.username, password: seeded.password },
    });
    const accessToken = loginRes.json<ApiSuccessResponse<AuthTokenResponseDto>>().data.accessToken;

    // 1. Register WebAuthn Passkey
    const regOptionsPath = '/api/v1/auth/passkeys/register/options';
    const regOptsRes = await app.inject({
      method: 'POST',
      url: regOptionsPath,
      headers: {
        host: TEST_HOST,
        authorization: `DPoP ${accessToken}`,
        dpop: await signDpopProof(dpopKey, 'POST', regOptionsPath, { accessToken }),
      },
    });
    const regOpts = regOptsRes.json<ApiSuccessResponse<WebAuthnChallengeOptionsResponseDto>>().data;
    const regResponse = await buildRegistrationResponse(
      authenticator,
      regOpts.options.challenge as string,
    );

    const regVerifyPath = '/api/v1/auth/passkeys/register/verify';
    const regVerifyRes = await app.inject({
      method: 'POST',
      url: regVerifyPath,
      headers: {
        host: TEST_HOST,
        authorization: `DPoP ${accessToken}`,
        dpop: await signDpopProof(dpopKey, 'POST', regVerifyPath, { accessToken }),
      },
      payload: {
        challengeId: regOpts.challengeId,
        deviceName: 'Pixel 9 Pro',
        response: regResponse,
      },
    });
    assert.equal(regVerifyRes.statusCode, 200);
    assert.equal(
      regVerifyRes.json<ApiSuccessResponse<PasskeyItemResponseDto>>().data.deviceName,
      'Pixel 9 Pro',
    );

    // 2. ScopesGuard check (missing elevated scope)
    const elevatedOnlyPath = '/api/v1/probe-transfers/elevated-scope-only';
    const insufficientScopeRes = await app.inject({
      method: 'POST',
      url: elevatedOnlyPath,
      headers: {
        host: TEST_HOST,
        authorization: `DPoP ${accessToken}`,
        dpop: await signDpopProof(dpopKey, 'POST', elevatedOnlyPath, { accessToken }),
      },
    });
    assert.equal(insufficientScopeRes.statusCode, 403);
    assert.equal(insufficientScopeRes.json<ApiErrorResponse>().error.code, 'INSUFFICIENT_SCOPE');

    // 3. CoolingOffGuard check right after passkey registration
    const coolingPath = '/api/v1/probe-transfers/execute-cooling-protected';
    const coolingBlockedRes = await app.inject({
      method: 'POST',
      url: coolingPath,
      headers: {
        host: TEST_HOST,
        authorization: `DPoP ${accessToken}`,
        dpop: await signDpopProof(dpopKey, 'POST', coolingPath, { accessToken }),
      },
      payload: { amount: 250_000 },
    });
    assert.equal(coolingBlockedRes.statusCode, 403);
    const coolingErr = coolingBlockedRes.json<ApiErrorResponse>();
    assert.equal(coolingErr.error.code, 'ACCOUNT_IN_COOLING_OFF');
    assert.ok((coolingErr.error.details as { expiresAt?: string }).expiresAt);

    // 4. Step-Up missing token -> 403 STEP_UP_REQUIRED
    const transferPath = '/api/v1/probe-transfers/execute';
    const stepUpRequiredRes = await app.inject({
      method: 'POST',
      url: transferPath,
      headers: {
        host: TEST_HOST,
        authorization: `DPoP ${accessToken}`,
        dpop: await signDpopProof(dpopKey, 'POST', transferPath, { accessToken }),
      },
      payload: { amount: 100_000, destinationAccount: 'IR111', currency: 'IRR' },
    });
    assert.equal(stepUpRequiredRes.statusCode, 403);
    assert.equal(stepUpRequiredRes.json<ApiErrorResponse>().error.code, 'STEP_UP_REQUIRED');

    // 5. Step-Up Dynamic Linking mismatch when amount changes after verification
    const stepUpChallengePath = '/api/v1/auth/step-up/challenge';
    const stepUpVerifyPath = '/api/v1/auth/step-up/verify';
    const suChalRes = await app.inject({
      method: 'POST',
      url: stepUpChallengePath,
      headers: {
        host: TEST_HOST,
        authorization: `DPoP ${accessToken}`,
        dpop: await signDpopProof(dpopKey, 'POST', stepUpChallengePath, { accessToken }),
      },
      payload: {
        action: 'TRANSFER_EXECUTE',
        payloadSummary: { amount: 100_000, destinationAccount: 'IR111', currency: 'IRR' },
      },
    });
    const suChal = suChalRes.json<ApiSuccessResponse<WebAuthnChallengeOptionsResponseDto>>().data;
    const suVerRes = await app.inject({
      method: 'POST',
      url: stepUpVerifyPath,
      headers: {
        host: TEST_HOST,
        authorization: `DPoP ${accessToken}`,
        dpop: await signDpopProof(dpopKey, 'POST', stepUpVerifyPath, { accessToken }),
      },
      payload: {
        challengeId: suChal.challengeId,
        response: buildAuthenticationResponse(authenticator, suChal.options.challenge as string),
      },
    });
    const tamperedStepUpToken =
      suVerRes.json<ApiSuccessResponse<StepUpTokenResponseDto>>().data.stepUpToken;

    // Act — tamper amount 100_000 -> 9_999_999
    const tamperedTransferRes = await app.inject({
      method: 'POST',
      url: transferPath,
      headers: {
        host: TEST_HOST,
        authorization: `DPoP ${accessToken}`,
        dpop: await signDpopProof(dpopKey, 'POST', transferPath, { accessToken }),
        'x-step-up-token': tamperedStepUpToken,
      },
      payload: { amount: 9_999_999, destinationAccount: 'IR111', currency: 'IRR' },
    });

    // 6. Fresh Step-Up token with exact payload -> succeeds ONCE, 2nd use rejected
    const suChal2Res = await app.inject({
      method: 'POST',
      url: stepUpChallengePath,
      headers: {
        host: TEST_HOST,
        authorization: `DPoP ${accessToken}`,
        dpop: await signDpopProof(dpopKey, 'POST', stepUpChallengePath, { accessToken }),
      },
      payload: {
        action: 'TRANSFER_EXECUTE',
        payloadSummary: { amount: 100_000, destinationAccount: 'IR111', currency: 'IRR' },
      },
    });
    const suChal2 = suChal2Res.json<ApiSuccessResponse<WebAuthnChallengeOptionsResponseDto>>().data;
    const suVer2Res = await app.inject({
      method: 'POST',
      url: stepUpVerifyPath,
      headers: {
        host: TEST_HOST,
        authorization: `DPoP ${accessToken}`,
        dpop: await signDpopProof(dpopKey, 'POST', stepUpVerifyPath, { accessToken }),
      },
      payload: {
        challengeId: suChal2.challengeId,
        response: buildAuthenticationResponse(authenticator, suChal2.options.challenge as string),
      },
    });
    const validStepUpToken =
      suVer2Res.json<ApiSuccessResponse<StepUpTokenResponseDto>>().data.stepUpToken;

    const validTransferRes = await app.inject({
      method: 'POST',
      url: transferPath,
      headers: {
        host: TEST_HOST,
        authorization: `DPoP ${accessToken}`,
        dpop: await signDpopProof(dpopKey, 'POST', transferPath, { accessToken }),
        'x-step-up-token': validStepUpToken,
      },
      payload: { amount: 100_000, destinationAccount: 'IR111', currency: 'IRR' },
    });

    const replayStepUpRes = await app.inject({
      method: 'POST',
      url: transferPath,
      headers: {
        host: TEST_HOST,
        authorization: `DPoP ${accessToken}`,
        dpop: await signDpopProof(dpopKey, 'POST', transferPath, { accessToken }),
        'x-step-up-token': validStepUpToken,
      },
      payload: { amount: 100_000, destinationAccount: 'IR111', currency: 'IRR' },
    });

    // 7. Passwordless Passkey login & cloned authenticator counter check
    const pkLoginOptsRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/passkeys/login/options',
      headers: { host: TEST_HOST },
      payload: { username: seeded.username },
    });
    const pkLoginOpts =
      pkLoginOptsRes.json<ApiSuccessResponse<WebAuthnChallengeOptionsResponseDto>>().data;
    const pkLoginVerifyRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/passkeys/login/verify',
      headers: {
        host: TEST_HOST,
        dpop: await signDpopProof(dpopKey, 'POST', '/api/v1/auth/passkeys/login/verify'),
      },
      payload: {
        challengeId: pkLoginOpts.challengeId,
        response: buildAuthenticationResponse(
          authenticator,
          pkLoginOpts.options.challenge as string,
        ),
      },
    });

    const clonedOptsRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/passkeys/login/options',
      headers: { host: TEST_HOST },
      payload: { username: seeded.username },
    });
    const clonedOpts =
      clonedOptsRes.json<ApiSuccessResponse<WebAuthnChallengeOptionsResponseDto>>().data;
    const clonedAttemptRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/passkeys/login/verify',
      headers: {
        host: TEST_HOST,
        dpop: await signDpopProof(dpopKey, 'POST', '/api/v1/auth/passkeys/login/verify'),
      },
      payload: {
        challengeId: clonedOpts.challengeId,
        // Stale counter (1 <= stored 3) simulates a cloned authenticator
        response: buildAuthenticationResponse(
          authenticator,
          clonedOpts.options.challenge as string,
          1,
        ),
      },
    });

    // Assert
    assert.equal(tamperedTransferRes.statusCode, 403);
    assert.equal(
      tamperedTransferRes.json<ApiErrorResponse>().error.code,
      'STEP_UP_DYNAMIC_LINK_MISMATCH',
    );
    assert.equal(validTransferRes.statusCode, 200);
    assert.equal(replayStepUpRes.statusCode, 403);
    assert.equal(replayStepUpRes.json<ApiErrorResponse>().error.code, 'STEP_UP_TOKEN_INVALID');

    assert.equal(pkLoginVerifyRes.statusCode, 200);
    assert.equal(clonedAttemptRes.statusCode, 401);
    assert.equal(clonedAttemptRes.json<ApiErrorResponse>().error.code, 'PASSKEY_COUNTER_ANOMALY');
  });

  it('supports phone-based forgot-username and forgot-password with anti-enumeration, revokes all sessions, and activates 24h Cooling-Off', async () => {
    // Arrange
    const seeded = await seedApprovedCustomer({ username: 'sara_bluebank' });
    const dpopKey = await createDpopClientKey();
    const loginPath = '/api/v1/auth/login';
    const sessionsPath = '/api/v1/auth/sessions';

    const loginRes = await app.inject({
      method: 'POST',
      url: loginPath,
      headers: { host: TEST_HOST, dpop: await signDpopProof(dpopKey, 'POST', loginPath) },
      payload: { username: seeded.username, password: seeded.password },
    });
    const activeToken = loginRes.json<ApiSuccessResponse<AuthTokenResponseDto>>().data.accessToken;

    // Act — Forgot Username (unknown vs registered phone return identical 200)
    const unknownForgotRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/recovery/forgot-username',
      headers: { host: TEST_HOST },
      payload: { phoneNumber: '09120000001' },
    });
    const knownForgotRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/recovery/forgot-username',
      headers: { host: TEST_HOST },
      payload: { phoneNumber: seeded.phoneNumber },
    });
    const usernameOtpMsg = smsSpy.messages.find((m) => m.purpose === 'RECOVERY_USERNAME');
    assert.ok(usernameOtpMsg?.otp);
    const verifyUsernameRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/recovery/forgot-username/verify',
      headers: { host: TEST_HOST },
      payload: { phoneNumber: seeded.phoneNumber, otp: usernameOtpMsg.otp },
    });

    // Act — Forgot Password -> OTP -> Reset -> Revoke all sessions + Cooling-Off
    const forgotPwRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/recovery/forgot-password',
      headers: { host: TEST_HOST },
      payload: { phoneNumber: seeded.phoneNumber },
    });
    const pwOtpMsg = smsSpy.messages.find((m) => m.purpose === 'RECOVERY_PASSWORD');
    assert.ok(pwOtpMsg?.otp);
    const verifyPwRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/recovery/forgot-password/verify',
      headers: { host: TEST_HOST },
      payload: { phoneNumber: seeded.phoneNumber, otp: pwOtpMsg.otp },
    });
    const resetToken =
      verifyPwRes.json<ApiSuccessResponse<ForgotPasswordVerifyResponseDto>>().data.resetToken;

    const confirmPwRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/recovery/forgot-password/confirm',
      headers: { host: TEST_HOST },
      payload: { resetToken, newPassword: 'BrandNewPass#2027' },
    });

    const oldSessionAccessRes = await app.inject({
      method: 'GET',
      url: sessionsPath,
      headers: {
        host: TEST_HOST,
        authorization: `DPoP ${activeToken}`,
        dpop: await signDpopProof(dpopKey, 'GET', sessionsPath, { accessToken: activeToken }),
      },
    });

    const newLoginRes = await app.inject({
      method: 'POST',
      url: loginPath,
      headers: { host: TEST_HOST, dpop: await signDpopProof(dpopKey, 'POST', loginPath) },
      payload: { username: seeded.username, password: 'BrandNewPass#2027' },
    });
    const newToken = newLoginRes.json<ApiSuccessResponse<AuthTokenResponseDto>>().data.accessToken;
    const coolingCheckRes = await app.inject({
      method: 'POST',
      url: '/api/v1/probe-transfers/execute-cooling-protected',
      headers: {
        host: TEST_HOST,
        authorization: `DPoP ${newToken}`,
        dpop: await signDpopProof(
          dpopKey,
          'POST',
          '/api/v1/probe-transfers/execute-cooling-protected',
          { accessToken: newToken },
        ),
      },
      payload: { amount: 50_000 },
    });

    // Assert
    assert.equal(unknownForgotRes.statusCode, 200);
    assert.equal(knownForgotRes.statusCode, 200);
    assert.equal(
      unknownForgotRes.json<ApiSuccessResponse<null>>().message,
      knownForgotRes.json<ApiSuccessResponse<null>>().message,
    );
    assert.equal(verifyUsernameRes.statusCode, 200);
    const verifyUsernameBody =
      verifyUsernameRes.json<ApiSuccessResponse<ForgotUsernameVerifyResponseDto>>();
    assert.equal(verifyUsernameBody.data.sentViaSms, true);
    assert.equal(verifyUsernameBody.data.maskedUsername, 'sa*********nk');

    assert.equal(forgotPwRes.statusCode, 200);
    assert.equal(verifyPwRes.statusCode, 200);
    assert.equal(confirmPwRes.statusCode, 200);
    assert.equal(oldSessionAccessRes.statusCode, 401);
    assert.equal(oldSessionAccessRes.json<ApiErrorResponse>().error.code, 'TOKEN_REVOKED');

    assert.equal(newLoginRes.statusCode, 200);
    assert.equal(coolingCheckRes.statusCode, 403);
    assert.equal(coolingCheckRes.json<ApiErrorResponse>().error.code, 'ACCOUNT_IN_COOLING_OFF');

    const redisClient = app.get<Redis>(REDIS_CLIENT);
    const coolingKey = `cooldown:user:${seeded.user.publicId}`;
    const coolingRaw = await redisClient.get(coolingKey);
    const coolingTtl = await redisClient.ttl(coolingKey);
    assert.ok(coolingRaw);
    assert.ok(coolingTtl > 86_000 && coolingTtl <= 86_400);
  });

  it('serves raw RFC 7517 JWKS keys bypassing the ResultInterceptor envelope', async () => {
    // Arrange & Act
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/.well-known/jwks.json',
    });
    const body = res.json<{ keys: Array<{ kid?: string; alg?: string; kty?: string }> }>();

    // Assert
    assert.equal(res.statusCode, 200);
    assert.ok(Array.isArray(body.keys));
    assert.equal(body.keys.length, 1);
    assert.equal(body.keys[0].kid, 'bluebank-dev-eddsa-1');
    assert.equal(body.keys[0].alg, 'EdDSA');
    assert.equal('success' in body, false);
  });

  it('persists failedLoginAttempts and locks account after 5 invalid logins, and invalidates recovery OTP after 3 wrong attempts', async () => {
    // Arrange
    const seeded = await seedApprovedCustomer();
    const dpopKey = await createDpopClientKey();
    const loginPath = '/api/v1/auth/login';
    const loginStatuses: number[] = [];
    const loginCodes: string[] = [];

    // Act — 5 failed login attempts + 1 valid password attempt from a different IP while locked
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const res = await app.inject({
        method: 'POST',
        url: loginPath,
        headers: {
          host: TEST_HOST,
          'x-forwarded-for': '203.0.113.10',
          dpop: await signDpopProof(dpopKey, 'POST', loginPath),
        },
        payload: { username: seeded.username, password: 'WrongPassword#999' },
      });
      loginStatuses.push(res.statusCode);
      loginCodes.push(res.json<ApiErrorResponse>().error.code);
    }

    const lockedValidPasswordRes = await app.inject({
      method: 'POST',
      url: loginPath,
      headers: {
        host: TEST_HOST,
        'x-forwarded-for': '203.0.113.11',
        dpop: await signDpopProof(dpopKey, 'POST', loginPath),
      },
      payload: { username: seeded.username, password: seeded.password },
    });
    loginStatuses.push(lockedValidPasswordRes.statusCode);
    loginCodes.push(lockedValidPasswordRes.json<ApiErrorResponse>().error.code);

    // Act — 4 recovery OTP attempts (3 wrong + 1 locked)
    await app.inject({
      method: 'POST',
      url: '/api/v1/auth/recovery/forgot-password',
      headers: { host: TEST_HOST },
      payload: { phoneNumber: seeded.phoneNumber },
    });
    const pwOtpMsg = smsSpy.messages.find((m) => m.purpose === 'RECOVERY_PASSWORD');
    assert.ok(pwOtpMsg?.otp);
    const wrongOtp = pwOtpMsg.otp === '000000' ? '111111' : '000000';
    const otpVerifyStatuses: number[] = [];
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const candidateOtp = attempt === 3 ? pwOtpMsg.otp : wrongOtp;
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/recovery/forgot-password/verify',
        headers: { host: TEST_HOST },
        payload: { phoneNumber: seeded.phoneNumber, otp: candidateOtp },
      });
      otpVerifyStatuses.push(res.statusCode);
    }

    // Assert
    assert.deepEqual(loginStatuses, [401, 401, 401, 401, 429, 429]);
    assert.deepEqual(loginCodes, [
      'INVALID_CREDENTIALS',
      'INVALID_CREDENTIALS',
      'INVALID_CREDENTIALS',
      'INVALID_CREDENTIALS',
      'ACCOUNT_LOCKED',
      'ACCOUNT_LOCKED',
    ]);

    const em = app.get(EntityManager).fork();
    const cred = await em.findOneOrFail(AuthCredential, { user: seeded.user });
    assert.equal(cred.failedLoginAttempts, 5);
    assert.ok(cred.lockedUntil);

    assert.deepEqual(otpVerifyStatuses, [422, 422, 422, 429]);
  });
});
