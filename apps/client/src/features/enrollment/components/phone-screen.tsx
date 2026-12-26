'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { AppHeader } from '@/components/layout/app-header';
import { Field } from '@/components/ui/field';
import { Icons } from '@/components/ui/icons';
import { NextButton } from '@/components/ui/next-button';
import { extractDigits } from '@/lib/digits';
import { useAppRouter } from '@/lib/navigation';
import { EnrollmentError } from '../api/types';
import { useStartEnrollment } from '../api/hooks';
import { getEnrollmentErrorMessage } from '../messages';
import { phoneSchema, type PhoneFormValues } from '../schemas/enrollment-schemas';
import { useEnrollmentDraftStore } from '../store/enrollment-draft-store';
import { EnrollmentStepFrame } from './enrollment-layout';
import { useEnrollmentFixture } from './use-enrollment-fixture';

export function PhoneScreen() {
  const router = useAppRouter();
  const fixture = useEnrollmentFixture();
  const draftPhone = useEnrollmentDraftStore((state) => state.phone);
  const setPhone = useEnrollmentDraftStore((state) => state.setPhone);
  const startMutation = useStartEnrollment();

  const [serverError, setServerError] = useState<string | undefined>(() =>
    fixture?.errorCode
      ? getEnrollmentErrorMessage(new EnrollmentError(fixture.errorCode))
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
    phoneSchema.safeParse({ phone: watchedPhone }).success && !startMutation.isPending;

  useEffect(() => {
    if (!fixture?.touched) {
      return;
    }

    void form.trigger('phone');
  }, [fixture?.touched, form]);

  async function onSubmit(values: PhoneFormValues) {
    setServerError(undefined);
    const normalized = extractDigits(values.phone, 11);

    try {
      const result = await startMutation.mutateAsync(normalized);
      setPhone(result.phone, result.challengeId);
      router.push('/enroll/otp');
    } catch (error) {
      setServerError(getEnrollmentErrorMessage(error));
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

        <Field
          label="شماره تلفن همراه"
          error={fieldError}
          icon={<Icons.phone className="size-5" strokeWidth={1.75} />}
        >
          {(controlProps) => {
            const registration = form.register('phone', {
              onChange: (event) => {
                setServerError(undefined);
                const digits = extractDigits(event.target.value, 11);
                event.target.value = digits;
              },
            });

            return (
              <input
                {...controlProps}
                {...registration}
                type="tel"
                inputMode="numeric"
                autoComplete="tel"
                autoFocus={Boolean(fixture?.focus)}
                maxLength={11}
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
