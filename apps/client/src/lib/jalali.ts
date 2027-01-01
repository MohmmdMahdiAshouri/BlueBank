export interface JalaliDate {
  year: number;
  month: number;
  day: number;
}

export const JALALI_MONTH_NAMES = [
  'فروردین',
  'اردیبهشت',
  'خرداد',
  'تیر',
  'مرداد',
  'شهریور',
  'مهر',
  'آبان',
  'آذر',
  'دی',
  'بهمن',
  'اسفند',
] as const;

export const MIN_ENROLLMENT_AGE = 18;
export const MAX_ENROLLMENT_AGE = 120;

const TEHRAN_DATE_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Tehran',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function getTehranGregorianDate(referenceDate: Date = new Date()): Date {
  const parts = TEHRAN_DATE_FORMATTER.formatToParts(referenceDate);
  const year = Number(parts.find((part) => part.type === 'year')?.value);
  const month = Number(parts.find((part) => part.type === 'month')?.value);
  const day = Number(parts.find((part) => part.type === 'day')?.value);
  return new Date(year, month - 1, day);
}

function div(a: number, b: number): number {
  return Math.trunc(a / b);
}

function mod(a: number, b: number): number {
  return a - div(a, b) * b;
}

const JALALI_BREAKS = [
  -61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635, 2060, 2097, 2192, 2262, 2324, 2394,
  2456, 3178,
] as const;

function jalCal(jy: number): { leap: number; gy: number; march: number } {
  const gy = jy + 621;
  let leapJ = -14;
  let jp: number = JALALI_BREAKS[0];

  if (jy < jp || jy >= JALALI_BREAKS[JALALI_BREAKS.length - 1]) {
    throw new RangeError(`Jalali year out of supported range: ${jy}`);
  }

  let jump = 0;
  for (let i = 1; i < JALALI_BREAKS.length; i += 1) {
    const jm = JALALI_BREAKS[i];
    jump = jm - jp;
    if (jy < jm) {
      break;
    }

    leapJ = leapJ + div(jump, 33) * 8 + div(mod(jump, 33), 4);
    jp = jm;
  }

  let n = jy - jp;
  leapJ = leapJ + div(n, 33) * 8 + div(mod(n, 33) + 3, 4);
  if (mod(jump, 33) === 4 && jump - n === 4) {
    leapJ += 1;
  }

  const leapG = div(gy, 4) - div((div(gy, 100) + 1) * 3, 4) - 150;
  const march = 20 + leapJ - leapG;

  if (jump - n < 6) {
    n = n - jump + div(jump + 4, 33) * 33;
  }

  let leap = mod(mod(n + 1, 33) - 1, 4);
  if (leap === -1) {
    leap = 4;
  }

  return { leap, gy, march };
}

function g2d(gy: number, gm: number, gd: number): number {
  let d =
    div((gy + div(gm - 8, 6) + 100100) * 1461, 4) +
    div(153 * mod(gm + 9, 12) + 2, 5) +
    gd -
    34840408;
  d = d - div(div(gy + 100100 + div(gm - 8, 6), 100) * 3, 4) + 752;
  return d;
}

function d2g(jdn: number): { gy: number; gm: number; gd: number } {
  let j = 4 * jdn + 139361631;
  j = j + div(div(4 * jdn + 183187720, 146097) * 3, 4) * 4 - 3908;
  const i = div(mod(j, 1461), 4) * 5 + 308;
  const gd = div(mod(i, 153), 5) + 1;
  const gm = mod(div(i, 153), 12) + 1;
  const gy = div(j, 1461) - 100100 + div(8 - gm, 6);
  return { gy, gm, gd };
}

export function isLeapJalaliYear(jy: number): boolean {
  return jalCal(jy).leap === 0;
}

export function getDaysInJalaliMonth(jy: number, jm: number): number {
  if (jm <= 6) {
    return 31;
  }

  if (jm <= 11) {
    return 30;
  }

  return isLeapJalaliYear(jy) ? 30 : 29;
}

export function gregorianToJalali(date: Date): JalaliDate {
  const gy = date.getFullYear();
  const gm = date.getMonth() + 1;
  const gd = date.getDate();

  let jy = gy - 621;
  const r = jalCal(jy);
  const jdn1f = g2d(gy, 3, r.march);
  const jdn = g2d(gy, gm, gd);
  let k = jdn - jdn1f;

  if (k >= 0) {
    if (k <= 185) {
      const jm = 1 + div(k, 31);
      const jd = mod(k, 31) + 1;
      return { year: jy, month: jm, day: jd };
    }

    k -= 186;
  } else {
    jy -= 1;
    k += 179;
    if (r.leap === 1) {
      k += 1;
    }
  }

  const jm = 7 + div(k, 30);
  const jd = mod(k, 30) + 1;
  return { year: jy, month: jm, day: jd };
}

export function jalaliToGregorian(date: JalaliDate): Date {
  const { gy, march } = jalCal(date.year);
  const jdn =
    g2d(gy, 3, march) +
    (date.month - 1) * 31 -
    div(date.month, 7) * (date.month - 7) +
    date.day -
    1;
  const greg = d2g(jdn);
  return new Date(greg.gy, greg.gm - 1, greg.gd);
}

export function getCurrentJalaliDate(referenceDate: Date = new Date()): JalaliDate {
  return gregorianToJalali(getTehranGregorianDate(referenceDate));
}

export function getBirthYearRange(referenceDate: Date = new Date()): {
  minYear: number;
  maxYear: number;
  years: number[];
} {
  const current = getCurrentJalaliDate(referenceDate);
  const maxYear = current.year - MIN_ENROLLMENT_AGE;
  const minYear = current.year - MAX_ENROLLMENT_AGE;
  const years: number[] = [];

  for (let year = maxYear; year >= minYear; year -= 1) {
    years.push(year);
  }

  return { minYear, maxYear, years };
}

export function isAtLeastAge(
  birthDate: JalaliDate,
  minAge: number = MIN_ENROLLMENT_AGE,
  referenceDate: Date = new Date(),
): boolean {
  const today = getCurrentJalaliDate(referenceDate);
  let age = today.year - birthDate.year;

  if (
    today.month < birthDate.month ||
    (today.month === birthDate.month && today.day < birthDate.day)
  ) {
    age -= 1;
  }

  return age >= minAge;
}

export function clampJalaliDate(date: JalaliDate): JalaliDate {
  const month = Math.min(12, Math.max(1, date.month));
  const maxDay = getDaysInJalaliMonth(date.year, month);
  const day = Math.min(maxDay, Math.max(1, date.day));
  return { year: date.year, month, day };
}

export function formatJalaliDate(date: JalaliDate): string {
  const year = String(date.year).padStart(4, '0');
  const month = String(date.month).padStart(2, '0');
  const day = String(date.day).padStart(2, '0');
  return `${year}/${month}/${day}`;
}

export function parseJalaliDate(value: string): JalaliDate | null {
  const match = /^(\d{4})\/(\d{2})\/(\d{2})$/.exec(value.trim());
  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (month < 1 || month > 12) {
    return null;
  }

  const maxDay = getDaysInJalaliMonth(year, month);
  if (day < 1 || day > maxDay) {
    return null;
  }

  return { year, month, day };
}
