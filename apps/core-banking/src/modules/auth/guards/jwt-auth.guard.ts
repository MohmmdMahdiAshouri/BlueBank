import { type CanActivate, type ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { AppException } from '../../../common/exceptions/app.exception';
import { type AuthenticatedUser, JwtTokenService } from '../services/jwt-token.service';

export interface AuthenticatedRequest extends FastifyRequest {
  user?: AuthenticatedUser;
}

const BEARER_HEADER_REGEX = /^Bearer\s+(\S+)$/i;

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly jwtTokenService: JwtTokenService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const rawHeader = request.headers.authorization;

    if (typeof rawHeader !== 'string') {
      throw new AppException(
        'AUTH_TOKEN_INVALID',
        HttpStatus.UNAUTHORIZED,
        'توکن احراز هویت نامعتبر یا منقضی شده است',
      );
    }

    const match = BEARER_HEADER_REGEX.exec(rawHeader.trim());
    if (!match) {
      throw new AppException(
        'AUTH_TOKEN_INVALID',
        HttpStatus.UNAUTHORIZED,
        'توکن احراز هویت نامعتبر یا منقضی شده است',
      );
    }

    request.user = await this.jwtTokenService.verifyAccessToken(match[1]);
    return true;
  }
}
