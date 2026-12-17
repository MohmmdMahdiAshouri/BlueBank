import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync } from 'node:crypto';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { exportJWK, SignJWT } from 'jose';
import type { FastifyRequest } from 'fastify';
import { AppException } from '../../common/exceptions/app.exception';
import type { RedisService } from '../../common/redis/redis.service';
import type { AppConfigService } from '../../config/app-config.service';
import { validateEnv, type Env } from '../../config/env.config';
import {
  canonicalizePayload,
  computeStepUpPayloadHash,
  extractStepUpPayloadSummary,
} from './crypto/canonical-payload.util';
import { AUTH_BLOCK_COOLING_OFF_KEY } from './decorators/block-during-cooling-off.decorator';
import { AUTH_IS_PUBLIC_KEY } from './decorators/public.decorator';
import { AUTH_REQUIRED_SCOPES_KEY } from './decorators/require-scopes.decorator';
import {
  AUTH_STEP_UP_METADATA_KEY,
  type StepUpRequirementMetadata,
} from './decorators/require-step-up.decorator';
import { CoolingOffGuard } from './guards/cooling-off.guard';
import { ScopesGuard } from './guards/scopes.guard';
import { StepUpGuard } from './guards/step-up.guard';
import type { AuthContext } from './interfaces/auth-context.interface';
import type { AuthSecurityService } from './services/auth-security.service';
import { DpopProofService } from './services/dpop-proof.service';
import { TokenKeyService } from './services/token-key.service';

function createMockConfig(overrides: Partial<Env> = {}): AppConfigService {
  const env: Env = {
    ...validateEnv({}),
    ...overrides,
  };

  return {
    get: <K extends keyof Env>(key: K): Env[K] => env[key],
  } as unknown as AppConfigService;
}

function createHttpExecutionContext(
  request: Partial<FastifyRequest> & { auth?: AuthContext },
): ExecutionContext {
  const handler = () => undefined;
  class DummyController {}

  return {
    getType: () => 'http',
    getHandler: () => handler,
    getClass: () => DummyController,
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => ({}),
      getNext: () => undefined,
    }),
  } as unknown as ExecutionContext;
}

