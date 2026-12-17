import { randomUUID } from 'node:crypto';
import { EntityManager } from '@mikro-orm/postgresql';
import { HttpStatus, Injectable } from '@nestjs/common';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { AppException } from '../../../common/exceptions/app.exception';
import { RedisService } from '../../../common/redis/redis.service';
import { AppConfigService } from '../../../config/app-config.service';
import { UserStatus } from '../../users/entities/user.enums';
import { UsersService } from '../../users/users.service';
import {
  AUTH_BASELINE_SCOPES,
  AUTH_REDIS_KEYS,
  WEBAUTHN_CHALLENGE_TTL_SECONDS,
} from '../auth.constants';
import { AuthCredential } from '../entities/auth-credential.entity';
import { SecurityAuditEventType } from '../entities/auth.enums';
import { WebAuthnCredential } from '../entities/webauthn-credential.entity';
import type { AuthContext } from '../interfaces/auth-context.interface';
import type { AuthTokenResponseDto, PasskeyItemResponseDto } from '../schemas/auth-response.schema';
import { AuthSecurityService } from './auth-security.service';
import { AuthSessionService, type RequestClientMeta } from './auth-session.service';
import { SecurityAuditService } from './security-audit.service';

interface StoredWebAuthnChallenge {
  mode: 'registration' | 'authentication';
  challenge: string;
  userPublicId: string | null;
  sid: string | null;
}

@Injectable()
export class PasskeyService {
  constructor(
    private readonly em: EntityManager,
    private readonly redisService: RedisService,
    private readonly appConfigService: AppConfigService,
    private readonly usersService: UsersService,
    private readonly authSessionService: AuthSessionService,
    private readonly authSecurityService: AuthSecurityService,
    private readonly securityAuditService: SecurityAuditService,
  ) {}

  async generateRegisterOptions(auth: AuthContext): Promise<{
    challengeId: string;
    options: PublicKeyCredentialCreationOptionsJSON;
  }> {
    const user = await this.usersService.findByPublicId(auth.userPublicId);
    if (!user || user.status !== UserStatus.ACTIVE) {
      throw new AppException('ACCOUNT_INACTIVE', HttpStatus.FORBIDDEN, 'حساب کاربری فعال نیست');
    }

    const credential = await this.em.findOne(AuthCredential, { user });
    if (!credential) {
      throw new AppException(
        'CREDENTIAL_NOT_FOUND',
        HttpStatus.NOT_FOUND,
        'اطلاعات احراز هویت کاربر یافت نشد',
      );
    }

    const existingPasskeys = await this.em.find(WebAuthnCredential, {
      user,
      revokedAt: null,
    });

    const displayName =
      [user.firstName, user.lastName].filter(Boolean).join(' ').trim() || credential.username;

    const options = await generateRegistrationOptions({
      rpName: this.appConfigService.get('AUTH_WEBAUTHN_RP_NAME'),
      rpID: this.appConfigService.get('AUTH_WEBAUTHN_RP_ID'),
      userName: credential.username,
      userID: new Uint8Array(Buffer.from(user.publicId, 'utf8')),
      userDisplayName: displayName,
      timeout: WEBAUTHN_CHALLENGE_TTL_SECONDS * 1000,
      attestationType: 'none',
      excludeCredentials: existingPasskeys.map((passkey) => ({
        id: passkey.credentialId,
        transports: passkey.transports,
      })),
      authenticatorSelection: {
        residentKey: 'preferred',
        userVerification: 'required',
        authenticatorAttachment: 'platform',
      },
    });

    const challengeId = randomUUID();
    const challengePayload: StoredWebAuthnChallenge = {
      mode: 'registration',
      challenge: options.challenge,
      userPublicId: user.publicId,
      sid: auth.sid,
    };

    await this.redisService.set(
      `${AUTH_REDIS_KEYS.webAuthnChallengePrefix}${challengeId}`,
      challengePayload,
      WEBAUTHN_CHALLENGE_TTL_SECONDS,
    );

    return { challengeId, options };
  }

