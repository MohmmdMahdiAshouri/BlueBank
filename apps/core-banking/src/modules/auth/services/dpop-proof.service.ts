import { HttpStatus, Injectable } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import {
  calculateJwkThumbprint,
  decodeProtectedHeader,
  importJWK,
  jwtVerify,
  type JWK,
} from 'jose';
import { constantTimeStringEquals, sha256Base64Url } from '../../../common/crypto/argon2id.crypto';
import { AppException } from '../../../common/exceptions/app.exception';
import { RedisService } from '../../../common/redis/redis.service';
import {
  AUTH_REDIS_KEYS,
  DPOP_JTI_TTL_SECONDS,
  DPOP_MAX_IAT_SKEW_SECONDS,
} from '../auth.constants';

const ALLOWED_DPOP_ALGORITHMS = new Set(['ES256', 'ES384', 'EdDSA', 'PS256']);
const ALLOWED_DPOP_KEY_TYPES = new Set(['EC', 'OKP', 'RSA']);
const PRIVATE_JWK_FIELDS = ['d', 'p', 'q', 'dp', 'dq', 'qi', 'oth'] as const;
const DPOP_JTI_REGEX = /^[A-Za-z0-9._:-]{1,128}$/;

export interface VerifiedDpopProof {
  jkt: string;
  jti: string;
  htm: string;
  htu: string;
  iat: number;
}

export interface VerifyDpopOptions {
  accessToken?: string;
  expectedJkt?: string;
}

function extractSingleHeader(
  headerValue: string | string[] | undefined,
  missingCode: string,
  missingMessage: string,
): string {
  if (typeof headerValue !== 'string' || headerValue.trim().length === 0) {
    throw new AppException(missingCode, HttpStatus.UNAUTHORIZED, missingMessage);
  }

  return headerValue.trim();
}

function assertPublicJwkOnly(candidate: unknown): JWK {
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
    throw new AppException(
      'DPOP_PROOF_INVALID',
      HttpStatus.UNAUTHORIZED,
      'هدر کلید عمومی در اثبات DPoP معتبر نیست',
    );
  }

  const jwk = candidate as Record<string, unknown>;
  if (typeof jwk.kty !== 'string' || !ALLOWED_DPOP_KEY_TYPES.has(jwk.kty)) {
    throw new AppException(
      'DPOP_PROOF_INVALID',
      HttpStatus.UNAUTHORIZED,
      'نوع کلید JWK در اثبات DPoP پشتیبانی نمی‌شود',
    );
  }

  for (const privateField of PRIVATE_JWK_FIELDS) {
    if (jwk[privateField] !== undefined) {
      throw new AppException(
        'DPOP_PROOF_INVALID',
        HttpStatus.UNAUTHORIZED,
        'کلید خصوصی نباید در هدر JWK اثبات DPoP قرار گیرد',
      );
    }
  }

  return jwk as JWK;
}

function resolveExpectedRequestUrl(request: FastifyRequest): URL {
  const protocol = request.protocol || 'http';
  const host = request.host || request.headers.host || 'localhost';
  const rawPath = (request.url || '/').split('?')[0].split('#')[0] || '/';

  try {
    return new URL(`${protocol}://${host}${rawPath}`);
  } catch {
    throw new AppException(
      'DPOP_PROOF_INVALID',
      HttpStatus.UNAUTHORIZED,
      'نشانی درخواست برای اعتبارسنجی DPoP قابل تشخیص نیست',
    );
  }
}

@Injectable()
export class DpopProofService {
  constructor(private readonly redisService: RedisService) {}

