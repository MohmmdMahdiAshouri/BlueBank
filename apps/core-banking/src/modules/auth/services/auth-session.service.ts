import { randomBytes, randomUUID } from 'node:crypto';
import { LockMode } from '@mikro-orm/core';
import { EntityManager } from '@mikro-orm/postgresql';
import { HttpStatus, Injectable } from '@nestjs/common';
import { constantTimeStringEquals, sha256Hex } from '../../../common/crypto/argon2id.crypto';
import { AppException } from '../../../common/exceptions/app.exception';
import { RedisService } from '../../../common/redis/redis.service';
import { AppConfigService } from '../../../config/app-config.service';
import type { User } from '../../users/entities/user.entity';
import { UserStatus } from '../../users/entities/user.enums';
import { AUTH_BASELINE_SCOPES, AUTH_REDIS_KEYS } from '../auth.constants';
import { AuthSession } from '../entities/auth-session.entity';
import { AuthSessionStatus, SecurityAuditEventType } from '../entities/auth.enums';
import { SecurityAuditService } from './security-audit.service';
import { TokenKeyService } from './token-key.service';

export interface RequestClientMeta {
  ipAddress: string;
  userAgent: string | null;
  requestId: string | null;
}

export interface IssuedSessionTokens {
  accessToken: string;
  expiresIn: number;
  refreshToken: string;
  sid: string;
  familyId: string;
  userPublicId: string;
}

type RefreshTxResult =
  | { outcome: 'NOT_FOUND' }
  | { outcome: 'EXPIRED'; sidToRevoke?: string }
  | { outcome: 'DPOP_KEY_MISMATCH' }
  | {
      outcome: 'COMPROMISED';
      sidsToRevoke: string[];
    }
  | {
      outcome: 'ROTATED';
      userPublicId: string;
      sid: string;
      familyId: string;
      dpopJkt: string;
      refreshToken: string;
    };

@Injectable()
export class AuthSessionService {
  constructor(
    private readonly em: EntityManager,
    private readonly redisService: RedisService,
    private readonly appConfigService: AppConfigService,
    private readonly tokenKeyService: TokenKeyService,
    private readonly securityAuditService: SecurityAuditService,
  ) {}

  async createSession(input: {
    user: User;
    dpopJkt: string;
    clientMeta: RequestClientMeta;
    auditEventType: SecurityAuditEventType;
    em?: EntityManager;
  }): Promise<IssuedSessionTokens> {
    const refreshToken = randomBytes(64).toString('base64url');
    const refreshTokenHash = sha256Hex(refreshToken);
    const familyId = randomUUID();
    const refreshTtlSeconds = this.appConfigService.get('AUTH_REFRESH_TTL_SECONDS');
    const expiresAt = new Date(Date.now() + refreshTtlSeconds * 1000);
    const targetEm = input.em ?? this.em;

    const session = targetEm.create(AuthSession, {
      user: input.user,
      familyId,
      refreshTokenHash,
      dpopJkt: input.dpopJkt,
      ipAddress: input.clientMeta.ipAddress,
      userAgent: input.clientMeta.userAgent,
      status: AuthSessionStatus.ACTIVE,
      expiresAt,
    });

    await targetEm.flush();

    await this.securityAuditService.record(
      {
        userId: input.user.id,
        sessionId: session.sid,
        eventType: input.auditEventType,
        ipAddress: input.clientMeta.ipAddress,
        userAgent: input.clientMeta.userAgent,
        requestId: input.clientMeta.requestId,
        metadata: { familyId },
      },
      targetEm,
    );

    const { accessToken, expiresIn } = await this.tokenKeyService.signAccessToken({
      sub: input.user.publicId,
      sid: session.sid,
      jkt: input.dpopJkt,
      scopes: AUTH_BASELINE_SCOPES,
    });

    return {
      accessToken,
      expiresIn,
      refreshToken,
      sid: session.sid,
      familyId,
      userPublicId: input.user.publicId,
    };
  }

