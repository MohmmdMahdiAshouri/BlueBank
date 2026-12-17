import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { EntityManager } from '@mikro-orm/postgresql';
import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import {
  buildHmacRedisKey,
  DUMMY_ARGON2ID_HASH,
  hashArgon2id,
  hashPassword,
  sha256Hex,
  verifyArgon2id,
} from '../../../common/crypto/argon2id.crypto';
import { AppException } from '../../../common/exceptions/app.exception';
import {
  acquireOtpChallengeQuota,
  consumeOtpChallenge,
  finalizeOtpVerifyFailure,
  type OtpChallengePolicy,
  prepareOtpVerifyAttempt,
} from '../../../common/otp/otp-challenge.redis-scripts';
import { RedisService } from '../../../common/redis/redis.service';
import { AppConfigService } from '../../../config/app-config.service';
import { UserStatus } from '../../users/entities/user.enums';
import { UsersService } from '../../users/users.service';
import { AUTH_RECOVERY_OTP_POLICY, AUTH_REDIS_KEYS, SMS_PROVIDER_TOKEN } from '../auth.constants';
import { AuthCredential } from '../entities/auth-credential.entity';
import { SecurityAuditEventType } from '../entities/auth.enums';
import type { SmsOtpPurpose, SmsProvider } from '../interfaces/sms-provider.interface';
import { AuthSecurityService } from './auth-security.service';
import { AuthSessionService, type RequestClientMeta } from './auth-session.service';
import { SecurityAuditService } from './security-audit.service';

const OTP_MIN = 100_000;
const OTP_MAX = 1_000_000;

const RECOVERY_OTP_LIMITS: OtpChallengePolicy = {
  cooldownTtlSeconds: AUTH_RECOVERY_OTP_POLICY.cooldownTtlSeconds,
  hourlyLimit: AUTH_RECOVERY_OTP_POLICY.hourlyLimit,
  hourlyTtlSeconds: AUTH_RECOVERY_OTP_POLICY.hourlyTtlSeconds,
  verifyHourlyLimit: AUTH_RECOVERY_OTP_POLICY.verifyHourlyLimit,
  verifyHourlyTtlSeconds: AUTH_RECOVERY_OTP_POLICY.verifyHourlyTtlSeconds,
  verifyMissingLimit: AUTH_RECOVERY_OTP_POLICY.verifyMissingLimit,
  verifyMissingTtlSeconds: AUTH_RECOVERY_OTP_POLICY.verifyMissingTtlSeconds,
};

function maskUsername(username: string): string {
  if (username.length <= 2) {
    return `${username[0] ?? '*'}*`;
  }
  if (username.length <= 4) {
    return `${username[0]}**${username.slice(-1)}`;
  }

  return `${username.slice(0, 2)}${'*'.repeat(username.length - 4)}${username.slice(-2)}`;
}

function buildRecoveryRedisKeys(prefix: string, phoneNumber: string, secret: string) {
  return {
    challengeKey: buildHmacRedisKey(`${prefix}challenge:`, `${prefix}phone:`, phoneNumber, secret),
    cooldownKey: buildHmacRedisKey(`${prefix}cooldown:`, `${prefix}cooldown:`, phoneNumber, secret),
    hourlyKey: buildHmacRedisKey(`${prefix}hourly:`, `${prefix}hourly:`, phoneNumber, secret),
    verifyHourlyKey: buildHmacRedisKey(
      `${prefix}verify-hourly:`,
      `${prefix}verify-hourly:`,
      phoneNumber,
      secret,
    ),
    verifyMissingKey: buildHmacRedisKey(
      `${prefix}verify-missing:`,
      `${prefix}verify-missing:`,
      phoneNumber,
      secret,
    ),
  };
}

@Injectable()
export class AuthRecoveryService {
  private readonly logger = new Logger(AuthRecoveryService.name);

