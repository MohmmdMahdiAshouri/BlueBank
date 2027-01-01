'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { AppHeader } from '@/components/layout/app-header';
import { Field } from '@/components/ui/field';
import { Icons } from '@/components/ui/icons';
import { NextButton } from '@/components/ui/next-button';
import { ApiError } from '@/lib/api';
import { useAppRouter } from '@/lib/navigation';
import { useCreateEnrollmentChallenge } from '../api/hooks';
import { getEnrollmentApiErrorMessage } from '../messages';
import { phoneSchema, type PhoneFormValues } from '../schemas/enrollment-schemas';
import { useEnrollmentDraftStore } from '../store/enrollment-draft-store';
import { EnrollmentStepFrame } from './enrollment-layout';
import { useEnrollmentFixture } from './use-enrollment-fixture';

export function PhoneScreen() {
  const router = useAppRouter();
  const fixture = useEnrollmentFixture();
  const draftPhone = useEnrollmentDraftStore((state) => state.phone);
  const sessionNotice = useEnrollmentDraftStore((state) => state.sessionNotice);
  const setPhone = useEnrollmentDraftStore((state) => state.setPhone);
  const setAcceptedTerms = useEnrollmentDraftStore((state) => state.setAcceptedTerms);
  const setSessionNotice = useEnrollmentDraftStore((state) => state.setSessionNotice);
  const challengeMutation = useCreateEnrollmentChallenge();

  const [serverError, setServerError] = useState<string | undefined>(() =>
    fixture?.apiErrorCode
      ? getEnrollmentApiErrorMessage(new ApiError(fixture.apiErrorCode))
      : undefined,
  );

  const form = useForm<PhoneFormValues>({
    resolver: zodResolver(phoneSchema),
    mode: 'onTouched',
    defaultValues: {
      phone: fixture?.initialInput ?? draftPhone,
    },
  });

  const watchedPhone = useWatch({ control: form.control, name: 'phone' }) ?? '';
  const fieldError = form.formState.errors.phone?.message ?? serverError;
  const canSubmit =
    phoneSchema.safeParse({ phone: watchedPhone }).success && !challengeMutation.isPending;

  useEffect(() => {
    if (!fixture?.touched) {
      return;
    }

    void form.trigger('phone');
  }, [fixture?.touched, form]);

  async function onSubmit(values: PhoneFormValues) {
    setServerError(undefined);
    setSessionNotice(null);

    const parsed = phoneSchema.safeParse(values);
    if (!parsed.success) {
      return;
    }

    try {
      await challengeMutation.mutateAsync({ phoneNumber: parsed.data.phone });
      setAcceptedTerms(true);
      setPhone(parsed.data.phone);
      router.push('/enroll/otp');
    } catch (error) {
      setServerError(getEnrollmentApiErrorMessage(error));
    }
  }

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="flex h-full min-h-0 flex-1 flex-col">
      <EnrollmentStepFrame
        header={
          <AppHeader
            title="ساخت حساب کاربری"
            back="/enroll/overview"
            supportDefaultOpen={Boolean(fixture?.supportSheetOpen)}
          />
        }
        footer={
          <div className="flex items-center justify-between gap-4">
            <p className="text-xs leading-4 text-brand-600">
              در ادامه کد تایید برای شما ارسال می‌شود
            </p>
            <NextButton label="ارسال کد تایید" disabled={!canSubmit} />
          </div>
        }
      >
        <h2 className="pb-3 text-sm font-medium leading-5 text-foreground">
          شماره تلفن همراه خود را وارد کنید
        </h2>

        {sessionNotice && !fixture ? (
          <p
            role="alert"
            className="mb-3 rounded-xl bg-destructive/10 px-3 py-2 text-xs leading-5 text-destructive"
          >
            {sessionNotice}
          </p>
        ) : null}

        <Field
          label="شماره تلفن همراه"
          error={fieldError}
          icon={<Icons.phone className="size-5" strokeWidth={1.75} />}
        >
          {(controlProps) => {
            const registration = form.register('phone', {
              onChange: () => {
                setServerError(undefined);
                if (sessionNotice) {
                  setSessionNotice(null);
                }
              },
            });

            return (
              <input
                {...controlProps}
                {...registration}
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                autoFocus={Boolean(fixture?.focus)}
                maxLength={18}
                placeholder="مانند: 0912 345 6789"
                dir={watchedPhone ? 'ltr' : 'rtl'}
                className={`${controlProps.className} text-end`}
              />
            );
          }}
        </Field>
      </EnrollmentStepFrame>
    </form>
  );
}
