import fs from 'node:fs';
import { stripVTControlCharacters } from 'node:util';

export const BACKEND_DEV_LOG_PATH = '/tmp/bluebank-e2e-api.log';
export const API_BASE_URL = 'http://127.0.0.1:4000';
export const FIXTURE_PUBLIC_ID = '00000000-0000-7000-8000-000000000001';

function stripAnsi(value: string): string {
  return stripVTControlCharacters(value);
}

export function generateUniquePhone(seed: number): string {
  const suffix = String(Math.abs(seed) % 100_000_000).padStart(8, '0');
  return `091${suffix}`;
}

export function generateValidNationalCode(seed: number): string {
  const body = String(Math.abs(seed) % 100_000_000).padStart(8, '1');
  const firstNine = `1${body}`;
  let weightedSum = 0;
  for (let index = 0; index < 9; index += 1) {
    weightedSum += Number(firstNine[index]) * (10 - index);
  }
  const remainder = weightedSum % 11;
  const checkDigit = remainder < 2 ? remainder : 11 - remainder;
  return `${firstNine}${checkDigit}`;
}

export function generateUniqueUsername(seed: number): string {
  const suffix = String(Math.abs(seed) % 100_000_000).padStart(8, '0');
  return `e2e_${suffix}`;
}

export async function readOtpFromBackendLog(
  phoneNumber: string,
  timeoutMs: number = 10_000,
): Promise<string> {
  const escapedPhone = phoneNumber.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`Enrollment OTP for ${escapedPhone}: (\\d{6})`, 'g');
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    if (fs.existsSync(BACKEND_DEV_LOG_PATH)) {
      const content = stripAnsi(fs.readFileSync(BACKEND_DEV_LOG_PATH, 'utf8'));
      const matches = Array.from(content.matchAll(pattern));
      const latest = matches[matches.length - 1];
      if (latest?.[1]) {
        return latest[1];
      }
    }

    await new Promise((resolve) => setTimeout(resolve, 150));
  }

  throw new Error(
    `OTP for ${phoneNumber} not found in ${BACKEND_DEV_LOG_PATH} within ${timeoutMs}ms`,
  );
}

export function createMinimalValidMp4Buffer(): Buffer {
  // Valid ISO BMFF ftyp box: size=24, type='ftyp', majorBrand='isom', minorVersion=512, compatible='isom'
  const buffer = Buffer.alloc(32);
  buffer.writeUInt32BE(24, 0);
  buffer.write('ftyp', 4, 'ascii');
  buffer.write('isom', 8, 'ascii');
  buffer.writeUInt32BE(512, 12);
  buffer.write('isom', 16, 'ascii');
  buffer.writeUInt32BE(8, 24);
  buffer.write('mdat', 28, 'ascii');
  return buffer;
}
