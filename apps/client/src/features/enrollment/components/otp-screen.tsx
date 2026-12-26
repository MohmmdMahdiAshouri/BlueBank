'use client';

import { useState } from 'react';
import { AppHeader } from '@/components/layout/app-header';
import { NextButton } from '@/components/ui/next-button';
import { OtpInput } from '@/components/ui/otp-input';
import { extractDigits } from '@/lib/digits';
import { useAppRouter } from '@/lib/navigation';
import { useVerifyOtp } from '../api/hooks';
import { EnrollmentError } from '../api/types';
import { getEnrollmentErrorMessage } from '../messages';
import { useEnrollmentDraftStore } from '../store/enrollment-draft-store';
import { EnrollmentStepFrame } from './enrollment-layout';
import { useEnrollmentFixture } from './use-enrollment-fixture';

export function OtpScreen() {
  const router = useAppRouter();
  const fixture = useEnrollmentFixture();
  const draftPhone = useEnrollmentDraftStore((state) => state.phone);
  const markPhoneVerified = useEnrollmentDraftStore((state) => state.markPhoneVerified);
  const verifyMutation = useVerifyOtp();

  const [code, setCode] = useState(() => fixture?.initialInput ?? '');
  const [serverError, setServerError] = useState<string | undefined>(() =>
    fixture?.errorCode
      ? getEnrollmentErrorMessage(new EnrollmentError(fixture.errorCode))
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
      const result = await verifyMutation.mutateAsync({ phone, code: normalized });
      markPhoneVerified(result.enrollmentId);
      router.push('/enroll/national-id');
    } catch (error) {
      setServerError(getEnrollmentErrorMessage(error));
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