  async verifyRequestProof(
    request: FastifyRequest,
    options: VerifyDpopOptions = {},
  ): Promise<VerifiedDpopProof> {
    const rawProof = extractSingleHeader(
      request.headers.dpop,
      'DPOP_PROOF_MISSING',
      'هدر امنیتی DPoP الزامی است',
    );

    let protectedHeader: ReturnType<typeof decodeProtectedHeader>;
    try {
      protectedHeader = decodeProtectedHeader(rawProof);
    } catch {
      throw new AppException(
        'DPOP_PROOF_INVALID',
        HttpStatus.UNAUTHORIZED,
        'ساختار هدر اثبات DPoP نامعتبر است',
      );
    }

    if (protectedHeader.typ !== 'dpop+jwt') {
      throw new AppException(
        'DPOP_PROOF_INVALID',
        HttpStatus.UNAUTHORIZED,
        'نوع توکن اثبات DPoP باید dpop+jwt باشد',
      );
    }

    const alg = protectedHeader.alg;
    if (typeof alg !== 'string' || !ALLOWED_DPOP_ALGORITHMS.has(alg)) {
      throw new AppException(
        'DPOP_PROOF_INVALID',
        HttpStatus.UNAUTHORIZED,
        'الگوریتم امضای اثبات DPoP مجاز نیست',
      );
    }

    const jwk = assertPublicJwkOnly(protectedHeader.jwk);

    let payload: Record<string, unknown>;
    try {
      const publicKey = await importJWK(jwk, alg);
      const verified = await jwtVerify(rawProof, publicKey, {
        algorithms: [alg],
        typ: 'dpop+jwt',
      });
      payload = verified.payload as Record<string, unknown>;
    } catch {
      throw new AppException(
        'DPOP_PROOF_INVALID',
        HttpStatus.UNAUTHORIZED,
        'امضای اثبات DPoP معتبر نیست',
      );
    }

    const jti = payload.jti;
    const htm = payload.htm;
    const htu = payload.htu;
    const iat = payload.iat;

    if (typeof jti !== 'string' || !DPOP_JTI_REGEX.test(jti)) {
      throw new AppException(
        'DPOP_PROOF_INVALID',
        HttpStatus.UNAUTHORIZED,
        'شناسه jti در اثبات DPoP نامعتبر است',
      );
    }

    if (typeof htm !== 'string' || htm.toUpperCase() !== request.method.toUpperCase()) {
      throw new AppException(
        'DPOP_PROOF_INVALID',
        HttpStatus.UNAUTHORIZED,
        'متد HTTP در اثبات DPoP با درخواست مطابقت ندارد',
      );
    }

    if (typeof htu !== 'string') {
      throw new AppException(
        'DPOP_PROOF_INVALID',
        HttpStatus.UNAUTHORIZED,
        'نشانی htu در اثبات DPoP الزامی است',
      );
    }

    let proofUrl: URL;
    try {
      proofUrl = new URL(htu);
    } catch {
      throw new AppException(
        'DPOP_PROOF_INVALID',
        HttpStatus.UNAUTHORIZED,
        'قالب نشانی htu در اثبات DPoP نامعتبر است',
      );
    }

    const expectedUrl = resolveExpectedRequestUrl(request);
    if (
      proofUrl.search !== '' ||
      proofUrl.hash !== '' ||
      proofUrl.origin !== expectedUrl.origin ||
      proofUrl.pathname !== expectedUrl.pathname
    ) {
      throw new AppException(
        'DPOP_PROOF_INVALID',
        HttpStatus.UNAUTHORIZED,
        'نشانی htu در اثبات DPoP با مسیر درخواست مطابقت ندارد',
      );
    }

    const nowSeconds = Math.floor(Date.now() / 1000);
    if (typeof iat !== 'number' || Math.abs(nowSeconds - iat) > DPOP_MAX_IAT_SKEW_SECONDS) {
      throw new AppException(
        'DPOP_PROOF_INVALID',
        HttpStatus.UNAUTHORIZED,
        'زمان صدور اثبات DPoP خارج از بازه مجاز است',
      );
    }

    if (options.accessToken !== undefined) {
      const ath = payload.ath;
      const expectedAth = sha256Base64Url(options.accessToken);
      if (typeof ath !== 'string' || !constantTimeStringEquals(ath, expectedAth)) {
        throw new AppException(
          'DPOP_PROOF_INVALID',
          HttpStatus.UNAUTHORIZED,
          'هش توکن دسترسی (ath) در اثبات DPoP تطابق ندارد',
        );
      }
    }

    const jkt = await calculateJwkThumbprint(jwk, 'sha256');
    if (options.expectedJkt !== undefined && !constantTimeStringEquals(jkt, options.expectedJkt)) {
      throw new AppException(
        'DPOP_KEY_MISMATCH',
        HttpStatus.UNAUTHORIZED,
        'کلید اثبات DPoP با کلید متصل به توکن مطابقت ندارد',
      );
    }

    const replayKey = `${AUTH_REDIS_KEYS.dpopJtiPrefix}${jti}`;
    const isFresh = await this.redisService.setNx(replayKey, '1', DPOP_JTI_TTL_SECONDS);
    if (!isFresh) {
      throw new AppException(
        'DPOP_REPLAY_DETECTED',
        HttpStatus.UNAUTHORIZED,
        'استفاده مجدد از اثبات DPoP شناسایی و مسدود شد',
      );
    }

    return {
      jkt,
      jti,
      htm: htm.toUpperCase(),
      htu: proofUrl.toString(),
      iat,
    };
  }
}