  constructor(
    private readonly em: EntityManager,
    private readonly redisService: RedisService,
    private readonly appConfigService: AppConfigService,
    private readonly usersService: UsersService,
    private readonly authSessionService: AuthSessionService,
    private readonly authSecurityService: AuthSecurityService,
    private readonly securityAuditService: SecurityAuditService,
    @Inject(SMS_PROVIDER_TOKEN) private readonly smsProvider: SmsProvider,
  ) {}

  async initiateForgotUsername(phoneNumber: string, clientMeta: RequestClientMeta): Promise<void> {
    await this.initiateRecoveryChallenge({
      prefix: AUTH_REDIS_KEYS.recoveryUsernamePrefix,
      purpose: 'RECOVERY_USERNAME',
      auditEventType: SecurityAuditEventType.USERNAME_RECOVERY_REQUESTED,
      phoneNumber,
      clientMeta,
    });
  }

  async verifyForgotUsername(
    phoneNumber: string,
    otp: string,
    clientMeta: RequestClientMeta,
  ): Promise<{ maskedUsername: string | null; sentViaSms: boolean }> {
    await this.verifyRecoveryChallenge(AUTH_REDIS_KEYS.recoveryUsernamePrefix, phoneNumber, otp);

    const credential = await this.em.findOne(
      AuthCredential,
      { phoneNumber },
      { populate: ['user'] },
    );

    if (!credential || credential.user.status !== UserStatus.ACTIVE) {
      throw new AppException(
        'INVALID_OR_EXPIRED_OTP',
        HttpStatus.UNPROCESSABLE_ENTITY,
        'کد وارد شده صحیح نیست یا منقضی شده است',
      );
    }

    await this.smsProvider.sendUsernameReminder(phoneNumber, credential.username);

    await this.securityAuditService.record({
      userId: credential.user.id,
      eventType: SecurityAuditEventType.USERNAME_RECOVERY_COMPLETED,
      ipAddress: clientMeta.ipAddress,
      userAgent: clientMeta.userAgent,
      requestId: clientMeta.requestId,
    });

    return {
      maskedUsername: maskUsername(credential.username),
      sentViaSms: true,
    };
  }

  async initiateForgotPassword(phoneNumber: string, clientMeta: RequestClientMeta): Promise<void> {
    await this.initiateRecoveryChallenge({
      prefix: AUTH_REDIS_KEYS.recoveryPasswordPrefix,
      purpose: 'RECOVERY_PASSWORD',
      auditEventType: SecurityAuditEventType.PASSWORD_RESET_REQUESTED,
      phoneNumber,
      clientMeta,
    });
  }

  async verifyForgotPasswordOtp(
    phoneNumber: string,
    otp: string,
  ): Promise<{ resetToken: string; expiresIn: number }> {
    await this.verifyRecoveryChallenge(AUTH_REDIS_KEYS.recoveryPasswordPrefix, phoneNumber, otp);

    const credential = await this.em.findOne(
      AuthCredential,
      { phoneNumber },
      { populate: ['user'] },
    );

    if (!credential || credential.user.status !== UserStatus.ACTIVE) {
      throw new AppException(
        'INVALID_OR_EXPIRED_OTP',
        HttpStatus.UNPROCESSABLE_ENTITY,
        'کد وارد شده صحیح نیست یا منقضی شده است',
      );
    }

    const resetToken = randomBytes(32).toString('base64url');
    const resetTokenHash = sha256Hex(resetToken);
    const expiresIn = AUTH_RECOVERY_OTP_POLICY.resetTokenTtlSeconds;

    await this.redisService.setString(
      `${AUTH_REDIS_KEYS.recoveryResetTokenPrefix}${resetTokenHash}`,
      credential.user.publicId,
      expiresIn,
    );

    return { resetToken, expiresIn };
  }