describe('Auth security unit tests', () => {
  describe('TokenKeyService & key rotation (JWKS)', () => {
    it('signs tokens with active kid and verifies both active and rotated verification keys', async () => {
      // Arrange
      const oldEcPair = generateKeyPairSync('ec', {
        namedCurve: 'prime256v1',
        privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
        publicKeyEncoding: { type: 'spki', format: 'pem' },
      });
      const newEdPair = generateKeyPairSync('ed25519', {
        privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
        publicKeyEncoding: { type: 'spki', format: 'pem' },
      });

      const oldConfig = createMockConfig({
        AUTH_JWT_SIGNING_ALG: 'ES256',
        AUTH_JWT_ACTIVE_KID: 'old-ec-kid',
        AUTH_JWT_PRIVATE_KEY_PEM: oldEcPair.privateKey,
      });
      const oldKeyService = new TokenKeyService(oldConfig);
      await oldKeyService.onModuleInit();

      const rotatedConfig = createMockConfig({
        AUTH_JWT_SIGNING_ALG: 'EdDSA',
        AUTH_JWT_ACTIVE_KID: 'new-ed-kid',
        AUTH_JWT_PRIVATE_KEY_PEM: newEdPair.privateKey,
        AUTH_JWT_VERIFICATION_KEYS: [
          { kid: 'old-ec-kid', alg: 'ES256', publicKeyPem: oldEcPair.publicKey },
        ],
      });
      const rotatedKeyService = new TokenKeyService(rotatedConfig);
      await rotatedKeyService.onModuleInit();

      // Act
      const oldSigned = await oldKeyService.signAccessToken({
        sub: '0195a3d4-7c1b-7000-8000-000000000001',
        sid: '0195a3d4-7c1b-7000-8000-000000000010',
        jkt: 'thumbprint-1',
        scopes: ['accounts:read'],
      });
      const newSigned = await rotatedKeyService.signAccessToken({
        sub: '0195a3d4-7c1b-7000-8000-000000000001',
        sid: '0195a3d4-7c1b-7000-8000-000000000011',
        jkt: 'thumbprint-2',
        scopes: ['accounts:read', 'transfers:initiate'],
      });
      const jwks = await rotatedKeyService.getJwks();
      const verifiedOld = await rotatedKeyService.verifyAccessToken(oldSigned.accessToken);
      const verifiedNew = await rotatedKeyService.verifyAccessToken(newSigned.accessToken);

      // Assert
      assert.equal(jwks.keys.length, 2);
      assert.deepEqual(
        jwks.keys.map((k) => k.kid),
        ['new-ed-kid', 'old-ec-kid'],
      );
      assert.equal(verifiedOld.sid, '0195a3d4-7c1b-7000-8000-000000000010');
      assert.equal(verifiedNew.sid, '0195a3d4-7c1b-7000-8000-000000000011');
      assert.ok(verifiedNew.scopes.has('transfers:initiate'));
    });
  });

  describe('DpopProofService (RFC 9449 & replay protection)', () => {
    it('accepts valid proof on first request and rejects DPoP replay with the same jti', async () => {
      // Arrange
      const seenJtis = new Set<string>();
      const redisMock = {
        setNx: mock.fn(async (key: string) => {
          if (seenJtis.has(key)) {
            return false;
          }
          seenJtis.add(key);
          return true;
        }),
      } as unknown as RedisService;

      const dpopService = new DpopProofService(redisMock);
      const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
      const publicJwk = await exportJWK(publicKey);
      const accessToken = 'sample.jwt.token';
      const ath = createHash('sha256').update(accessToken).digest('base64url');
      const dpopJwt = await new SignJWT({
        jti: 'unique-jti-replay-check-1',
        htm: 'POST',
        htu: 'https://api.bluebank.local/api/v1/transfers',
        ath,
      })
        .setProtectedHeader({ alg: 'ES256', typ: 'dpop+jwt', jwk: publicJwk })
        .setIssuedAt()
        .sign(privateKey);

      const request = {
        method: 'POST',
        protocol: 'https',
        host: 'api.bluebank.local',
        url: '/api/v1/transfers?ignore=query',
        headers: { dpop: dpopJwt },
      } as unknown as FastifyRequest;

      // Act
      const firstResult = await dpopService.verifyRequestProof(request, { accessToken });
      let replayError: unknown;
      try {
        await dpopService.verifyRequestProof(request, { accessToken });
      } catch (error) {
        replayError = error;
      }

      // Assert
      assert.equal(firstResult.jti, 'unique-jti-replay-check-1');
      assert.ok(replayError instanceof AppException);
      assert.equal(replayError.code, 'DPOP_REPLAY_DETECTED');
      assert.equal(replayError.getStatus(), 401);
    });

    it('rejects DPoP proof containing private JWK parameters without consuming jti', async () => {
      // Arrange
      const setNxMock = mock.fn(async () => true);
      const redisMock = { setNx: setNxMock } as unknown as RedisService;
      const dpopService = new DpopProofService(redisMock);
      const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
      const fullPrivateJwk = await exportJWK(privateKey);

      const dpopJwt = await new SignJWT({
        jti: 'private-jwk-leak-1',
        htm: 'GET',
        htu: 'https://api.bluebank.local/api/v1/auth/sessions',
      })
        .setProtectedHeader({ alg: 'ES256', typ: 'dpop+jwt', jwk: fullPrivateJwk })
        .setIssuedAt()
        .sign(privateKey);

      const request = {
        method: 'GET',
        protocol: 'https',
        host: 'api.bluebank.local',
        url: '/api/v1/auth/sessions',
        headers: { dpop: dpopJwt },
      } as unknown as FastifyRequest;

      let caughtError: unknown;

      // Act
      try {
        await dpopService.verifyRequestProof(request);
      } catch (error) {
        caughtError = error;
      }

      // Assert
      assert.ok(caughtError instanceof AppException);
      assert.equal(caughtError.code, 'DPOP_PROOF_INVALID');
      assert.equal(caughtError.getStatus(), 401);
      assert.equal(setNxMock.mock.callCount(), 0);
    });
  });

  describe('Canonical payload Dynamic Linking & Guards', () => {
    it('computes identical SHA-256 payload hashes regardless of key ordering and detects mutation', () => {
      // Arrange
      const original = { currency: 'IRR', amount: 1_500_000, destinationAccount: 'IR0123' };
      const reordered = {
        destinationAccount: 'IR0123',
        amount: 1_500_000,
        currency: 'IRR',
        extra: undefined,
      };
      const tampered = { currency: 'IRR', amount: 1_500_001, destinationAccount: 'IR0123' };

      // Act
      const canonical1 = canonicalizePayload(original);
      const canonical2 = canonicalizePayload(reordered);
      const hash1 = computeStepUpPayloadHash('TRANSFER_EXECUTE', original);
      const hash2 = computeStepUpPayloadHash('TRANSFER_EXECUTE', reordered);
      const hashTampered = computeStepUpPayloadHash('TRANSFER_EXECUTE', tampered);
      const extracted = extractStepUpPayloadSummary(
        { amount: 500, destinationAccount: 'IR9', currency: 'IRR', note: 'ignored' },
        ['amount', 'destinationAccount', 'currency'],
      );

      // Assert
      assert.equal(canonical1, canonical2);
      assert.equal(hash1, hash2);
      assert.notEqual(hash1, hashTampered);
      assert.deepEqual(extracted, { amount: 500, destinationAccount: 'IR9', currency: 'IRR' });
    });

    it('ScopesGuard rejects missing scopes with 403 INSUFFICIENT_SCOPE', () => {
      // Arrange
      const reflector = {
        getAllAndOverride: mock.fn((key: string) => {
          if (key === AUTH_IS_PUBLIC_KEY) return false;
          if (key === AUTH_REQUIRED_SCOPES_KEY) return ['transfers:execute'];
          return undefined;
        }),
      } as unknown as Reflector;
      const guard = new ScopesGuard(reflector);
      const ctx = createHttpExecutionContext({
        auth: {
          userPublicId: 'user-1',
          sid: 'sid-1',
          jti: 'jti-1',
          jkt: 'jkt-1',
          scopes: new Set(['accounts:read', 'transfers:initiate']),
          stepUpVerified: false,
        },
      });
      let caughtError: unknown;

      // Act
      try {
        guard.canActivate(ctx);
      } catch (error) {
        caughtError = error;
      }

      // Assert
      assert.ok(caughtError instanceof AppException);
      assert.equal(caughtError.code, 'INSUFFICIENT_SCOPE');
      assert.equal(caughtError.getStatus(), 403);
      assert.deepEqual(caughtError.details, { missingScopes: ['transfers:execute'] });
    });

    it('CoolingOffGuard rejects active cooling-off with 403 ACCOUNT_IN_COOLING_OFF and expiresAt', async () => {
      // Arrange
      const expiresAt = '2026-12-12T12:00:00.000Z';
      const reflector = {
        getAllAndOverride: mock.fn((key: string) => {
          if (key === AUTH_IS_PUBLIC_KEY) return false;
          if (key === AUTH_BLOCK_COOLING_OFF_KEY) return true;
          return undefined;
        }),
      } as unknown as Reflector;
      const authSecurityService = {
        isInCoolingOff: mock.fn(async () => ({ active: true, expiresAt })),
      } as unknown as AuthSecurityService;
      const guard = new CoolingOffGuard(reflector, authSecurityService);
      const ctx = createHttpExecutionContext({
        auth: {
          userPublicId: 'user-1',
          sid: 'sid-1',
          jti: 'jti-1',
          jkt: 'jkt-1',
          scopes: new Set(['accounts:read']),
          stepUpVerified: false,
        },
      });
      let caughtError: unknown;

      // Act
      try {
        await guard.canActivate(ctx);
      } catch (error) {
        caughtError = error;
      }

      // Assert
      assert.ok(caughtError instanceof AppException);
      assert.equal(caughtError.code, 'ACCOUNT_IN_COOLING_OFF');
      assert.equal(caughtError.getStatus(), 403);
      assert.deepEqual(caughtError.details, { expiresAt });
    });

    it('StepUpGuard rejects missing token with 403 STEP_UP_REQUIRED and grants elevated scopes when verified', async () => {
      // Arrange
      const requirement: StepUpRequirementMetadata = {
        action: 'TRANSFER_EXECUTE',
        bindFields: ['amount', 'destinationAccount', 'currency'],
        grantedScopes: ['transfers:execute'],
      };
      const reflector = {
        getAllAndOverride: mock.fn((key: string) => {
          if (key === AUTH_IS_PUBLIC_KEY) return false;
          if (key === AUTH_STEP_UP_METADATA_KEY) return requirement;
          return undefined;
        }),
      } as unknown as Reflector;
      const authSecurityService = {
        verifyAndConsumeStepUpToken: mock.fn(async () => ['transfers:execute']),
      } as unknown as AuthSecurityService;
      const guard = new StepUpGuard(reflector, authSecurityService);

      const auth: AuthContext = {
        userPublicId: 'user-1',
        sid: 'sid-1',
        jti: 'jti-1',
        jkt: 'jkt-1',
        scopes: new Set(['accounts:read', 'transfers:initiate']),
        stepUpVerified: false,
      };
      const missingCtx = createHttpExecutionContext({
        headers: {},
        body: { amount: 1000 },
        auth,
      });
      const validCtx = createHttpExecutionContext({
        headers: { 'x-step-up-token': 'valid-stepup-token' },
        body: { amount: 1000, destinationAccount: 'IR1', currency: 'IRR' },
        params: {},
        auth,
      });

      let missingError: unknown;

      // Act
      try {
        await guard.canActivate(missingCtx);
      } catch (error) {
        missingError = error;
      }
      const allowed = await guard.canActivate(validCtx);

      // Assert
      assert.ok(missingError instanceof AppException);
      assert.equal(missingError.code, 'STEP_UP_REQUIRED');
      assert.equal(missingError.getStatus(), 403);
      assert.deepEqual(missingError.details, { action: 'TRANSFER_EXECUTE' });
      assert.equal(allowed, true);
      assert.equal(auth.stepUpVerified, true);
      assert.equal(auth.scopes.has('transfers:execute'), true);
    });
  });
});
