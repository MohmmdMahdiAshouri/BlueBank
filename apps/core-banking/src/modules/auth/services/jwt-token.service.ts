import { HttpStatus, Injectable } from '@nestjs/common';
import { SignJWT, jwtVerify } from 'jose';
import { AppException } from '../../../common/exceptions/app.exception';
import { AppConfigService } from '../../../config/app-config.service';
import {
  JWT_ACCESS_TOKEN_TTL_SECONDS,
  JWT_ALGORITHM,
  JWT_AUDIENCE,
  JWT_ISSUER,
} from '../auth.constants';

export interface AuthenticatedUser {
  publicId: string;
  roles: string[];
}

export interface SignedAccessToken {
  accessToken: string;
  expiresIn: number;
}

@Injectable()
export class JwtTokenService {
  private readonly secretKey: Uint8Array;

  constructor(private readonly appConfigService: AppConfigService) {
    this.secretKey = new TextEncoder().encode(this.appConfigService.get('JWT_SECRET'));
  }

  async signAccessToken(user: AuthenticatedUser): Promise<SignedAccessToken> {
    const nowSeconds = Math.floor(Date.now() / 1000);
    const accessToken = await new SignJWT({ roles: user.roles })
      .setProtectedHeader({ alg: JWT_ALGORITHM })
      .setSubject(user.publicId)
      .setIssuer(JWT_ISSUER)
      .setAudience(JWT_AUDIENCE)
      .setIssuedAt(nowSeconds)
      .setExpirationTime(nowSeconds + JWT_ACCESS_TOKEN_TTL_SECONDS)
      .sign(this.secretKey);

    return {
      accessToken,
      expiresIn: JWT_ACCESS_TOKEN_TTL_SECONDS,
    };
  }

  async verifyAccessToken(token: string): Promise<AuthenticatedUser> {
    let payload: Record<string, unknown>;
    try {
      const verified = await jwtVerify(token, this.secretKey, {
        algorithms: [JWT_ALGORITHM],
        issuer: JWT_ISSUER,
        audience: JWT_AUDIENCE,
      });
      payload = verified.payload;
    } catch {
      throw new AppException(
        'AUTH_TOKEN_INVALID',
        HttpStatus.UNAUTHORIZED,
        'توکن احراز هویت نامعتبر یا منقضی شده است',
      );
    }

    const sub = payload.sub;
    const roles = payload.roles;
    if (typeof sub !== 'string' || sub.length === 0) {
      throw new AppException(
        'AUTH_TOKEN_INVALID',
        HttpStatus.UNAUTHORIZED,
        'توکن احراز هویت نامعتبر یا منقضی شده است',
      );
    }

    if (!Array.isArray(roles) || !roles.every((role): role is string => typeof role === 'string')) {
      throw new AppException(
        'AUTH_TOKEN_INVALID',
        HttpStatus.UNAUTHORIZED,
        'توکن احراز هویت نامعتبر یا منقضی شده است',
      );
    }

    return {
      publicId: sub,
      roles: [...roles],
    };
  }
}