  async confirmForgotPassword(
    resetToken: string,
    newPassword: string,
    clientMeta: RequestClientMeta,
  ): Promise<void> {
    const resetTokenHash = sha256Hex(resetToken);
    const userPublicId = await this.redisService.getDelString(
      `${AUTH_REDIS_KEYS.recoveryResetTokenPrefix}${resetTokenHash}`,
    );

    if (!userPublicId) {
      throw new AppException(
        'PASSWORD_RESET_TOKEN_INVALID',
        HttpStatus.UNAUTHORIZED,
        'توکن بازنشانی رمز عبور نامعتبر یا منقضی شده است',
      );
    }

    const user = await this.usersService.findByPublicId(userPublicId);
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

    const pepper = this.appConfigService.get('AUTH_PASSWORD_PEPPER');
    const newPasswordHash = await hashPassword(newPassword, pepper);
    const now = new Date();

    await this.em.transactional(async (txEm) => {
      const txCredential = await txEm.findOneOrFail(AuthCredential, { id: credential.id });
      txCredential.passwordHash = newPasswordHash;
      txCredential.passwordUpdatedAt = now;
      txCredential.failedLoginAttempts = 0;
      txCredential.lockedUntil = null;

      await this.authSessionService.revokeAllUserSessions({
        userId: user.id,
        reason: 'PASSWORD_RESET',
        clientMeta,
        em: txEm,
      });

      await this.securityAuditService.record(
        {
          userId: user.id,
          eventType: SecurityAuditEventType.PASSWORD_RESET_COMPLETED,
          ipAddress: clientMeta.ipAddress,
          userAgent: clientMeta.userAgent,
          requestId: clientMeta.requestId,
        },
        txEm,
      );
    });

    await this.authSecurityService.activateCoolingOff(
      user.publicId,
      user.id,
      'PASSWORD_RESET',
      clientMeta,
    );
  }

  private async initiateRecoveryChallenge(input: {
    prefix: string;
    purpose: SmsOtpPurpose;
    auditEventType: SecurityAuditEventType;
    phoneNumber: string;
    clientMeta: RequestClientMeta;
  }): Promise<void> {
    const secret = this.appConfigService.get('AUTH_OTP_SECRET');
    const keys = buildRecoveryRedisKeys(input.prefix, input.phoneNumber, secret);
    const attemptMember = randomUUID();

    const quotaResult = await acquireOtpChallengeQuota(
      this.redisService,
      {
        cooldownKey: keys.cooldownKey,
        hourlyKey: keys.hourlyKey,
        verifyHourlyKey: keys.verifyHourlyKey,
        verifyMissingKey: keys.verifyMissingKey,
      },
      attemptMember,
      RECOVERY_OTP_LIMITS,
    );

    if (quotaResult === 'COOLDOWN') {
      throw new AppException(
        'CHALLENGE_COOLDOWN_ACTIVE',
        HttpStatus.TOO_MANY_REQUESTS,
        'کد تایید اخیراً ارسال شده است؛ لطفاً کمی بعد دوباره تلاش کنید',
      );
    }

    if (quotaResult === 'VERIFY_LOCKED') {
      throw new AppException(
        'OTP_VERIFY_ATTEMPTS_EXCEEDED',
        HttpStatus.TOO_MANY_REQUESTS,
        'به دلیل تلاش‌های ناموفق متعدد، امکان ارسال مجدد کد موقتاً مسدود شده است',
      );
    }

    if (quotaResult === 'HOURLY_LIMIT') {
      throw new AppException(
        'CHALLENGE_HOURLY_LIMIT_EXCEEDED',
        HttpStatus.TOO_MANY_REQUESTS,
        'تعداد درخواست‌های بازیابی به سقف مجاز ساعتی رسیده است؛ لطفاً بعداً تلاش کنید',
      );
    }

    const credential = await this.em.findOne(
      AuthCredential,
      { phoneNumber: input.phoneNumber },
      { populate: ['user'] },
    );

    const otp = randomInt(OTP_MIN, OTP_MAX).toString();
    try {
      const otpHash = await hashArgon2id(otp, keys.challengeKey, secret);
      if (credential && credential.user.status === UserStatus.ACTIVE) {
        await this.redisService.setString(
          keys.challengeKey,
          otpHash,
          AUTH_RECOVERY_OTP_POLICY.challengeTtlSeconds,
        );
      }
    } catch (error) {
      try {
        await Promise.all([
          this.redisService.del(keys.cooldownKey),
          this.redisService.zrem(keys.hourlyKey, attemptMember),
        ]);
      } catch (cleanupError) {
        this.logger.warn(
          `Failed to release recovery quota after error: ${cleanupError instanceof Error ? cleanupError.message : String(cleanupError)}`,
        );
      }
      throw error;
    }

    if (credential && credential.user.status === UserStatus.ACTIVE) {
      await this.smsProvider.sendOtp(input.phoneNumber, otp, input.purpose);
      await this.securityAuditService.record({
        userId: credential.user.id,
        eventType: input.auditEventType,
        ipAddress: input.clientMeta.ipAddress,
        userAgent: input.clientMeta.userAgent,
        requestId: input.clientMeta.requestId,
      });
    }
  }

