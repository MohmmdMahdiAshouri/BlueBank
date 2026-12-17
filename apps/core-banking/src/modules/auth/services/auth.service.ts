import { LockMode } from '@mikro-orm/core';
import { EntityManager } from '@mikro-orm/postgresql';
import { HttpStatus, Injectable } from '@nestjs/common';
import { DUMMY_ARGON2ID_HASH, verifyPassword } from '../../../common/crypto/argon2id.crypto';
import { AppException } from '../../../common/exceptions/app.exception';
import { AppConfigService } from '../../../config/app-config.service';
import { UserStatus } from '../../users/entities/user.enums';
import { UsersService } from '../../users/users.service';
import { AUTH_BASELINE_SCOPES, AUTH_LOCKOUT_POLICY } from '../auth.constants';
import { AuthCredential } from '../entities/auth-credential.entity';
import { SecurityAuditEventType } from '../entities/auth.enums';
import type { AuthContext } from '../interfaces/auth-context.interface';
import type {
  AuthSessionItemResponseDto,
  AuthTokenResponseDto,
} from '../schemas/auth-response.schema';
import {
  AuthSessionService,
  type IssuedSessionTokens,
  type RequestClientMeta,
} from './auth-session.service';
import { SecurityAuditService } from './security-audit.service';

type PasswordLoginTxOutcome =
  | { status: 'NOT_FOUND' }
  | { status: 'INACTIVE'; userId: string }
  | { status: 'LOCKED'; userId: string; lockedUntil: Date }
  | { status: 'INVALID_PASSWORD'; userId: string; nowLocked: boolean; lockedUntil: Date | null }
  | { status: 'SUCCESS'; tokens: IssuedSessionTokens; userPublicId: string };

@Injectable()
export class AuthService {
  constructor(
    private readonly em: EntityManager,
    private readonly appConfigService: AppConfigService,
    private readonly usersService: UsersService,
    private readonly authSessionService: AuthSessionService,
    private readonly securityAuditService: SecurityAuditService,
  ) {}

  async loginWithPassword(input: {
    username: string;
    password: string;
    dpopJkt: string;
    clientMeta: RequestClientMeta;
  }): Promise<{ response: AuthTokenResponseDto; refreshToken: string }> {
    const normalizedUsername = input.username.trim().toLowerCase();
    const pepper = this.appConfigService.get('AUTH_PASSWORD_PEPPER');
    const now = new Date();

    const txOutcome = await this.em.transactional<PasswordLoginTxOutcome>(async (txEm) => {
      const credential = await txEm.findOne(
        AuthCredential,
        { username: normalizedUsername },
        {
          populate: ['user'],
          lockMode: LockMode.PESSIMISTIC_WRITE,
        },
      );

      if (!credential) {
        await verifyPassword(input.password, DUMMY_ARGON2ID_HASH, pepper);
        await this.securityAuditService.record(
          {
            eventType: SecurityAuditEventType.LOGIN_FAILED,
            ipAddress: input.clientMeta.ipAddress,
            userAgent: input.clientMeta.userAgent,
            requestId: input.clientMeta.requestId,
            metadata: { reason: 'UNKNOWN_USERNAME' },
          },
          txEm,
        );
        return { status: 'NOT_FOUND' };
      }

      if (credential.user.status !== UserStatus.ACTIVE) {
        await this.securityAuditService.record(
          {
            userId: credential.user.id,
            eventType: SecurityAuditEventType.LOGIN_FAILED,
            ipAddress: input.clientMeta.ipAddress,
            userAgent: input.clientMeta.userAgent,
            requestId: input.clientMeta.requestId,
            metadata: { reason: 'USER_NOT_ACTIVE', userStatus: credential.user.status },
          },
          txEm,
        );
        return { status: 'INACTIVE', userId: credential.user.id };
      }

      if (credential.lockedUntil && credential.lockedUntil.getTime() > now.getTime()) {
        await this.securityAuditService.record(
          {
            userId: credential.user.id,
            eventType: SecurityAuditEventType.LOGIN_FAILED,
            ipAddress: input.clientMeta.ipAddress,
            userAgent: input.clientMeta.userAgent,
            requestId: input.clientMeta.requestId,
            metadata: {
              reason: 'ACCOUNT_TEMPORARILY_LOCKED',
              lockedUntil: credential.lockedUntil.toISOString(),
            },
          },
          txEm,
        );
        return {
          status: 'LOCKED',
          userId: credential.user.id,
          lockedUntil: credential.lockedUntil,
        };
      }

      const passwordMatches = await verifyPassword(input.password, credential.passwordHash, pepper);
      if (!passwordMatches) {
        const nextAttempts = credential.failedLoginAttempts + 1;
        const shouldLock = nextAttempts >= AUTH_LOCKOUT_POLICY.maxFailedLoginAttempts;
        credential.failedLoginAttempts = nextAttempts;
        credential.lockedUntil = shouldLock
          ? new Date(now.getTime() + AUTH_LOCKOUT_POLICY.lockDurationSeconds * 1000)
          : null;

        await this.securityAuditService.record(
          {
            userId: credential.user.id,
            eventType: shouldLock
              ? SecurityAuditEventType.ACCOUNT_LOCKED
              : SecurityAuditEventType.LOGIN_FAILED,
            ipAddress: input.clientMeta.ipAddress,
            userAgent: input.clientMeta.userAgent,
            requestId: input.clientMeta.requestId,
            metadata: {
              reason: 'INVALID_PASSWORD',
              failedLoginAttempts: nextAttempts,
              ...(credential.lockedUntil
                ? { lockedUntil: credential.lockedUntil.toISOString() }
                : {}),
            },
          },
          txEm,
        );

        return {
          status: 'INVALID_PASSWORD',
          userId: credential.user.id,
          nowLocked: shouldLock,
          lockedUntil: credential.lockedUntil,
        };
      }

      credential.failedLoginAttempts = 0;
      credential.lockedUntil = null;
      await txEm.flush();

      const tokens = await this.authSessionService.createSession({
        user: credential.user,
        dpopJkt: input.dpopJkt,
        clientMeta: input.clientMeta,
        auditEventType: SecurityAuditEventType.LOGIN_SUCCESS,
        em: txEm,
      });

      return {
        status: 'SUCCESS',
        tokens,
        userPublicId: credential.user.publicId,
      };
    });

    if (txOutcome.status === 'INACTIVE') {
      throw new AppException(
        'ACCOUNT_INACTIVE',
        HttpStatus.FORBIDDEN,
        'حساب کاربری شما غیرفعال یا مسدود است',
      );
    }

    if (txOutcome.status === 'LOCKED') {
      throw new AppException(
        'ACCOUNT_LOCKED',
        HttpStatus.TOO_MANY_REQUESTS,
        'حساب کاربری به دلیل تلاش‌های ناموفق متعدد موقتاً قفل شده است',
        { lockedUntil: txOutcome.lockedUntil.toISOString() },
      );
    }

    if (txOutcome.status === 'INVALID_PASSWORD' && txOutcome.nowLocked && txOutcome.lockedUntil) {
      throw new AppException(
        'ACCOUNT_LOCKED',
        HttpStatus.TOO_MANY_REQUESTS,
        'حساب کاربری به دلیل تلاش‌های ناموفق متعدد موقتاً قفل شده است',
        { lockedUntil: txOutcome.lockedUntil.toISOString() },
      );
    }

    if (txOutcome.status !== 'SUCCESS') {
      throw new AppException(
        'INVALID_CREDENTIALS',
        HttpStatus.UNAUTHORIZED,
        'نام کاربری یا رمز عبور اشتباه است',
      );
    }

    return {
      response: {
        accessToken: txOutcome.tokens.accessToken,
        tokenType: 'DPoP',
        expiresIn: txOutcome.tokens.expiresIn,
        scope: AUTH_BASELINE_SCOPES.join(' '),
        sid: txOutcome.tokens.sid,
        userPublicId: txOutcome.userPublicId,
      },
      refreshToken: txOutcome.tokens.refreshToken,
    };
  }