  async verifyRegister(input: {
    auth: AuthContext;
    challengeId: string;
    deviceName: string;
    response: RegistrationResponseJSON;
    clientMeta: RequestClientMeta;
  }): Promise<PasskeyItemResponseDto> {
    const rawChallenge = await this.redisService.getDelString(
      `${AUTH_REDIS_KEYS.webAuthnChallengePrefix}${input.challengeId}`,
    );

    if (!rawChallenge) {
      throw new AppException(
        'WEBAUTHN_CHALLENGE_EXPIRED',
        HttpStatus.UNAUTHORIZED,
        'چالش ثبت کلید بیومتریک منقضی یا نامعتبر است',
      );
    }

    const stored = JSON.parse(rawChallenge) as StoredWebAuthnChallenge;
    if (
      stored.mode !== 'registration' ||
      stored.userPublicId !== input.auth.userPublicId ||
      stored.sid !== input.auth.sid
    ) {
      throw new AppException(
        'WEBAUTHN_CHALLENGE_INVALID',
        HttpStatus.FORBIDDEN,
        'چالش ثبت کلید بیومتریک متعلق به این نشست نیست',
      );
    }

    const user = await this.usersService.findByPublicId(input.auth.userPublicId);
    if (!user || user.status !== UserStatus.ACTIVE) {
      throw new AppException('ACCOUNT_INACTIVE', HttpStatus.FORBIDDEN, 'حساب کاربری فعال نیست');
    }

    let verification: Awaited<ReturnType<typeof verifyRegistrationResponse>>;
    try {
      verification = await verifyRegistrationResponse({
        response: input.response,
        expectedChallenge: stored.challenge,
        expectedOrigin: this.appConfigService.get('AUTH_WEBAUTHN_RP_ORIGINS'),
        expectedRPID: this.appConfigService.get('AUTH_WEBAUTHN_RP_ID'),
        requireUserVerification: true,
      });
    } catch {
      throw new AppException(
        'PASSKEY_REGISTRATION_FAILED',
        HttpStatus.UNAUTHORIZED,
        'اعتبارسنجی کلید بیومتریک ناموفق بود',
      );
    }

    if (!verification.verified || !verification.registrationInfo.userVerified) {
      throw new AppException(
        'PASSKEY_REGISTRATION_FAILED',
        HttpStatus.UNAUTHORIZED,
        'تایید هویت بیومتریک دستگاه انجام نشد',
      );
    }

    const { credential, credentialDeviceType, credentialBackedUp, aaguid } =
      verification.registrationInfo;

    const existing = await this.em.findOne(WebAuthnCredential, {
      credentialId: credential.id,
    });
    if (existing) {
      throw new AppException(
        'PASSKEY_ALREADY_REGISTERED',
        HttpStatus.CONFLICT,
        'این کلید بیومتریک قبلاً ثبت شده است',
      );
    }

    const created = this.em.create(WebAuthnCredential, {
      user,
      credentialId: credential.id,
      publicKey: Buffer.from(credential.publicKey),
      counter: credential.counter,
      transports: credential.transports ?? [],
      deviceType: credentialDeviceType,
      backedUp: credentialBackedUp,
      aaguid: aaguid || null,
      deviceName: input.deviceName,
    });

    await this.em.flush();

    await this.securityAuditService.record({
      userId: user.id,
      sessionId: input.auth.sid,
      eventType: SecurityAuditEventType.PASSKEY_REGISTERED,
      ipAddress: input.clientMeta.ipAddress,
      userAgent: input.clientMeta.userAgent,
      requestId: input.clientMeta.requestId,
      metadata: {
        credentialId: created.credentialId,
        deviceName: created.deviceName,
        deviceType: created.deviceType,
      },
    });

    await this.authSecurityService.activateCoolingOff(
      user.publicId,
      user.id,
      'PASSKEY_REGISTERED',
      input.clientMeta,
    );

    return {
      credentialId: created.credentialId,
      deviceName: created.deviceName,
      deviceType: created.deviceType,
      backedUp: created.backedUp,
      createdAt: created.createdAt.toISOString(),
      lastUsedAt: created.lastUsedAt ? created.lastUsedAt.toISOString() : null,
    };
  }

  async generateLoginOptions(username?: string): Promise<{
    challengeId: string;
    options: PublicKeyCredentialRequestOptionsJSON;
  }> {
    let targetUserPublicId: string | null = null;
    let allowCredentials: Array<{ id: string; transports?: string[] }> | undefined;

    if (username) {
      const credential = await this.em.findOne(
        AuthCredential,
        { username: username.trim().toLowerCase() },
        { populate: ['user'] },
      );

      if (credential && credential.user.status === UserStatus.ACTIVE) {
        const passkeys = await this.em.find(WebAuthnCredential, {
          user: credential.user,
          revokedAt: null,
        });

        if (passkeys.length > 0) {
          targetUserPublicId = credential.user.publicId;
          allowCredentials = passkeys.map((passkey) => ({
            id: passkey.credentialId,
            transports: passkey.transports,
          }));
        }
      }
    }

    const options = await generateAuthenticationOptions({
      rpID: this.appConfigService.get('AUTH_WEBAUTHN_RP_ID'),
      userVerification: 'required',
      timeout: WEBAUTHN_CHALLENGE_TTL_SECONDS * 1000,
      ...(allowCredentials ? { allowCredentials } : {}),
    });

    const challengeId = randomUUID();
    const challengePayload: StoredWebAuthnChallenge = {
      mode: 'authentication',
      challenge: options.challenge,
      userPublicId: targetUserPublicId,
      sid: null,
    };

    await this.redisService.set(
      `${AUTH_REDIS_KEYS.webAuthnChallengePrefix}${challengeId}`,
      challengePayload,
      WEBAUTHN_CHALLENGE_TTL_SECONDS,
    );

    return { challengeId, options };
  }

