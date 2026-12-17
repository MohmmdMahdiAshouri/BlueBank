export interface AuthContext {
  userPublicId: string;
  sid: string;
  jti: string;
  jkt: string;
  scopes: Set<string>;
  stepUpVerified: boolean;
}

declare module 'fastify' {
  interface FastifyRequest {
    auth?: AuthContext;
  }
}