  async refreshSession(input: {
    rawRefreshToken: string;
    dpopJkt: string;
    clientMeta: RequestClientMeta;
  }): Promise<{ response: AuthTokenResponseDto; refreshToken: string }> {
    const rotated = await this.authSessionService.rotateSession(input);

    return {
      response: {
        accessToken: rotated.accessToken,
        tokenType: 'DPoP',
        expiresIn: rotated.expiresIn,
        scope: AUTH_BASELINE_SCOPES.join(' '),
        sid: rotated.sid,
        userPublicId: rotated.userPublicId,
      },
      refreshToken: rotated.refreshToken,
    };
  }

  async logout(auth: AuthContext, clientMeta: RequestClientMeta): Promise<void> {
    const user = await this.usersService.findByPublicId(auth.userPublicId);
    if (!user) {
      await this.authSessionService.markSidsRevokedInRedis([auth.sid]);
      return;
    }

    await this.authSessionService.revokeSessionBySid({
      userId: user.id,
      sid: auth.sid,
      reason: 'USER_LOGOUT',
      clientMeta,
    });
  }

  async listSessions(auth: AuthContext): Promise<AuthSessionItemResponseDto[]> {
    const user = await this.usersService.findByPublicId(auth.userPublicId);
    if (!user) {
      return [];
    }

    const sessions = await this.authSessionService.listActiveSessions(user.id);
    return sessions.map((session) => ({
      sid: session.sid,
      familyId: session.familyId,
      ipAddress: session.ipAddress,
      userAgent: session.userAgent,
      status: session.status,
      expiresAt: session.expiresAt.toISOString(),
      createdAt: session.createdAt.toISOString(),
    }));
  }

  async revokeSession(
    auth: AuthContext,
    targetSid: string,
    clientMeta: RequestClientMeta,
  ): Promise<void> {
    const user = await this.usersService.findByPublicId(auth.userPublicId);
    if (!user) {
      throw new AppException('SESSION_NOT_FOUND', HttpStatus.NOT_FOUND, 'نشست کاربری یافت نشد');
    }

    await this.authSessionService.revokeSessionBySid({
      userId: user.id,
      sid: targetSid,
      reason: 'USER_REVOKED_SESSION',
      clientMeta,
    });
  }
}
