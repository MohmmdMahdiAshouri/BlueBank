'use client';

import { useState } from 'react';
import { AppHeader } from '@/components/layout/app-header';
import { Field } from '@/components/ui/field';
import { Icons } from '@/components/ui/icons';
import { JalaliDateWheel } from '@/components/ui/jalali-date-wheel';
import { NextButton } from '@/components/ui/next-button';
import {
  formatJalaliDate,
  isAtLeastAge,
  MIN_ENROLLMENT_AGE,
  parseJalaliDate,
  type JalaliDate,
} from '@/lib/jalali';
import { useAppRouter } from '@/lib/navigation';
import { VALIDATION_MESSAGES } from '../messages';
import { useEnrollmentDraftStore } from '../store/enrollment-draft-store';
import { EnrollmentStepFrame } from './enrollment-layout';
import { useEnrollmentFixture } from './use-enrollment-fixture';

const DEFAULT_BIRTH_DATE: JalaliDate = { year: 1380, month: 1, day: 1 };

export function BirthDateScreen() {
  const router = useAppRouter();
  const fixture = useEnrollmentFixture();
  const draftBirthDate = useEnrollmentDraftStore((state) => state.birthDate);
  const setBirthDate = useEnrollmentDraftStore((state) => state.setBirthDate);

  const [selected, setSelected] = useState<JalaliDate>(() => {
    const initial = fixture?.draft?.birthDate ?? draftBirthDate;
    return parseJalaliDate(initial) ?? DEFAULT_BIRTH_DATE;
  });

  const referenceDate = fixture?.referenceDate;
  const isValidAge = isAtLeastAge(selected, MIN_ENROLLMENT_AGE, referenceDate);
  const formatted = formatJalaliDate(selected);

  function handleContinue() {
    if (!isValidAge) {
      return;
    }

    setBirthDate(formatted);
    router.push('/enroll/referral');
  }

  return (
    <EnrollmentStepFrame
      header={<AppHeader title="ساخت حساب کاربری" back="/enroll/full-name" />}
      footerClassName="pt-0 pb-[var(--spacing-safe-bottom)]"
      footer={
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-4">
            <p className="text-xs leading-4 text-muted-foreground">
              {VALIDATION_MESSAGES.birthDateTooYoung}
            </p>
            <NextButton
              type="button"
              label="ادامه"
              disabled={!isValidAge}
              onClick={handleContinue}
            />
          </div>

          <JalaliDateWheel value={selected} onChange={setSelected} referenceDate={referenceDate} />
        </div>
      }
    >
      <h2 className="pb-3 text-sm font-medium leading-5 text-foreground">
        تاریخ تولد خود را وارد کنید
      </h2>

      <Field label="تاریخ تولد" icon={<Icons.calendar className="size-5" strokeWidth={1.75} />}>
        {(controlProps) => (
          <input
            {...controlProps}
            type="text"
            readOnly
            value={formatted}
            aria-label="تاریخ تولد انتخاب‌شده"
            dir="ltr"
            className={`${controlProps.className} cursor-default text-end`}
          />
        )}
      </Field>
    </EnrollmentStepFrame>
  );
}
