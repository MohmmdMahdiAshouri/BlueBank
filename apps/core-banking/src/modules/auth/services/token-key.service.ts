import { createPublicKey, randomUUID } from 'node:crypto';
import { HttpStatus, Injectable, type OnModuleInit } from '@nestjs/common';
import {
  exportJWK,
  importPKCS8,
  importSPKI,
  jwtVerify,
  SignJWT,
  type CryptoKey,
  type JWK,
} from 'jose';
import { AppException } from '../../../common/exceptions/app.exception';
import { AppConfigService } from '../../../config/app-config.service';
import type { JwtSigningAlgorithm } from '../../../config/env.config';

export interface AccessTokenSignInput {
  sub: string;
  sid: string;
  jkt: string;
  scopes: readonly string[];
}

export interface VerifiedAccessToken {
  sub: string;
  sid: string;
  jti: string;
  jkt: string;
  scopes: Set<string>;
  exp: number;
}

interface VerificationKeyEntry {
  kid: string;
  alg: JwtSigningAlgorithm;
  publicKey: CryptoKey;
  jwk: JWK;
}

@Injectable()
export class TokenKeyService implements OnModuleInit {
  private activeKid = '';
  private activeAlg: JwtSigningAlgorithm = 'EdDSA';
  private activePrivateKey: CryptoKey | null = null;
  private initPromise: Promise<void> | null = null;
  private readonly verificationKeys = new Map<string, VerificationKeyEntry>();

  constructor(private readonly appConfigService: AppConfigService) {}

  async onModuleInit(): Promise<void> {
    await this.ensureInitialized();
  }

  private async ensureInitialized(): Promise<void> {
    if (this.activePrivateKey) {
      return;
    }

    if (!this.initPromise) {
      this.initPromise = this.initializeKeys();
    }

    await this.initPromise;
  }

  private async initializeKeys(): Promise<void> {
    const activeKid = this.appConfigService.get('AUTH_JWT_ACTIVE_KID');
    const activeAlg = this.appConfigService.get('AUTH_JWT_SIGNING_ALG');
    const privateKeyPem = this.appConfigService.get('AUTH_JWT_PRIVATE_KEY_PEM');

    const privateKey = await importPKCS8(privateKeyPem, activeAlg);
    const publicKeyObject = createPublicKey(privateKeyPem);
    const spkiPem = publicKeyObject.export({ type: 'spki', format: 'pem' }) as string;
    const activePublicKey = await importSPKI(spkiPem, activeAlg);
    const activeJwk = await exportJWK(activePublicKey);

    this.activeKid = activeKid;
    this.activeAlg = activeAlg;
    this.activePrivateKey = privateKey;

    this.verificationKeys.set(activeKid, {
      kid: activeKid,
      alg: activeAlg,
      publicKey: activePublicKey,
      jwk: {
        ...activeJwk,
        kid: activeKid,
        alg: activeAlg,
        use: 'sig',
      },
    });

    const extraKeys = this.appConfigService.get('AUTH_JWT_VERIFICATION_KEYS');
    for (const entry of extraKeys) {
      if (this.verificationKeys.has(entry.kid)) {
        continue;
      }

      const publicKey = await importSPKI(entry.publicKeyPem, entry.alg);
      const jwk = await exportJWK(publicKey);
      this.verificationKeys.set(entry.kid, {
        kid: entry.kid,
        alg: entry.alg,
        publicKey,
        jwk: {
          ...jwk,
          kid: entry.kid,
          alg: entry.alg,
          use: 'sig',
        },
      });
    }
  }

  async signAccessToken(input: AccessTokenSignInput): Promise<{
    accessToken: string;
    expiresIn: number;
    jti: string;
  }> {
    await this.ensureInitialized();
    if (!this.activePrivateKey) {
      throw new Error('Auth JWT signing key is not initialized');
    }

    const expiresIn = this.appConfigService.get('AUTH_ACCESS_TTL_SECONDS');
    const issuer = this.appConfigService.get('AUTH_JWT_ISSUER');
    const audience = this.appConfigService.get('AUTH_JWT_AUDIENCE');
    const jti = randomUUID();

    const accessToken = await new SignJWT({
      sid: input.sid,
      scope: input.scopes.join(' '),
      cnf: { jkt: input.jkt },
    })
      .setProtectedHeader({
        alg: this.activeAlg,
        typ: 'at+jwt',
        kid: this.activeKid,
      })
      .setSubject(input.sub)
      .setJti(jti)
      .setIssuer(issuer)
      .setAudience(audience)
      .setIssuedAt()
      .setExpirationTime(`${expiresIn}s`)
      .sign(this.activePrivateKey);

    return { accessToken, expiresIn, jti };
  }

  async verifyAccessToken(token: string): Promise<VerifiedAccessToken> {
    await this.ensureInitialized();

    const issuer = this.appConfigService.get('AUTH_JWT_ISSUER');
    const audience = this.appConfigService.get('AUTH_JWT_AUDIENCE');

    let verifiedPayload: Record<string, unknown>;
    try {
      const result = await jwtVerify(
        token,
        (protectedHeader) => {
          if (protectedHeader.typ !== 'at+jwt') {
            throw new Error('Invalid access token typ');
          }

          const kid = protectedHeader.kid;
          if (typeof kid !== 'string' || !this.verificationKeys.has(kid)) {
            throw new Error('Unknown JWT key ID');
          }

          const keyEntry = this.verificationKeys.get(kid)!;
          if (protectedHeader.alg !== keyEntry.alg) {
            throw new Error('JWT algorithm mismatch for kid');
          }

          return keyEntry.publicKey;
        },
        {
          issuer,
          audience,
          algorithms: ['EdDSA', 'ES256'],
        },
      );
      verifiedPayload = result.payload as Record<string, unknown>;
    } catch {
      throw new AppException(
        'ACCESS_TOKEN_INVALID',
        HttpStatus.UNAUTHORIZED,
        'توکن دسترسی نامعتبر یا منقضی شده است',
      );
    }

    const sub = verifiedPayload.sub;
    const sid = verifiedPayload.sid;
    const jti = verifiedPayload.jti;
    const exp = verifiedPayload.exp;
    const cnf = verifiedPayload.cnf as { jkt?: unknown } | undefined;
    const scopeClaim = verifiedPayload.scope;

    if (
      typeof sub !== 'string' ||
      typeof sid !== 'string' ||
      typeof jti !== 'string' ||
      typeof exp !== 'number' ||
      !cnf ||
      typeof cnf.jkt !== 'string' ||
      typeof scopeClaim !== 'string'
    ) {
      throw new AppException(
        'ACCESS_TOKEN_INVALID',
        HttpStatus.UNAUTHORIZED,
        'ساختار توکن دسترسی نامعتبر است',
      );
    }

    const scopes = new Set(
      scopeClaim
        .split(' ')
        .map((item) => item.trim())
        .filter((item) => item.length > 0),
    );

    return {
      sub,
      sid,
      jti,
      jkt: cnf.jkt,
      scopes,
      exp,
    };
  }

  async getJwks(): Promise<{ keys: JWK[] }> {
    await this.ensureInitialized();
    return {
      keys: Array.from(this.verificationKeys.values()).map((entry) => entry.jwk),
    };
  }
}
