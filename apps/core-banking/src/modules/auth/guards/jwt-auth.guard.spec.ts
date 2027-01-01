import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { type ExecutionContext, HttpStatus } from '@nestjs/common';
import { SignJWT } from 'jose';
import { AppException } from '../../../common/exceptions/app.exception';
import type { AppConfigService } from '../../../config/app-config.service';
import type { Env } from '../../../config/env.config';
import { JWT_ALGORITHM, JWT_AUDIENCE, JWT_ISSUER } from '../auth.constants';
import { JwtTokenService } from '../services/jwt-token.service';
import { type AuthenticatedRequest, JwtAuthGuard } from './jwt-auth.guard';

const TEST_JWT_SECRET = 'guard-test-jwt-secret-key-with-at-least-32-bytes!';
const TEST_USER_PUBLIC_ID = '0195f1f2-1234-7abc-8def-1234567890ab';

function createGuardFixture() {
  const mockConfig = {
    get: <K extends keyof Env>(key: K): Env[K] => {
      if (key === 'JWT_SECRET') {
        return TEST_JWT_SECRET as Env[K];
      }
      throw new Error(`Unexpected config key: ${key}`);
    },
  } as unknown as AppConfigService;

  const jwtTokenService = new JwtTokenService(mockConfig);
  const guard = new JwtAuthGuard(jwtTokenService);
  return { guard, jwtTokenService };
}

function createMockContext(authorization?: string): {
  context: ExecutionContext;
  request: AuthenticatedRequest;
} {
  const request = {
    headers: authorization === undefined ? {} : { authorization },
  } as unknown as AuthenticatedRequest;

  const context = {
    switchToHttp: () => ({
      getRequest: () => request,
    }),
  } as unknown as ExecutionContext;

  return { context, request };
}

async function assertUnauthorized(fn: () => Promise<unknown>): Promise<void> {
  let caughtError: unknown;
  try {
    await fn();
  } catch (error) {
    caughtError = error;
  }

  assert.ok(caughtError instanceof AppException);
  assert.equal(caughtError.code, 'AUTH_TOKEN_INVALID');
  assert.equal(caughtError.getStatus(), HttpStatus.UNAUTHORIZED);
}

describe('JwtAuthGuard', () => {
  it('accepts a valid Bearer token and attaches { publicId, roles } to the request', async () => {
    // Arrange
    const { guard, jwtTokenService } = createGuardFixture();
    const { accessToken } = await jwtTokenService.signAccessToken({
      publicId: TEST_USER_PUBLIC_ID,
      roles: ['ADMIN'],
    });
    const { context, request } = createMockContext(`Bearer ${accessToken}`);

    // Act
    const allowed = await guard.canActivate(context);

    // Assert
    assert.equal(allowed, true);
    assert.deepEqual(request.user, {
      publicId: TEST_USER_PUBLIC_ID,
      roles: ['ADMIN'],
    });
  });

  it('rejects missing or malformed Authorization headers with AUTH_TOKEN_INVALID', async () => {
    // Arrange
    const { guard } = createGuardFixture();
    const missing = createMockContext(undefined);
    const empty = createMockContext('');
    const basic = createMockContext('Basic abc123');
    const bearerOnly = createMockContext('Bearer   ');
    const extraParts = createMockContext('Bearer part1 part2');

    // Act & Assert
    for (const fixture of [missing, empty, basic, bearerOnly, extraParts]) {
      await assertUnauthorized(() => guard.canActivate(fixture.context));
      assert.equal(fixture.request.user, undefined);
    }
  });

  it('rejects expired, tampered, wrong-aud, wrong-iss, and alg:none tokens with AUTH_TOKEN_INVALID', async () => {
    // Arrange
    const { guard, jwtTokenService } = createGuardFixture();
    const secretKey = new TextEncoder().encode(TEST_JWT_SECRET);
    const nowSeconds = Math.floor(Date.now() / 1000);
    const valid = await jwtTokenService.signAccessToken({
      publicId: TEST_USER_PUBLIC_ID,
      roles: ['CUSTOMER'],
    });
    const tampered = `${valid.accessToken.slice(0, -2)}xx`;
    const expired = await new SignJWT({ roles: ['CUSTOMER'] })
      .setProtectedHeader({ alg: JWT_ALGORITHM })
      .setSubject(TEST_USER_PUBLIC_ID)
      .setIssuer(JWT_ISSUER)
      .setAudience(JWT_AUDIENCE)
      .setIssuedAt(nowSeconds - 3600)
      .setExpirationTime(nowSeconds - 10)
      .sign(secretKey);
    const wrongAud = await new SignJWT({ roles: ['CUSTOMER'] })
      .setProtectedHeader({ alg: JWT_ALGORITHM })
      .setSubject(TEST_USER_PUBLIC_ID)
      .setIssuer(JWT_ISSUER)
      .setAudience('other-aud')
      .setIssuedAt(nowSeconds)
      .setExpirationTime(nowSeconds + 600)
      .sign(secretKey);
    const wrongIss = await new SignJWT({ roles: ['CUSTOMER'] })
      .setProtectedHeader({ alg: JWT_ALGORITHM })
      .setSubject(TEST_USER_PUBLIC_ID)
      .setIssuer('other-iss')
      .setAudience(JWT_AUDIENCE)
      .setIssuedAt(nowSeconds)
      .setExpirationTime(nowSeconds + 600)
      .sign(secretKey);
    const algNone = `${Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url')}.${Buffer.from(
      JSON.stringify({
        sub: TEST_USER_PUBLIC_ID,
        roles: ['GOD'],
        iss: JWT_ISSUER,
        aud: JWT_AUDIENCE,
        iat: nowSeconds,
        exp: nowSeconds + 600,
      }),
    ).toString('base64url')}.`;

    // Act & Assert
    for (const badToken of [expired, tampered, wrongAud, wrongIss, algNone]) {
      const fixture = createMockContext(`Bearer ${badToken}`);
      await assertUnauthorized(() => guard.canActivate(fixture.context));
      assert.equal(fixture.request.user, undefined);
    }
  });
});