  async verifyLogin(input: {
    challengeId: string;
    response: AuthenticationResponseJSON;
    dpopJkt: string;
    clientMeta: RequestClientMeta;
  }): Promise<{ response: AuthTokenResponseDto; refreshToken: string }> {
    const rawChallenge = await this.redisService.getDelString(
      `${AUTH_REDIS_KEYS.webAuthnChallengePrefix}${input.challengeId}`,
    );

    if (!rawChallenge) {
      throw new AppException(
        'WEBAUTHN_CHALLENGE_EXPIRED',
        HttpStatus.UNAUTHORIZED,
        'چالش ورود بیومتریک منقضی یا نامعتبر است',
      );
    }

    const stored = JSON.parse(rawChallenge) as StoredWebAuthnChallenge;
    if (stored.mode !== 'authentication') {
      throw new AppException(
        'WEBAUTHN_CHALLENGE_INVALID',
        HttpStatus.UNAUTHORIZED,
        'نوع چالش ورود بیومتریک معتبر نیست',
      );
    }

    const passkey = await this.em.findOne(
      WebAuthnCredential,
      { credentialId: input.response.id, revokedAt: null },
      { populate: ['user'] },
    );

    if (!passkey) {
      await this.securityAuditService.record({
        eventType: SecurityAuditEventType.PASSKEY_LOGIN_FAILED,
        ipAddress: input.clientMeta.ipAddress,
        userAgent: input.clientMeta.userAgent,
        requestId: input.clientMeta.requestId,
        metadata: { reason: 'CREDENTIAL_NOT_FOUND' },
      });

      throw new AppException(
        'PASSKEY_LOGIN_FAILED',
        HttpStatus.UNAUTHORIZED,
        'ورود با کلید بیومتریک نامعتبر است',
      );
    }

    if (stored.userPublicId !== null && stored.userPublicId !== passkey.user.publicId) {
      await this.securityAuditService.record({
        userId: passkey.user.id,
        eventType: SecurityAuditEventType.PASSKEY_LOGIN_FAILED,
        ipAddress: input.clientMeta.ipAddress,
        userAgent: input.clientMeta.userAgent,
        requestId: input.clientMeta.requestId,
        metadata: { reason: 'CHALLENGE_USER_MISMATCH' },
      });

      throw new AppException(
        'PASSKEY_LOGIN_FAILED',
        HttpStatus.UNAUTHORIZED,
        'کلید بیومتریک با چالش صادرشده مطابقت ندارد',
      );
    }

    if (passkey.user.status !== UserStatus.ACTIVE) {
      throw new AppException(
        'ACCOUNT_INACTIVE',
        HttpStatus.FORBIDDEN,
        'حساب کاربری شما غیرفعال یا مسدود است',
      );
    }

    const credentialRecord = await this.em.findOne(AuthCredential, { user: passkey.user });
    const now = new Date();
    if (credentialRecord?.lockedUntil && credentialRecord.lockedUntil.getTime() > now.getTime()) {
      throw new AppException(
        'ACCOUNT_LOCKED',
        HttpStatus.TOO_MANY_REQUESTS,
        'حساب کاربری به دلیل تلاش‌های ناموفق متعدد موقتاً قفل شده است',
        { lockedUntil: credentialRecord.lockedUntil.toISOString() },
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
        userId: passkey.user.id,
        eventType: SecurityAuditEventType.PASSKEY_LOGIN_FAILED,
        ipAddress: input.clientMeta.ipAddress,
        userAgent: input.clientMeta.userAgent,
        requestId: input.clientMeta.requestId,
        metadata: {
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
          'ناهنجاری در شمارنده کلید بیومتریک شناسایی شد',
        );
      }

      throw new AppException(
        'PASSKEY_LOGIN_FAILED',
        HttpStatus.UNAUTHORIZED,
        'امضای بیومتریک معتبر نیست',
      );
    }

    if (!verification.verified || !verification.authenticationInfo.userVerified) {
      await this.securityAuditService.record({
        userId: passkey.user.id,
        eventType: SecurityAuditEventType.PASSKEY_LOGIN_FAILED,
        ipAddress: input.clientMeta.ipAddress,
        userAgent: input.clientMeta.userAgent,
        requestId: input.clientMeta.requestId,
        metadata: { reason: 'USER_VERIFICATION_REQUIRED' },
      });

      throw new AppException(
        'PASSKEY_LOGIN_FAILED',
        HttpStatus.UNAUTHORIZED,
        'تایید بیومتریک کاربر الزامی است',
      );
    }

    if (passkey.counter > 0 && verification.authenticationInfo.newCounter <= passkey.counter) {
      await this.securityAuditService.record({
        userId: passkey.user.id,
        eventType: SecurityAuditEventType.PASSKEY_LOGIN_FAILED,
        ipAddress: input.clientMeta.ipAddress,
        userAgent: input.clientMeta.userAgent,
        requestId: input.clientMeta.requestId,
        metadata: {
          reason: 'CLONED_AUTHENTICATOR_SUSPECTED',
          previousCounter: passkey.counter,
          receivedCounter: verification.authenticationInfo.newCounter,
        },
      });

      throw new AppException(
        'PASSKEY_COUNTER_ANOMALY',
        HttpStatus.UNAUTHORIZED,
        'ناهنجاری در شمارنده کلید بیومتریک شناسایی شد',
      );
    }

    passkey.counter = verification.authenticationInfo.newCounter;
    passkey.lastUsedAt = now;
    if (credentialRecord) {
      credentialRecord.failedLoginAttempts = 0;
      credentialRecord.lockedUntil = null;
    }

    await this.em.flush();

    const tokens = await this.authSessionService.createSession({
      user: passkey.user,
      dpopJkt: input.dpopJkt,
      clientMeta: input.clientMeta,
      auditEventType: SecurityAuditEventType.PASSKEY_LOGIN_SUCCESS,
    });

    return {
      response: {
        accessToken: tokens.accessToken,
        tokenType: 'DPoP',
        expiresIn: tokens.expiresIn,
        scope: AUTH_BASELINE_SCOPES.join(' '),
        sid: tokens.sid,
        userPublicId: passkey.user.publicId,
      },
      refreshToken: tokens.refreshToken,
    };
  }

