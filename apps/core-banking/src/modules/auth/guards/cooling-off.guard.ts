import { type CanActivate, type ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FastifyRequest } from 'fastify';
import { AppException } from '../../../common/exceptions/app.exception';
import { AUTH_BLOCK_COOLING_OFF_KEY } from '../decorators/block-during-cooling-off.decorator';
import { AUTH_IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { AuthSecurityService } from '../services/auth-security.service';

@Injectable()
export class CoolingOffGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly authSecurityService: AuthSecurityService,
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

    const shouldBlock = this.reflector.getAllAndOverride<boolean>(AUTH_BLOCK_COOLING_OFF_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!shouldBlock) {
      return true;
    }

    const request = context.switchToHttp().getRequest<FastifyRequest>();
    if (!request.auth) {
      throw new AppException(
        'UNAUTHORIZED',
        HttpStatus.UNAUTHORIZED,
        'احراز هویت برای بررسی محدودیت امنیتی الزامی است',
      );
    }

    const coolingOff = await this.authSecurityService.isInCoolingOff(request.auth.userPublicId);
    if (coolingOff.active) {
      throw new AppException(
        'ACCOUNT_IN_COOLING_OFF',
        HttpStatus.FORBIDDEN,
        'حساب کاربری به دلیل تغییرات امنیتی اخیر موقتاً در دوره محدودیت ۲۴ ساعته قرار دارد',
        { expiresAt: coolingOff.expiresAt },
      );
    }

    return true;
  }
}
