import { createParamDecorator, type ExecutionContext, HttpStatus } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { AppException } from '../../../common/exceptions/app.exception';
import type { AuthContext } from '../interfaces/auth-context.interface';

export const CurrentAuth = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthContext => {
    const request = context.switchToHttp().getRequest<FastifyRequest>();
    if (!request.auth) {
      throw new AppException(
        'UNAUTHORIZED',
        HttpStatus.UNAUTHORIZED,
        'احراز هویت برای انجام این درخواست الزامی است',
      );
    }

    return request.auth;
  },
);
