'use client';

import { useState } from 'react';
import { AppHeader } from '@/components/layout/app-header';
import { Field } from '@/components/ui/field';
import { Icons } from '@/components/ui/icons';
import { JalaliDateWheel } from '@/components/ui/jalali-date-wheel';
import { NextButton } from '@/components/ui/next-button';
import { formatJalaliDate, parseJalaliDate, type JalaliDate } from '@/lib/jalali';
import { useAppRouter } from '@/lib/navigation';
import { useSetBirthDate } from '../api/enrollment-hooks';
import { jalaliToGregorianIso } from '../api/mappers';
import { getEnrollmentApiErrorMessage, VALIDATION_MESSAGES } from '../messages';
import { createBirthDateSchema } from '../schemas/enrollment-schemas';
import { getEnrollmentBackRoute, getEnrollmentStepRoute } from '../steps';
import { useEnrollmentDraftStore } from '../store/enrollment-draft-store';
import { isCentrallyHandledEnrollmentError } from './enrollment-error-handler';
import { EnrollmentStepFrame } from './enrollment-layout';
import { useEnrollmentFixture } from './use-enrollment-fixture';
import { useEnrollmentPublicId } from './use-enrollment-public-id';

const DEFAULT_BIRTH_DATE: JalaliDate = { year: 1380, month: 1, day: 1 };

export function BirthDateScreen() {
  const router = useAppRouter();
  const fixture = useEnrollmentFixture();
  const publicId = useEnrollmentPublicId();
  const draftBirthDate = useEnrollmentDraftStore((state) => state.birthDate);
  const setBirthDate = useEnrollmentDraftStore((state) => state.setBirthDate);
  const birthDateMutation = useSetBirthDate(publicId);

  const [selected, setSelected] = useState<JalaliDate>(() => {
    const initial = fixture?.draft?.birthDate ?? draftBirthDate;
    return parseJalaliDate(initial) ?? DEFAULT_BIRTH_DATE;
  });
  const [serverError, setServerError] = useState<string | undefined>(undefined);

  const referenceDate = fixture?.referenceDate;
  const formatted = formatJalaliDate(selected);
  const validationResult = createBirthDateSchema(referenceDate).safeParse({ birthDate: formatted });
  const isValidAge = validationResult.success;
  const validationMessage = !validationResult.success
    ? validationResult.error.issues[0]?.message
    : VALIDATION_MESSAGES.birthDateTooYoung;

  async function handleContinue() {
    if (!isValidAge || birthDateMutation.isPending) {
      return;
    }

    setServerError(undefined);
    try {
      const birthDateIso = jalaliToGregorianIso(formatted);
      const state = await birthDateMutation.mutateAsync({ birthDate: birthDateIso });
      setBirthDate(formatted);
      router.push(getEnrollmentStepRoute(state.publicId, 'REFERRAL_CODE'));
    } catch (error) {
      if (isCentrallyHandledEnrollmentError(error)) {
        return;
      }

      setServerError(getEnrollmentApiErrorMessage(error));
    }
  }

  return (
    <EnrollmentStepFrame
      header={
        <AppHeader title="ساخت حساب کاربری" back={getEnrollmentBackRoute(publicId, 'BIRTH_DATE')} />
      }
      footerClassName="pt-0 pb-[var(--spacing-safe-bottom)]"
      footer={
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-4">
            <p className="text-xs leading-4 text-muted-foreground">{validationMessage}</p>
            <NextButton
              type="button"
              label="ادامه"
              disabled={!isValidAge || birthDateMutation.isPending}
              onClick={() => void handleContinue()}
            />
          </div>

          <JalaliDateWheel
            value={selected}
            onChange={(next) => {
              setSelected(next);
              if (serverError) {
                setServerError(undefined);
              }
            }}
            referenceDate={referenceDate}
          />
        </div>
      }
    >
      <h2 className="pb-3 text-sm font-medium leading-5 text-foreground">
        تاریخ تولد خود را وارد کنید
      </h2>

      <Field
        label="تاریخ تولد"
        error={serverError}
        icon={<Icons.calendar className="size-5" strokeWidth={1.75} />}
      >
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
