import { type CanActivate, type ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FastifyRequest } from 'fastify';
import { AppException } from '../../../common/exceptions/app.exception';
import { AUTH_IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { AUTH_REQUIRED_SCOPES_KEY } from '../decorators/require-scopes.decorator';

@Injectable()
export class ScopesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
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

    const requiredScopes = this.reflector.getAllAndOverride<string[]>(AUTH_REQUIRED_SCOPES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!requiredScopes || requiredScopes.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest<FastifyRequest>();
    if (!request.auth) {
      throw new AppException(
        'UNAUTHORIZED',
        HttpStatus.UNAUTHORIZED,
        'احراز هویت برای بررسی سطح دسترسی الزامی است',
      );
    }

    const missingScopes = requiredScopes.filter((scope) => !request.auth!.scopes.has(scope));
    if (missingScopes.length > 0) {
      throw new AppException(
        'INSUFFICIENT_SCOPE',
        HttpStatus.FORBIDDEN,
        'سطح دسترسی مجاز برای انجام این عملیات وجود ندارد',
        { missingScopes },
      );
    }

    return true;
  }
}
