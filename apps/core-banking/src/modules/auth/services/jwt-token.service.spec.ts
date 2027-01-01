import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { HttpStatus } from '@nestjs/common';
import { SignJWT, decodeJwt } from 'jose';
import { AppException } from '../../../common/exceptions/app.exception';
import type { AppConfigService } from '../../../config/app-config.service';
import type { Env } from '../../../config/env.config';
import {
  JWT_ACCESS_TOKEN_TTL_SECONDS,
  JWT_ALGORITHM,
  JWT_AUDIENCE,
  JWT_ISSUER,
} from '../auth.constants';
import { JwtTokenService } from './jwt-token.service';

const TEST_JWT_SECRET = 'test-jwt-secret-key-with-at-least-32-bytes-length!';
const OTHER_JWT_SECRET = 'different-jwt-secret-key-with-at-least-32-bytes!';
const TEST_USER_PUBLIC_ID = '0195f1f2-1234-7abc-8def-1234567890ab';

function createService(secret: string = TEST_JWT_SECRET): JwtTokenService {
  const mockConfig = {
    get: <K extends keyof Env>(key: K): Env[K] => {
      if (key === 'JWT_SECRET') {
        return secret as Env[K];
      }
      throw new Error(`Unexpected config key: ${key}`);
    },
  } as unknown as AppConfigService;

  return new JwtTokenService(mockConfig);
}

function createUnsignedAlgNoneToken(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${header}.${body}.`;
}

async function assertInvalidTokenError(fn: () => Promise<unknown>): Promise<void> {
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

describe('JwtTokenService', () => {
  it('signs and verifies a valid HS256 token with expected claims and no PII', async () => {
    // Arrange
    const service = createService();

    // Act
    const signed = await service.signAccessToken({
      publicId: TEST_USER_PUBLIC_ID,
      roles: ['ADMIN', 'CUSTOMER'],
    });
    const verified = await service.verifyAccessToken(signed.accessToken);
    const claims = decodeJwt(signed.accessToken);

    // Assert
    assert.equal(signed.expiresIn, JWT_ACCESS_TOKEN_TTL_SECONDS);
    assert.equal(signed.expiresIn, 7 * 24 * 60 * 60);
    assert.deepEqual(verified, {
      publicId: TEST_USER_PUBLIC_ID,
      roles: ['ADMIN', 'CUSTOMER'],
    });
    assert.deepEqual(Object.keys(claims).sort(), ['aud', 'exp', 'iat', 'iss', 'roles', 'sub']);
    assert.equal(claims.sub, TEST_USER_PUBLIC_ID);
    assert.equal(claims.iss, JWT_ISSUER);
    assert.equal(claims.aud, JWT_AUDIENCE);
    assert.equal(typeof claims.iat, 'number');
    assert.equal(typeof claims.exp, 'number');
    assert.equal((claims.exp ?? 0) - (claims.iat ?? 0), JWT_ACCESS_TOKEN_TTL_SECONDS);
  });

  it('rejects an expired token with AUTH_TOKEN_INVALID', async () => {
    // Arrange
    const service = createService();
    const secretKey = new TextEncoder().encode(TEST_JWT_SECRET);
    const nowSeconds = Math.floor(Date.now() / 1000);
    const expiredToken = await new SignJWT({ roles: ['CUSTOMER'] })
      .setProtectedHeader({ alg: JWT_ALGORITHM })
      .setSubject(TEST_USER_PUBLIC_ID)
      .setIssuer(JWT_ISSUER)
      .setAudience(JWT_AUDIENCE)
      .setIssuedAt(nowSeconds - 3600)
      .setExpirationTime(nowSeconds - 60)
      .sign(secretKey);

    // Act & Assert
    await assertInvalidTokenError(() => service.verifyAccessToken(expiredToken));
  });

  it('rejects a tampered token or token signed with a different secret', async () => {
    // Arrange
    const service = createService();
    const otherService = createService(OTHER_JWT_SECRET);
    const signed = await service.signAccessToken({
      publicId: TEST_USER_PUBLIC_ID,
      roles: ['CUSTOMER'],
    });
    const otherSigned = await otherService.signAccessToken({
      publicId: TEST_USER_PUBLIC_ID,
      roles: ['CUSTOMER'],
    });
    const parts = signed.accessToken.split('.');
    const tamperedPayload = Buffer.from(
      JSON.stringify({
        sub: TEST_USER_PUBLIC_ID,
        roles: ['GOD'],
        iss: JWT_ISSUER,
        aud: JWT_AUDIENCE,
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + JWT_ACCESS_TOKEN_TTL_SECONDS,
      }),
    ).toString('base64url');
    const tamperedToken = `${parts[0]}.${tamperedPayload}.${parts[2]}`;

    // Act & Assert
    await assertInvalidTokenError(() => service.verifyAccessToken(tamperedToken));
    await assertInvalidTokenError(() => service.verifyAccessToken(otherSigned.accessToken));
  });

  it('rejects a token with wrong audience or wrong issuer', async () => {
    // Arrange
    const service = createService();
    const secretKey = new TextEncoder().encode(TEST_JWT_SECRET);
    const nowSeconds = Math.floor(Date.now() / 1000);
    const wrongAudToken = await new SignJWT({ roles: ['CUSTOMER'] })
      .setProtectedHeader({ alg: JWT_ALGORITHM })
      .setSubject(TEST_USER_PUBLIC_ID)
      .setIssuer(JWT_ISSUER)
      .setAudience('wrong-audience')
      .setIssuedAt(nowSeconds)
      .setExpirationTime(nowSeconds + 600)
      .sign(secretKey);
    const wrongIssToken = await new SignJWT({ roles: ['CUSTOMER'] })
      .setProtectedHeader({ alg: JWT_ALGORITHM })
      .setSubject(TEST_USER_PUBLIC_ID)
      .setIssuer('wrong-issuer')
      .setAudience(JWT_AUDIENCE)
      .setIssuedAt(nowSeconds)
      .setExpirationTime(nowSeconds + 600)
      .sign(secretKey);

    // Act & Assert
    await assertInvalidTokenError(() => service.verifyAccessToken(wrongAudToken));
    await assertInvalidTokenError(() => service.verifyAccessToken(wrongIssToken));
  });

  it('rejects an unsigned alg:none token', async () => {
    // Arrange
    const service = createService();
    const nowSeconds = Math.floor(Date.now() / 1000);
    const algNoneToken = createUnsignedAlgNoneToken({
      sub: TEST_USER_PUBLIC_ID,
      roles: ['GOD'],
      iss: JWT_ISSUER,
      aud: JWT_AUDIENCE,
      iat: nowSeconds,
      exp: nowSeconds + 600,
    });

    // Act & Assert
    await assertInvalidTokenError(() => service.verifyAccessToken(algNoneToken));
  });
});
