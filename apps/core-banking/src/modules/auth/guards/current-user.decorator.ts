import { createParamDecorator, type ExecutionContext, HttpStatus } from '@nestjs/common';
import { AppException } from '../../../common/exceptions/app.exception';
import type { AuthenticatedUser } from '../services/jwt-token.service';
import type { AuthenticatedRequest } from './jwt-auth.guard';

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthenticatedUser => {
    const request = ctx.switchToHttp().getRequest<AuthenticatedRequest>();

    if (!request.user) {
      throw new AppException(
        'AUTH_TOKEN_INVALID',
        HttpStatus.UNAUTHORIZED,
        'توکن احراز هویت نامعتبر یا منقضی شده است',
      );
    }

    return request.user;
  },
);