  private async verifyRecoveryChallenge(
    prefix: string,
    phoneNumber: string,
    otp: string,
  ): Promise<void> {
    const secret = this.appConfigService.get('AUTH_OTP_SECRET');
    const keys = buildRecoveryRedisKeys(prefix, phoneNumber, secret);
    const attemptMember = randomUUID();

    const [prepareStatus, storedHash] = await prepareOtpVerifyAttempt(
      this.redisService,
      {
        challengeKey: keys.challengeKey,
        verifyHourlyKey: keys.verifyHourlyKey,
        verifyMissingKey: keys.verifyMissingKey,
      },
      attemptMember,
      RECOVERY_OTP_LIMITS,
    );

    if (prepareStatus === 'LOCKED' || prepareStatus === 'MISSING_LOCKED') {
      throw new AppException(
        'OTP_VERIFY_ATTEMPTS_EXCEEDED',
        HttpStatus.TOO_MANY_REQUESTS,
        'تعداد تلاش‌های ناموفق برای تایید کد بیش از حد مجاز بوده است؛ لطفاً بعداً تلاش کنید',
      );
    }

    const candidateHash = prepareStatus === 'OK' ? storedHash : DUMMY_ARGON2ID_HASH;
    let isOtpValid: boolean;
    try {
      isOtpValid = await verifyArgon2id(otp, candidateHash, keys.challengeKey, secret);
    } catch (error) {
      const targetKey = prepareStatus === 'OK' ? keys.verifyHourlyKey : keys.verifyMissingKey;
      try {
        await this.redisService.zrem(targetKey, attemptMember);
      } catch (cleanupError) {
        this.logger.warn(
          `Failed to release recovery verify attempt: ${cleanupError instanceof Error ? cleanupError.message : String(cleanupError)}`,
        );
      }
      throw error;
    }

    if (prepareStatus !== 'OK') {
      throw new AppException(
        'INVALID_OR_EXPIRED_OTP',
        HttpStatus.UNPROCESSABLE_ENTITY,
        'کد وارد شده صحیح نیست یا منقضی شده است',
      );
    }

    if (!isOtpValid) {
      await finalizeOtpVerifyFailure(
        this.redisService,
        { challengeKey: keys.challengeKey, verifyHourlyKey: keys.verifyHourlyKey },
        storedHash,
        RECOVERY_OTP_LIMITS,
      );

      throw new AppException(
        'INVALID_OR_EXPIRED_OTP',
        HttpStatus.UNPROCESSABLE_ENTITY,
        'کد وارد شده صحیح نیست یا منقضی شده است',
      );
    }

    const consumed = await consumeOtpChallenge(
      this.redisService,
      {
        challengeKey: keys.challengeKey,
        verifyHourlyKey: keys.verifyHourlyKey,
        verifyMissingKey: keys.verifyMissingKey,
      },
      storedHash,
      attemptMember,
    );

    if (Number(consumed) !== 1) {
      throw new AppException(
        'INVALID_OR_EXPIRED_OTP',
        HttpStatus.UNPROCESSABLE_ENTITY,
        'کد وارد شده صحیح نیست یا منقضی شده است',
      );
    }
  }
}
