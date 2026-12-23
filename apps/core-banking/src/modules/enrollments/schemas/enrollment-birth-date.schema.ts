import { z } from 'zod';

const GREGORIAN_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const MINIMUM_ENROLLMENT_AGE = 18;
const MAXIMUM_ENROLLMENT_AGE = 120;

export interface CalendarDateParts {
  year: number;
  month: number;
  day: number;
}

const TEHRAN_DATE_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Tehran',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function getTehranDateParts(now: Date): CalendarDateParts {
  const parts = TEHRAN_DATE_FORMATTER.formatToParts(now);
  const year = Number(parts.find((part) => part.type === 'year')?.value);
  const month = Number(parts.find((part) => part.type === 'month')?.value);
  const day = Number(parts.find((part) => part.type === 'day')?.value);

  return { year, month, day };
}

function isValidGregorianCalendarDate(parts: CalendarDateParts): boolean {
  if (parts.year < 1 || parts.month < 1 || parts.month > 12 || parts.day < 1 || parts.day > 31) {
    return false;
  }

  const candidate = new Date(0);
  candidate.setUTCFullYear(parts.year, parts.month - 1, parts.day);
  candidate.setUTCHours(0, 0, 0, 0);

  return (
    candidate.getUTCFullYear() === parts.year &&
    candidate.getUTCMonth() === parts.month - 1 &&
    candidate.getUTCDate() === parts.day
  );
}

function isDateAfter(left: CalendarDateParts, right: CalendarDateParts): boolean {
  if (left.year !== right.year) {
    return left.year > right.year;
  }
  if (left.month !== right.month) {
    return left.month > right.month;
  }
  return left.day > right.day;
}

function computeCompletedYears(birth: CalendarDateParts, today: CalendarDateParts): number {
  let age = today.year - birth.year;

  if (today.month < birth.month || (today.month === birth.month && today.day < birth.day)) {
    age -= 1;
  }

  return age;
}

export function createEnrollmentBirthDateSchema(nowProvider: () => Date = () => new Date()) {
  return z.object({
    birthDate: z
      .string({
        error: 'تاریخ تولد الزامی است و باید به صورت رشته ارسال شود',
      })
      .superRefine((value, ctx) => {
        const match = GREGORIAN_DATE_REGEX.exec(value);
        if (!match) {
          ctx.addIssue({
            code: 'custom',
            message: 'تاریخ تولد باید به قالب میلادی YYYY-MM-DD باشد',
          });
          return;
        }

        const birthParts: CalendarDateParts = {
          year: Number(match[1]),
          month: Number(match[2]),
          day: Number(match[3]),
        };

        if (!isValidGregorianCalendarDate(birthParts)) {
          ctx.addIssue({
            code: 'custom',
            message: 'تاریخ تولد میلادی وارد شده معتبر نیست',
          });
          return;
        }

        const todayTehran = getTehranDateParts(nowProvider());
        if (isDateAfter(birthParts, todayTehran)) {
          ctx.addIssue({
            code: 'custom',
            message: 'تاریخ تولد نمی‌تواند در آینده باشد',
          });
          return;
        }

        const completedYears = computeCompletedYears(birthParts, todayTehran);
        if (completedYears < MINIMUM_ENROLLMENT_AGE) {
          ctx.addIssue({
            code: 'custom',
            message: 'حداقل سن مجاز برای ثبت‌نام ۱۸ سال تمام است',
          });
          return;
        }

        if (completedYears > MAXIMUM_ENROLLMENT_AGE) {
          ctx.addIssue({
            code: 'custom',
            message: 'تاریخ تولد وارد شده معتبر نیست',
          });
        }
      })
      .meta({
        description:
          'Gregorian birth date (YYYY-MM-DD), not in the future, age 18-120 in Asia/Tehran',
        example: '1998-05-14',
      }),
  });
}

export const enrollmentBirthDateSchema = createEnrollmentBirthDateSchema();

export type EnrollmentBirthDateDto = z.infer<typeof enrollmentBirthDateSchema>;
