import type { FastifyRequest } from 'fastify';
import type { RequestClientMeta } from '../services/auth-session.service';

export function extractRequestClientMeta(request: FastifyRequest): RequestClientMeta {
  const userAgentHeader = request.headers['user-agent'];
  const userAgent =
    typeof userAgentHeader === 'string' && userAgentHeader.trim().length > 0
      ? userAgentHeader.trim().slice(0, 512)
      : null;

  const requestId =
    typeof request.id === 'string' && request.id.trim().length > 0 ? request.id : null;

  return {
    ipAddress: request.ip || '0.0.0.0',
    userAgent,
    requestId,
  };
}
