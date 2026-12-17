import type { FastifyReply } from 'fastify';
import type { AppConfigService } from '../../../config/app-config.service';
import { AUTH_REFRESH_COOKIE_PATH } from '../auth.constants';

export function setRefreshTokenCookie(
  reply: FastifyReply,
  config: AppConfigService,
  refreshToken: string,
): void {
  const cookieName = config.get('AUTH_COOKIE_NAME');
  const secure = config.get('AUTH_COOKIE_SECURE');
  const maxAge = config.get('AUTH_REFRESH_TTL_SECONDS');

  reply.setCookie(cookieName, refreshToken, {
    httpOnly: true,
    secure,
    sameSite: 'strict',
    path: AUTH_REFRESH_COOKIE_PATH,
    maxAge,
  });
}

export function clearRefreshTokenCookie(reply: FastifyReply, config: AppConfigService): void {
  const cookieName = config.get('AUTH_COOKIE_NAME');
  const secure = config.get('AUTH_COOKIE_SECURE');

  reply.clearCookie(cookieName, {
    httpOnly: true,
    secure,
    sameSite: 'strict',
    path: AUTH_REFRESH_COOKIE_PATH,
  });
}
