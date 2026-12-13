import { argon2, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const ARGON2_VERSION = 19;
export const ARGON2_DEFAULT_MEMORY_KIB = 19_456;
export const ARGON2_DEFAULT_PASSES = 2;
export const ARGON2_DEFAULT_PARALLELISM = 1;
export const ARGON2_DEFAULT_TAG_LENGTH = 32;
export const ARGON2_SALT_LENGTH = 16;

const MAX_VERIFICATION_MEMORY_KIB = 65_536;
const MAX_VERIFICATION_PASSES = 10;
const MAX_VERIFICATION_PARALLELISM = 4;
const UNPAD_BASE64_REGEX = /^[A-Za-z0-9+/]+$/;
const PHC_PARAMS_REGEX = /^m=(\d+),t=(\d+),p=(\d+)$/;
const PASSWORD_ASSOCIATED_DATA = 'bluebank:auth:password:v1';

export function encodeUnpaddedBase64(buffer: Buffer): string {
  return buffer.toString('base64').replace(/=+$/, '');
}

function decodeUnpaddedBase64(value: string): Buffer | null {
  if (!UNPAD_BASE64_REGEX.test(value)) {
    return null;
  }

  return Buffer.from(value, 'base64');
}

function deriveArgon2idAsync(params: {
  message: Buffer;
  nonce: Buffer;
  memory: number;
  passes: number;
  parallelism: number;
  tagLength: number;
  secret: Buffer;
  associatedData: Buffer;
}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    argon2('argon2id', params, (error, derivedKey) => {
      if (error) {
        reject(error);
        return;
      }
      resolve(derivedKey);
    });
  });
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

export function sha256Base64Url(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('base64url');
}

export function constantTimeStringEquals(left: string, right: string): boolean {
  const leftBuf = Buffer.from(left, 'utf8');
  const rightBuf = Buffer.from(right, 'utf8');
  if (leftBuf.length !== rightBuf.length) {
    return false;
  }

  return timingSafeEqual(leftBuf, rightBuf);
}

export function buildHmacRedisKey(
  prefix: string,
  domain: string,
  identifier: string,
  secret: string,
): string {
  const digest = createHmac('sha256', secret).update(`${domain}${identifier}`).digest('hex');

  return `${prefix}${digest}`;
}

export const DUMMY_ARGON2ID_HASH = `$argon2id$v=${ARGON2_VERSION}$m=${ARGON2_DEFAULT_MEMORY_KIB},t=${ARGON2_DEFAULT_PASSES},p=${ARGON2_DEFAULT_PARALLELISM}$${encodeUnpaddedBase64(Buffer.alloc(ARGON2_SALT_LENGTH))}$${encodeUnpaddedBase64(Buffer.alloc(ARGON2_DEFAULT_TAG_LENGTH))}`;

export async function hashArgon2id(
  plaintext: string,
  associatedData: string,
  secret: string,
): Promise<string> {
  const salt = randomBytes(ARGON2_SALT_LENGTH);
  const tag = await deriveArgon2idAsync({
    message: Buffer.from(plaintext, 'utf8'),
    nonce: salt,
    memory: ARGON2_DEFAULT_MEMORY_KIB,
    passes: ARGON2_DEFAULT_PASSES,
    parallelism: ARGON2_DEFAULT_PARALLELISM,
    tagLength: ARGON2_DEFAULT_TAG_LENGTH,
    secret: Buffer.from(secret, 'utf8'),
    associatedData: Buffer.from(associatedData, 'utf8'),
  });

  return `$argon2id$v=${ARGON2_VERSION}$m=${ARGON2_DEFAULT_MEMORY_KIB},t=${ARGON2_DEFAULT_PASSES},p=${ARGON2_DEFAULT_PARALLELISM}$${encodeUnpaddedBase64(salt)}$${encodeUnpaddedBase64(tag)}`;
}

export async function verifyArgon2id(
  plaintext: string,
  encodedHash: string,
  associatedData: string,
  secret: string,
): Promise<boolean> {
  const parts = encodedHash.split('$');
  if (parts.length !== 6 || parts[0] !== '' || parts[1] !== 'argon2id') {
    return false;
  }

  if (parts[2] !== `v=${ARGON2_VERSION}`) {
    return false;
  }

  const paramMatch = PHC_PARAMS_REGEX.exec(parts[3]);
  if (!paramMatch) {
    return false;
  }

  const memory = Number.parseInt(paramMatch[1], 10);
  const passes = Number.parseInt(paramMatch[2], 10);
  const parallelism = Number.parseInt(paramMatch[3], 10);
  if (
    memory < 8 * parallelism ||
    memory > MAX_VERIFICATION_MEMORY_KIB ||
    passes < 1 ||
    passes > MAX_VERIFICATION_PASSES ||
    parallelism < 1 ||
    parallelism > MAX_VERIFICATION_PARALLELISM
  ) {
    return false;
  }

  const salt = decodeUnpaddedBase64(parts[4]);
  const expectedTag = decodeUnpaddedBase64(parts[5]);
  if (!salt || !expectedTag || salt.length < ARGON2_SALT_LENGTH || expectedTag.length < 16) {
    return false;
  }

  const derivedTag = await deriveArgon2idAsync({
    message: Buffer.from(plaintext, 'utf8'),
    nonce: salt,
    memory,
    passes,
    parallelism,
    tagLength: expectedTag.length,
    secret: Buffer.from(secret, 'utf8'),
    associatedData: Buffer.from(associatedData, 'utf8'),
  });

  return derivedTag.length === expectedTag.length && timingSafeEqual(derivedTag, expectedTag);
}

export async function hashPassword(password: string, pepper: string): Promise<string> {
  return hashArgon2id(password, PASSWORD_ASSOCIATED_DATA, pepper);
}

export async function verifyPassword(
  password: string,
  encodedHash: string,
  pepper: string,
): Promise<boolean> {
  return verifyArgon2id(password, encodedHash, PASSWORD_ASSOCIATED_DATA, pepper);
}
