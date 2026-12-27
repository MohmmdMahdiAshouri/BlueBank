import {
  formatJalaliDate,
  gregorianToJalali,
  jalaliToGregorian,
  parseJalaliDate,
} from '../../../lib/jalali.ts';

const GREGORIAN_ISO_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

function formatLocalGregorianIso(date: Date): string {
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseGregorianIso(value: string): Date | null {
  const match = GREGORIAN_ISO_REGEX.exec(value.trim());
  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }

  const checkUtc = new Date(Date.UTC(year, month - 1, day));
  if (
    checkUtc.getUTCFullYear() !== year ||
    checkUtc.getUTCMonth() !== month - 1 ||
    checkUtc.getUTCDate() !== day
  ) {
    return null;
  }

  return new Date(year, month - 1, day);
}

export function jalaliToGregorianIso(jalaliDate: string): string {
  const parsed = parseJalaliDate(jalaliDate);
  if (!parsed) {
    throw new Error(`Invalid Jalali date: ${jalaliDate}`);
  }

  return formatLocalGregorianIso(jalaliToGregorian(parsed));
}

export function gregorianIsoToJalali(isoDate: string): string {
  const parsed = parseGregorianIso(isoDate);
  if (!parsed) {
    throw new Error(`Invalid Gregorian ISO date: ${isoDate}`);
  }

  return formatJalaliDate(gregorianToJalali(parsed));
}
