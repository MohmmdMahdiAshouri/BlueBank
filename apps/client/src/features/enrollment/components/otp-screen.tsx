'use client';

import { useState } from 'react';
import { AppHeader } from '@/components/layout/app-header';
import { NextButton } from '@/components/ui/next-button';
import { OtpInput } from '@/components/ui/otp-input';
import { ApiError } from '@/lib/api';
import { extractDigits } from '@/lib/digits';
import { useAppRouter } from '@/lib/navigation';
import { useVerifyEnrollmentOtp } from '../api/enrollment-hooks';
import { getEnrollmentApiErrorMessage } from '../messages';
import { getEnrollmentStepRoute } from '../steps';
import { useEnrollmentDraftStore } from '../store/enrollment-draft-store';
import { isCentrallyHandledEnrollmentError } from './enrollment-error-handler';
import { EnrollmentStepFrame } from './enrollment-layout';
import { useEnrollmentFixture } from './use-enrollment-fixture';

export function OtpScreen() {
  const router = useAppRouter();
  const fixture = useEnrollmentFixture();
  const draftPhone = useEnrollmentDraftStore((state) => state.phone);
  const markPhoneVerified = useEnrollmentDraftStore((state) => state.markPhoneVerified);
  const verifyMutation = useVerifyEnrollmentOtp();

  const [code, setCode] = useState(() => fixture?.initialInput ?? '');
  const [serverError, setServerError] = useState<string | undefined>(() =>
    fixture?.apiErrorCode
      ? getEnrollmentApiErrorMessage(new ApiError(fixture.apiErrorCode))
      : undefined,
  );

  const phone = fixture?.draft?.phone ?? draftPhone;
  const isBusy = Boolean(fixture?.isPending) || verifyMutation.isPending;
  const canSubmit = code.length === 6 && !isBusy;

  async function submitCode(rawCode: string) {
    const normalized = extractDigits(rawCode, 6);
    if (normalized.length !== 6 || isBusy) {
      return;
    }

    setServerError(undefined);
    try {
      const state = await verifyMutation.mutateAsync({ phoneNumber: phone, otp: normalized });
      markPhoneVerified(state.publicId);
      router.push(getEnrollmentStepRoute(state.publicId, state.currentStep));
    } catch (error) {
      if (isCentrallyHandledEnrollmentError(error)) {
        return;
      }

      setServerError(getEnrollmentApiErrorMessage(error));
    }
  }

  function handleChange(nextCode: string) {
    setCode(nextCode);
    if (serverError) {
      setServerError(undefined);
    }
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void submitCode(code);
      }}
      className="flex h-full min-h-0 flex-1 flex-col"
    >
      <EnrollmentStepFrame
        header={<AppHeader title="ساخت حساب کاربری" back="/enroll/phone" />}
        footer={
          <div className="flex items-center justify-end">
            <NextButton label="تایید کد" disabled={!canSubmit} />
          </div>
        }
      >
        <h2 className="pb-3 text-sm font-medium leading-5 text-foreground">
          کد تایید ارسال شده به <bdi>{phone}</bdi> را وارد کنید
        </h2>

        <OtpInput
          value={code}
          onChange={handleChange}
          onComplete={(completed) => {
            void submitCode(completed);
          }}
          disabled={isBusy}
          autoFocus={!fixture}
          forceActive={Boolean(fixture)}
        />

        {serverError ? (
          <p role="alert" className="pt-3 text-xs leading-4 text-destructive">
            {serverError}
          </p>
        ) : null}
      </EnrollmentStepFrame>
    </form>
  );
}
