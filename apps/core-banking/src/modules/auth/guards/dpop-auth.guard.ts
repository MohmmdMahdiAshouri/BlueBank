import { type CanActivate, type ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FastifyRequest } from 'fastify';
import { AppException } from '../../../common/exceptions/app.exception';
import { AUTH_IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { AuthSessionService } from '../services/auth-session.service';
import { DpopProofService } from '../services/dpop-proof.service';
import { TokenKeyService } from '../services/token-key.service';

@Injectable()
export class DpopAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokenKeyService: TokenKeyService,
    private readonly dpopProofService: DpopProofService,
    private readonly authSessionService: AuthSessionService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') {
      return true;
    }

    const isPublic = this.reflector.getAllAndOverride<boolean>(AUTH_IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<FastifyRequest>();
    const authHeader = request.headers.authorization;
    if (typeof authHeader !== 'string') {
      throw new AppException(
        'AUTH_HEADER_MISSING',
        HttpStatus.UNAUTHORIZED,
        'هدر احراز هویت DPoP ارسال نشده است',
      );
    }

    const parts = authHeader.trim().split(/\s+/);
    if (parts.length !== 2 || parts[0].toLowerCase() !== 'dpop' || parts[1].length === 0) {
      throw new AppException(
        'AUTH_HEADER_INVALID',
        HttpStatus.UNAUTHORIZED,
        'قالب هدر Authorization باید به صورت DPoP <token> باشد',
      );
    }

    const accessToken = parts[1];
    const verifiedToken = await this.tokenKeyService.verifyAccessToken(accessToken);

    const isRevoked = await this.authSessionService.isSessionRevokedInRedis(verifiedToken.sid);
    if (isRevoked) {
      throw new AppException(
        'TOKEN_REVOKED',
        HttpStatus.UNAUTHORIZED,
        'نشست کاربری لغو شده است؛ لطفاً دوباره وارد شوید',
      );
    }

    await this.dpopProofService.verifyRequestProof(request, {
      accessToken,
      expectedJkt: verifiedToken.jkt,
    });

    request.auth = {
      userPublicId: verifiedToken.sub,
      sid: verifiedToken.sid,
      jti: verifiedToken.jti,
      jkt: verifiedToken.jkt,
      scopes: new Set(verifiedToken.scopes),
      stepUpVerified: false,
    };

    return true;
  }
}