  async listPasskeys(auth: AuthContext): Promise<PasskeyItemResponseDto[]> {
    const user = await this.usersService.findByPublicId(auth.userPublicId);
    if (!user) {
      return [];
    }

    const passkeys = await this.em.find(
      WebAuthnCredential,
      { user, revokedAt: null },
      { orderBy: { createdAt: 'DESC' } },
    );

    return passkeys.map((passkey) => ({
      credentialId: passkey.credentialId,
      deviceName: passkey.deviceName,
      deviceType: passkey.deviceType,
      backedUp: passkey.backedUp,
      createdAt: passkey.createdAt.toISOString(),
      lastUsedAt: passkey.lastUsedAt ? passkey.lastUsedAt.toISOString() : null,
    }));
  }

  async revokePasskey(
    auth: AuthContext,
    credentialId: string,
    clientMeta: RequestClientMeta,
  ): Promise<void> {
    const user = await this.usersService.findByPublicId(auth.userPublicId);
    if (!user) {
      throw new AppException(
        'PASSKEY_NOT_FOUND',
        HttpStatus.NOT_FOUND,
        'کلید بیومتریک مورد نظر یافت نشد',
      );
    }

    const passkey = await this.em.findOne(WebAuthnCredential, {
      user,
      credentialId,
      revokedAt: null,
    });

    if (!passkey) {
      throw new AppException(
        'PASSKEY_NOT_FOUND',
        HttpStatus.NOT_FOUND,
        'کلید بیومتریک مورد نظر یافت نشد',
      );
    }

    passkey.revokedAt = new Date();
    this.securityAuditService.stage({
      userId: user.id,
      sessionId: auth.sid,
      eventType: SecurityAuditEventType.PASSKEY_REVOKED,
      ipAddress: clientMeta.ipAddress,
      userAgent: clientMeta.userAgent,
      requestId: clientMeta.requestId,
      metadata: { credentialId: passkey.credentialId },
    });

    await this.em.flush();
  }
}
