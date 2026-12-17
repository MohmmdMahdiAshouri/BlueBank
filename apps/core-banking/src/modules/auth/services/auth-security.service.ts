import { randomBytes, randomUUID } from 'node:crypto';
import { EntityManager } from '@mikro-orm/postgresql';
import { HttpStatus, Injectable } from '@nestjs/common';
import {
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
  type AuthenticationResponseJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/server';
import { sha256Hex } from '../../../common/crypto/argon2id.crypto';
import { AppException } from '../../../common/exceptions/app.exception';
import { RedisService } from '../../../common/redis/redis.service';
import { AppConfigService } from '../../../config/app-config.service';
import { UsersService } from '../../users/users.service';
import { UserStatus } from '../../users/entities/user.enums';
import {
  AUTH_REDIS_KEYS,
  STEP_UP_ACTIONS,
  type StepUpActionName,
  WEBAUTHN_CHALLENGE_TTL_SECONDS,
} from '../auth.constants';
import {
  computeStepUpPayloadHash,
  extractStepUpPayloadSummary,
} from '../crypto/canonical-payload.util';
import { SecurityAuditEventType } from '../entities/auth.enums';
import { WebAuthnCredential } from '../entities/webauthn-credential.entity';
import type { AuthContext } from '../interfaces/auth-context.interface';
import type { RequestClientMeta } from './auth-session.service';
import { SecurityAuditService } from './security-audit.service';

export interface CoolingOffMetadata {
  reason: string;
  triggeredAt: string;
  expiresAt: string;
}

export interface CoolingOffStatus {
  active: boolean;
  reason?: string;
  triggeredAt?: string;
  expiresAt?: string;
}

interface StoredStepUpChallenge {
  userPublicId: string;
  sid: string;
  action: string;
  payloadHash: string;
  challenge: string;
}

const CONSUME_STEP_UP_TOKEN_LUA = `
local raw = redis.call('GET', KEYS[1])
if not raw then
  return { 'MISSING', '' }
end

local expectedOwnerPrefix = ARGV[1] .. '|' .. ARGV[2] .. '|'
if string.sub(raw, 1, string.len(expectedOwnerPrefix)) ~= expectedOwnerPrefix then
  return { 'OWNER_MISMATCH', '' }
end

local expectedActionPrefix = expectedOwnerPrefix .. ARGV[3] .. '|'
if string.sub(raw, 1, string.len(expectedActionPrefix)) ~= expectedActionPrefix then
  redis.call('UNLINK', KEYS[1])
  return { 'ACTION_MISMATCH', '' }
end

local expectedMatchPrefix = expectedActionPrefix .. ARGV[4] .. '|'
if string.sub(raw, 1, string.len(expectedMatchPrefix)) ~= expectedMatchPrefix then
  redis.call('UNLINK', KEYS[1])
  return { 'PAYLOAD_MISMATCH', '' }
end

redis.call('UNLINK', KEYS[1])
return { 'OK', raw }
`;

@Injectable()
export class AuthSecurityService {
  constructor(
    private readonly em: EntityManager,
    private readonly redisService: RedisService,
    private readonly appConfigService: AppConfigService,
    private readonly usersService: UsersService,
    private readonly securityAuditService: SecurityAuditService,
  ) {}

  async activateCoolingOff(
    userPublicId: string,
    userId: string,
    reason: string,
    clientMeta: RequestClientMeta,
    em: EntityManager = this.em,
  ): Promise<CoolingOffMetadata> {
    const ttlSeconds = this.appConfigService.get('AUTH_COOLING_OFF_TTL_SECONDS');
    const now = new Date();
    const expiresAt = new Date(now.getTime() + ttlSeconds * 1000);
    const metadata: CoolingOffMetadata = {
      reason,
      triggeredAt: now.toISOString(),
      expiresAt: expiresAt.toISOString(),
    };

    await this.redisService.set(
      `${AUTH_REDIS_KEYS.coolingOffUserPrefix}${userPublicId}`,
      metadata,
      ttlSeconds,
    );

    await this.securityAuditService.record(
      {
        userId,
        eventType: SecurityAuditEventType.COOLING_OFF_ACTIVATED,
        ipAddress: clientMeta.ipAddress,
        userAgent: clientMeta.userAgent,
        requestId: clientMeta.requestId,
        metadata: {
          reason: metadata.reason,
          triggeredAt: metadata.triggeredAt,
          expiresAt: metadata.expiresAt,
        },
      },
      em,
    );

    return metadata;
  }

  async isInCoolingOff(userPublicId: string): Promise<CoolingOffStatus> {
    const metadata = await this.redisService.get<CoolingOffMetadata>(
      `${AUTH_REDIS_KEYS.coolingOffUserPrefix}${userPublicId}`,
    );

    if (!metadata) {
      return { active: false };
    }

    const expiresAtMs = Date.parse(metadata.expiresAt);
    if (!Number.isFinite(expiresAtMs) || expiresAtMs <= Date.now()) {
      return { active: false };
    }

    return {
      active: true,
      reason: metadata.reason,
      triggeredAt: metadata.triggeredAt,
      expiresAt: metadata.expiresAt,
    };
  }

  async createStepUpChallenge(input: {
    auth: AuthContext;
    action: StepUpActionName;
    payloadSummary: Record<string, unknown>;
    clientMeta: RequestClientMeta;
  }): Promise<{ challengeId: string; options: PublicKeyCredentialRequestOptionsJSON }> {
    const user = await this.usersService.findByPublicId(input.auth.userPublicId);
    if (!user || user.status !== UserStatus.ACTIVE) {
      throw new AppException('ACCOUNT_INACTIVE', HttpStatus.FORBIDDEN, 'حساب کاربری فعال نیست');
    }

    const passkeys = await this.em.find(WebAuthnCredential, {
      user,
      revokedAt: null,
    });

    if (passkeys.length === 0) {
      throw new AppException(
        'PASSKEY_REQUIRED_FOR_STEP_UP',
        HttpStatus.UNPROCESSABLE_ENTITY,
        'برای انجام این عملیات حساس ابتدا باید یک کلید بیومتریک (Passkey) ثبت کنید',
      );
    }

    const actionConfig = STEP_UP_ACTIONS[input.action];
    const normalizedSummary = extractStepUpPayloadSummary(
      input.payloadSummary,
      actionConfig.bindFields,
    );
    const payloadHash = computeStepUpPayloadHash(input.action, normalizedSummary);

    const rpID = this.appConfigService.get('AUTH_WEBAUTHN_RP_ID');
    const options = await generateAuthenticationOptions({
      rpID,
      userVerification: 'required',
      timeout: WEBAUTHN_CHALLENGE_TTL_SECONDS * 1000,
      allowCredentials: passkeys.map((passkey) => ({
        id: passkey.credentialId,
        transports: passkey.transports,
      })),
    });

    const challengeId = randomUUID();
    const storedChallenge: StoredStepUpChallenge = {
      userPublicId: input.auth.userPublicId,
      sid: input.auth.sid,
      action: input.action,
      payloadHash,
      challenge: options.challenge,
    };

    await this.redisService.set(
      `${AUTH_REDIS_KEYS.stepUpChallengePrefix}${challengeId}`,
      storedChallenge,
      WEBAUTHN_CHALLENGE_TTL_SECONDS,
    );

    await this.securityAuditService.record({
      userId: user.id,
      sessionId: input.auth.sid,
      eventType: SecurityAuditEventType.STEP_UP_CHALLENGE_CREATED,
      ipAddress: input.clientMeta.ipAddress,
      userAgent: input.clientMeta.userAgent,
      requestId: input.clientMeta.requestId,
      metadata: { action: input.action },
    });

    return { challengeId, options };
  }

  async verifyStepUpChallenge(input: {
    auth: AuthContext;
    challengeId: string;
    response: AuthenticationResponseJSON;
    clientMeta: RequestClientMeta;
  }): Promise<{
    stepUpToken: string;
    expiresIn: number;
    action: string;
    grantedScopes: string[];
  }> {
    const rawChallenge = await this.redisService.getDelString(
      `${AUTH_REDIS_KEYS.stepUpChallengePrefix}${input.challengeId}`,
    );

    if (!rawChallenge) {
      throw new AppException(
        'STEP_UP_CHALLENGE_EXPIRED',
        HttpStatus.UNAUTHORIZED,
        'چالش تایید دومرحله‌ای منقضی شده یا نامعتبر است',
      );
    }

    const stored = JSON.parse(rawChallenge) as StoredStepUpChallenge;
    if (stored.userPublicId !== input.auth.userPublicId || stored.sid !== input.auth.sid) {
      throw new AppException(
        'STEP_UP_CHALLENGE_INVALID',
        HttpStatus.FORBIDDEN,
        'چالش تایید دومرحله‌ای متعلق به این نشست نیست',
      );
    }

    const user = await this.usersService.findByPublicId(input.auth.userPublicId);
    if (!user || user.status !== UserStatus.ACTIVE) {
      throw new AppException('ACCOUNT_INACTIVE', HttpStatus.FORBIDDEN, 'حساب کاربری فعال نیست');
    }

    const passkey = await this.em.findOne(WebAuthnCredential, {
      user,
      credentialId: input.response.id,
      revokedAt: null,
    });

    if (!passkey) {
      await this.securityAuditService.record({
        userId: user.id,
        sessionId: input.auth.sid,
        eventType: SecurityAuditEventType.STEP_UP_FAILED,
        ipAddress: input.clientMeta.ipAddress,
        userAgent: input.clientMeta.userAgent,
        requestId: input.clientMeta.requestId,
        metadata: { action: stored.action, reason: 'CREDENTIAL_NOT_FOUND' },
      });

      throw new AppException(
        'STEP_UP_VERIFICATION_FAILED',
        HttpStatus.UNAUTHORIZED,
        'اعتبارنامه بیومتریک یافت نشد یا غیرفعال است',
      );
    }

    let verification: Awaited<ReturnType<typeof verifyAuthenticationResponse>>;
    try {
      verification = await verifyAuthenticationResponse({
        response: input.response,
        expectedChallenge: stored.challenge,
        expectedOrigin: this.appConfigService.get('AUTH_WEBAUTHN_RP_ORIGINS'),
        expectedRPID: this.appConfigService.get('AUTH_WEBAUTHN_RP_ID'),
        requireUserVerification: true,
        credential: {
          id: passkey.credentialId,
          publicKey: new Uint8Array(passkey.publicKey),
          counter: passkey.counter,
          transports: passkey.transports,
        },
      });
    } catch (error) {
      const isCounterAnomaly =
        error instanceof Error && error.message.includes('Response counter value');

      await this.securityAuditService.record({
        userId: user.id,
        sessionId: input.auth.sid,
        eventType: SecurityAuditEventType.STEP_UP_FAILED,
        ipAddress: input.clientMeta.ipAddress,
        userAgent: input.clientMeta.userAgent,
        requestId: input.clientMeta.requestId,
        metadata: {
          action: stored.action,
          reason: isCounterAnomaly
            ? 'CLONED_AUTHENTICATOR_SUSPECTED'
            : 'ASSERTION_VERIFICATION_ERROR',
          previousCounter: passkey.counter,
        },
      });

      if (isCounterAnomaly) {
        throw new AppException(
          'PASSKEY_COUNTER_ANOMALY',
          HttpStatus.UNAUTHORIZED,
          'ناسازگاری شمارنده کلید امنیتی شناسایی شد',
        );
      }

      throw new AppException(
        'STEP_UP_VERIFICATION_FAILED',
        HttpStatus.UNAUTHORIZED,
        'تایید بیومتریک دومرحله‌ای ناموفق بود',
      );
    }

    if (!verification.verified || !verification.authenticationInfo.userVerified) {
      await this.securityAuditService.record({
        userId: user.id,
        sessionId: input.auth.sid,
        eventType: SecurityAuditEventType.STEP_UP_FAILED,
        ipAddress: input.clientMeta.ipAddress,
        userAgent: input.clientMeta.userAgent,
        requestId: input.clientMeta.requestId,
        metadata: { action: stored.action, reason: 'USER_VERIFICATION_REQUIRED' },
      });

      throw new AppException(
        'STEP_UP_VERIFICATION_FAILED',
        HttpStatus.UNAUTHORIZED,
        'احراز هویت بیومتریک کاربر تایید نشد',
      );
    }

    if (passkey.counter > 0 && verification.authenticationInfo.newCounter <= passkey.counter) {
      await this.securityAuditService.record({
        userId: user.id,
        sessionId: input.auth.sid,
        eventType: SecurityAuditEventType.STEP_UP_FAILED,
        ipAddress: input.clientMeta.ipAddress,
        userAgent: input.clientMeta.userAgent,
        requestId: input.clientMeta.requestId,
        metadata: {
          action: stored.action,
          reason: 'CLONED_AUTHENTICATOR_SUSPECTED',
          previousCounter: passkey.counter,
          receivedCounter: verification.authenticationInfo.newCounter,
        },
      });

      throw new AppException(
        'PASSKEY_COUNTER_ANOMALY',
        HttpStatus.UNAUTHORIZED,
        'ناسازگاری شمارنده کلید امنیتی شناسایی شد',
      );
    }

    passkey.counter = verification.authenticationInfo.newCounter;
    passkey.lastUsedAt = new Date();

    const actionConfig =
      stored.action in STEP_UP_ACTIONS
        ? STEP_UP_ACTIONS[stored.action as StepUpActionName]
        : undefined;
    const grantedScopes = [...(actionConfig?.grantedScopes ?? [])];

    const stepUpToken = randomBytes(32).toString('base64url');
    const tokenHash = sha256Hex(stepUpToken);
    const expiresIn = this.appConfigService.get('AUTH_STEP_UP_TOKEN_TTL_SECONDS');

    const serializedTokenRecord = [
      input.auth.userPublicId,
      input.auth.sid,
      stored.action,
      stored.payloadHash,
      grantedScopes.join(','),
    ].join('|');

    await this.redisService.setString(
      `${AUTH_REDIS_KEYS.stepUpTokenPrefix}${tokenHash}`,
      serializedTokenRecord,
      expiresIn,
    );

    this.securityAuditService.stage({
      userId: user.id,
      sessionId: input.auth.sid,
      eventType: SecurityAuditEventType.STEP_UP_VERIFIED,
      ipAddress: input.clientMeta.ipAddress,
      userAgent: input.clientMeta.userAgent,
      requestId: input.clientMeta.requestId,
      metadata: { action: stored.action, grantedScopes },
    });

    await this.em.flush();

    return {
      stepUpToken,
      expiresIn,
      action: stored.action,
      grantedScopes,
    };
  }

  async verifyAndConsumeStepUpToken(input: {
    token: string;
    auth: AuthContext;
    action: string;
    bindFields?: readonly string[];
    grantedScopes: readonly string[];
    requestBody: unknown;
    clientMeta: RequestClientMeta;
  }): Promise<string[]> {
    const tokenHash = sha256Hex(input.token);
    const payloadSummary = extractStepUpPayloadSummary(input.requestBody, input.bindFields);
    const expectedPayloadHash = computeStepUpPayloadHash(input.action, payloadSummary);
    const key = `${AUTH_REDIS_KEYS.stepUpTokenPrefix}${tokenHash}`;

    const [status, rawRecord] = await this.redisService.eval<[string, string]>(
      CONSUME_STEP_UP_TOKEN_LUA,
      [key],
      [input.auth.userPublicId, input.auth.sid, input.action, expectedPayloadHash],
    );

    if (status === 'MISSING') {
      throw new AppException(
        'STEP_UP_TOKEN_INVALID',
        HttpStatus.FORBIDDEN,
        'توکن تایید دومرحله‌ای نامعتبر، منقضی‌شده یا قبلاً استفاده شده است',
      );
    }

    if (status === 'OWNER_MISMATCH') {
      throw new AppException(
        'STEP_UP_TOKEN_INVALID',
        HttpStatus.FORBIDDEN,
        'توکن تایید دومرحله‌ای با نشست فعلی مطابقت ندارد',
      );
    }

    if (status === 'ACTION_MISMATCH' || status === 'PAYLOAD_MISMATCH') {
      const user = await this.usersService.findByPublicId(input.auth.userPublicId);
      await this.securityAuditService.record({
        userId: user?.id ?? null,
        sessionId: input.auth.sid,
        eventType: SecurityAuditEventType.STEP_UP_DYNAMIC_LINK_MISMATCH,
        ipAddress: input.clientMeta.ipAddress,
        userAgent: input.clientMeta.userAgent,
        requestId: input.clientMeta.requestId,
        metadata: { action: input.action, mismatchReason: status },
      });

      throw new AppException(
        'STEP_UP_DYNAMIC_LINK_MISMATCH',
        HttpStatus.FORBIDDEN,
        'اطلاعات عملیات با تاییدیه بیومتریک صادرشده مطابقت ندارد؛ لطفاً عملیات را مجدداً تایید کنید',
        { action: input.action },
      );
    }

    const parts = rawRecord.split('|');
    const tokenScopes = (parts[4] ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    return tokenScopes.length > 0 ? tokenScopes : [...input.grantedScopes];
  }
}