  async rotateSession(input: {
    rawRefreshToken: string;
    dpopJkt: string;
    clientMeta: RequestClientMeta;
  }): Promise<IssuedSessionTokens> {
    if (input.rawRefreshToken.trim().length === 0) {
      throw new AppException(
        'REFRESH_TOKEN_MISSING',
        HttpStatus.UNAUTHORIZED,
        'توکن نوسازی نشست ارسال نشده است',
      );
    }

    const tokenHash = sha256Hex(input.rawRefreshToken);
    const now = new Date();
    const refreshTtlSeconds = this.appConfigService.get('AUTH_REFRESH_TTL_SECONDS');
    const nextExpiresAt = new Date(now.getTime() + refreshTtlSeconds * 1000);
    const nextRefreshToken = randomBytes(64).toString('base64url');
    const nextRefreshTokenHash = sha256Hex(nextRefreshToken);

    const txResult = await this.em.transactional<RefreshTxResult>(async (txEm) => {
      const session = await txEm.findOne(
        AuthSession,
        { refreshTokenHash: tokenHash },
        {
          populate: ['user'],
          lockMode: LockMode.PESSIMISTIC_WRITE,
        },
      );

      if (!session) {
        return { outcome: 'NOT_FOUND' };
      }

      if (session.status !== AuthSessionStatus.ACTIVE) {
        const familySessions = await txEm.find(
          AuthSession,
          {
            familyId: session.familyId,
            status: { $in: [AuthSessionStatus.ACTIVE, AuthSessionStatus.ROTATED] },
          },
          { lockMode: LockMode.PESSIMISTIC_WRITE },
        );

        const sidsToRevoke: string[] = [];
        for (const familySession of familySessions) {
          if (familySession.status === AuthSessionStatus.ACTIVE) {
            sidsToRevoke.push(familySession.sid);
          }
          familySession.status = AuthSessionStatus.COMPROMISED;
          familySession.revokedAt = now;
          familySession.revokedReason = 'TOKEN_REUSE_DETECTED';
        }

        if (!sidsToRevoke.includes(session.sid)) {
          sidsToRevoke.push(session.sid);
        }

        this.securityAuditService.stage(
          {
            userId: session.user.id,
            sessionId: session.sid,
            eventType: SecurityAuditEventType.TOKEN_REUSE_DETECTED,
            ipAddress: input.clientMeta.ipAddress,
            userAgent: input.clientMeta.userAgent,
            requestId: input.clientMeta.requestId,
            metadata: {
              familyId: session.familyId,
              reusedSessionStatus: session.status,
              compromisedCount: familySessions.length,
            },
          },
          txEm,
        );

        await txEm.flush();
        return { outcome: 'COMPROMISED', sidsToRevoke };
      }

      if (
        session.expiresAt.getTime() <= now.getTime() ||
        session.user.status !== UserStatus.ACTIVE
      ) {
        session.status = AuthSessionStatus.REVOKED;
        session.revokedAt = now;
        session.revokedReason =
          session.user.status !== UserStatus.ACTIVE ? 'USER_NOT_ACTIVE' : 'SESSION_EXPIRED';

        this.securityAuditService.stage(
          {
            userId: session.user.id,
            sessionId: session.sid,
            eventType: SecurityAuditEventType.SESSION_REVOKED,
            ipAddress: input.clientMeta.ipAddress,
            userAgent: input.clientMeta.userAgent,
            requestId: input.clientMeta.requestId,
            metadata: { reason: session.revokedReason },
          },
          txEm,
        );

        await txEm.flush();
        return { outcome: 'EXPIRED', sidToRevoke: session.sid };
      }

      if (!constantTimeStringEquals(input.dpopJkt, session.dpopJkt)) {
        this.securityAuditService.stage(
          {
            userId: session.user.id,
            sessionId: session.sid,
            eventType: SecurityAuditEventType.DPOP_PROOF_REJECTED,
            ipAddress: input.clientMeta.ipAddress,
            userAgent: input.clientMeta.userAgent,
            requestId: input.clientMeta.requestId,
            metadata: { reason: 'REFRESH_DPOP_JKT_MISMATCH' },
          },
          txEm,
        );

        await txEm.flush();
        return { outcome: 'DPOP_KEY_MISMATCH' };
      }

      session.status = AuthSessionStatus.ROTATED;
      session.rotatedAt = now;

      const rotatedSession = txEm.create(AuthSession, {
        user: session.user,
        familyId: session.familyId,
        parentSid: session.sid,
        refreshTokenHash: nextRefreshTokenHash,
        dpopJkt: session.dpopJkt,
        ipAddress: input.clientMeta.ipAddress,
        userAgent: input.clientMeta.userAgent,
        status: AuthSessionStatus.ACTIVE,
        expiresAt: nextExpiresAt,
      });

      await txEm.flush();

      this.securityAuditService.stage(
        {
          userId: session.user.id,
          sessionId: rotatedSession.sid,
          eventType: SecurityAuditEventType.TOKEN_REFRESHED,
          ipAddress: input.clientMeta.ipAddress,
          userAgent: input.clientMeta.userAgent,
          requestId: input.clientMeta.requestId,
          metadata: { familyId: session.familyId, previousSid: session.sid },
        },
        txEm,
      );

      await txEm.flush();

      return {
        outcome: 'ROTATED',
        userPublicId: session.user.publicId,
        sid: rotatedSession.sid,
        familyId: rotatedSession.familyId,
        dpopJkt: rotatedSession.dpopJkt,
        refreshToken: nextRefreshToken,
      };
    });

    if (txResult.outcome === 'NOT_FOUND') {
      throw new AppException(
        'REFRESH_TOKEN_INVALID',
        HttpStatus.UNAUTHORIZED,
        'توکن نوسازی نشست نامعتبر است',
      );
    }

    if (txResult.outcome === 'COMPROMISED') {
      await this.markSidsRevokedInRedis(txResult.sidsToRevoke);
      throw new AppException(
        'TOKEN_REUSE_DETECTED',
        HttpStatus.UNAUTHORIZED,
        'استفاده مجدد از توکن شناسایی شد و تمام نشست‌های این خانواده مسدود شدند',
      );
    }

    if (txResult.outcome === 'EXPIRED') {
      if (txResult.sidToRevoke) {
        await this.markSidsRevokedInRedis([txResult.sidToRevoke]);
      }
      throw new AppException(
        'SESSION_EXPIRED',
        HttpStatus.UNAUTHORIZED,
        'نشست کاربری منقضی یا غیرفعال شده است؛ لطفاً دوباره وارد شوید',
      );
    }

    if (txResult.outcome === 'DPOP_KEY_MISMATCH') {
      throw new AppException(
        'DPOP_KEY_MISMATCH',
        HttpStatus.UNAUTHORIZED,
        'کلید اثبات DPoP با نشست ثبت‌شده مطابقت ندارد',
      );
    }

    if (txResult.outcome !== 'ROTATED') {
      throw new AppException(
        'REFRESH_TOKEN_INVALID',
        HttpStatus.UNAUTHORIZED,
        'توکن نوسازی نشست نامعتبر است',
      );
    }

    const { accessToken, expiresIn } = await this.tokenKeyService.signAccessToken({
      sub: txResult.userPublicId,
      sid: txResult.sid,
      jkt: txResult.dpopJkt,
      scopes: AUTH_BASELINE_SCOPES,
    });

    return {
      accessToken,
      expiresIn,
      refreshToken: txResult.refreshToken,
      sid: txResult.sid,
      familyId: txResult.familyId,
      userPublicId: txResult.userPublicId,
    };
  }

