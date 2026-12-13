export const AUTH_REFRESH_COOKIE_PATH = '/api/v1/auth/refresh';
export const AUTH_JWKS_ENDPOINT = '/api/v1/auth/.well-known/jwks.json';

export const AUTH_BASELINE_SCOPES = [
  'accounts:read',
  'transactions:read',
  'transfers:initiate',
  'cards:manage',
] as const;

export const AUTH_ELEVATED_SCOPES = {
  TRANSFER_EXECUTE: 'transfers:execute',
  LIMIT_CHANGE: 'limits:manage',
  SECURITY_MANAGE: 'security:manage',
} as const;

export const STEP_UP_ACTIONS = {
  TRANSFER_EXECUTE: {
    action: 'TRANSFER_EXECUTE',
    grantedScopes: [AUTH_ELEVATED_SCOPES.TRANSFER_EXECUTE],
    bindFields: ['amount', 'destinationAccount', 'currency'] as readonly string[],
  },
  LIMIT_CHANGE: {
    action: 'LIMIT_CHANGE',
    grantedScopes: [AUTH_ELEVATED_SCOPES.LIMIT_CHANGE],
    bindFields: ['dailyLimit', 'monthlyLimit', 'currency'] as readonly string[],
  },
  PASSKEY_REVOKE: {
    action: 'PASSKEY_REVOKE',
    grantedScopes: [AUTH_ELEVATED_SCOPES.SECURITY_MANAGE],
    bindFields: ['credentialId'] as readonly string[],
  },
} as const;

export type StepUpActionName = keyof typeof STEP_UP_ACTIONS;

export const AUTH_REDIS_KEYS = {
  revokedSessionPrefix: 'revoked:sid:',
  dpopJtiPrefix: 'dpop:jti:',
  webAuthnChallengePrefix: 'webauthn:challenge:',
  stepUpChallengePrefix: 'stepup:challenge:',
  stepUpTokenPrefix: 'stepup:token:',
  coolingOffUserPrefix: 'cooldown:user:',
  recoveryUsernamePrefix: 'auth:recovery:username:',
  recoveryPasswordPrefix: 'auth:recovery:password:',
  recoveryResetTokenPrefix: 'auth:recovery:reset:',
} as const;

export const AUTH_LOCKOUT_POLICY = {
  maxFailedLoginAttempts: 5,
  lockDurationSeconds: 900,
} as const;

export const AUTH_RECOVERY_OTP_POLICY = {
  challengeTtlSeconds: 180,
  cooldownTtlSeconds: 60,
  hourlyLimit: 5,
  hourlyTtlSeconds: 3600,
  verifyHourlyLimit: 3,
  verifyHourlyTtlSeconds: 900,
  verifyMissingLimit: 5,
  verifyMissingTtlSeconds: 300,
  resetTokenTtlSeconds: 300,
} as const;

export const WEBAUTHN_CHALLENGE_TTL_SECONDS = 120;
export const DPOP_MAX_IAT_SKEW_SECONDS = 60;
export const DPOP_JTI_TTL_SECONDS = 60;
export const SMS_PROVIDER_TOKEN = Symbol('SMS_PROVIDER');
