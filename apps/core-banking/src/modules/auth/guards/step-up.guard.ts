import { type CanActivate, type ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FastifyRequest } from 'fastify';
import { AppException } from '../../../common/exceptions/app.exception';
import { extractRequestClientMeta } from '../crypto/request-meta.util';
import { AUTH_IS_PUBLIC_KEY } from '../decorators/public.decorator';
import {
  AUTH_STEP_UP_METADATA_KEY,
  type StepUpRequirementMetadata,
} from '../decorators/require-step-up.decorator';
import { AuthSecurityService } from '../services/auth-security.service';

@Injectable()
export class StepUpGuard implements CanActivate {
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

    const requirement = this.reflector.getAllAndOverride<StepUpRequirementMetadata>(
      AUTH_STEP_UP_METADATA_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!requirement) {
      return true;
    }

    const request = context.switchToHttp().getRequest<FastifyRequest>();
    if (!request.auth) {
      throw new AppException(
        'UNAUTHORIZED',
        HttpStatus.UNAUTHORIZED,
        'احراز هویت برای انجام عملیات حساس الزامی است',
      );
    }

    const rawHeader = request.headers['x-step-up-token'];
    if (typeof rawHeader !== 'string' || rawHeader.trim().length === 0) {
      throw new AppException(
        'STEP_UP_REQUIRED',
        HttpStatus.FORBIDDEN,
        'انجام این عملیات نیازمند تایید امنیتی دومرحله‌ای است',
        { action: requirement.action },
      );
    }

    const grantedScopes = await this.authSecurityService.verifyAndConsumeStepUpToken({
      token: rawHeader.trim(),
      auth: request.auth,
      action: requirement.action,
      bindFields: requirement.bindFields,
      grantedScopes: requirement.grantedScopes,
      requestBody: {
        ...(request.params && typeof request.params === 'object' ? request.params : {}),
        ...(request.body && typeof request.body === 'object' ? request.body : {}),
      },
      clientMeta: extractRequestClientMeta(request),
    });

    for (const scope of grantedScopes) {
      request.auth.scopes.add(scope);
    }
    request.auth.stepUpVerified = true;

    return true;
  }
}