  async revokeSessionBySid(input: {
    userId: string;
    sid: string;
    reason: string;
    clientMeta: RequestClientMeta;
  }): Promise<void> {
    const now = new Date();
    const session = await this.em.findOne(AuthSession, {
      sid: input.sid,
      user: input.userId,
    });

    if (!session) {
      throw new AppException(
        'SESSION_NOT_FOUND',
        HttpStatus.NOT_FOUND,
        'نشست کاربری مورد نظر یافت نشد',
      );
    }

    if (session.status === AuthSessionStatus.ACTIVE) {
      session.status = AuthSessionStatus.REVOKED;
      session.revokedAt = now;
      session.revokedReason = input.reason;

      this.securityAuditService.stage({
        userId: input.userId,
        sessionId: session.sid,
        eventType: SecurityAuditEventType.SESSION_REVOKED,
        ipAddress: input.clientMeta.ipAddress,
        userAgent: input.clientMeta.userAgent,
        requestId: input.clientMeta.requestId,
        metadata: { reason: input.reason },
      });

      await this.em.flush();
    }

    await this.markSidsRevokedInRedis([session.sid]);
  }

  async revokeAllUserSessions(input: {
    userId: string;
    reason: string;
    clientMeta: RequestClientMeta;
    em?: EntityManager;
  }): Promise<number> {
    const targetEm = input.em ?? this.em;
    const now = new Date();
    const activeSessions = await targetEm.find(AuthSession, {
      user: input.userId,
      status: AuthSessionStatus.ACTIVE,
    });

    const sids: string[] = [];
    for (const session of activeSessions) {
      session.status = AuthSessionStatus.REVOKED;
      session.revokedAt = now;
      session.revokedReason = input.reason;
      sids.push(session.sid);
    }

    this.securityAuditService.stage(
      {
        userId: input.userId,
        eventType: SecurityAuditEventType.ALL_SESSIONS_REVOKED,
        ipAddress: input.clientMeta.ipAddress,
        userAgent: input.clientMeta.userAgent,
        requestId: input.clientMeta.requestId,
        metadata: { reason: input.reason, revokedCount: sids.length },
      },
      targetEm,
    );

    await targetEm.flush();
    await this.markSidsRevokedInRedis(sids);

    return sids.length;
  }

  async listActiveSessions(userId: string): Promise<AuthSession[]> {
    const now = new Date();
    return this.em.find(
      AuthSession,
      {
        user: userId,
        status: AuthSessionStatus.ACTIVE,
        expiresAt: { $gt: now },
      },
      { orderBy: { createdAt: 'DESC' } },
    );
  }

  async isSessionRevokedInRedis(sid: string): Promise<boolean> {
    return this.redisService.exists(`${AUTH_REDIS_KEYS.revokedSessionPrefix}${sid}`);
  }

  async markSidsRevokedInRedis(sids: readonly string[]): Promise<void> {
    if (sids.length === 0) {
      return;
    }

    const ttlSeconds = this.appConfigService.get('AUTH_ACCESS_TTL_SECONDS');
    const uniqueSids = [...new Set(sids)];

    await Promise.all(
      uniqueSids.map((sid) =>
        this.redisService.setString(
          `${AUTH_REDIS_KEYS.revokedSessionPrefix}${sid}`,
          '1',
          ttlSeconds,
        ),
      ),
    );
  }
}
