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
import { getEnrollmentErrorMessage } from '../messages';
import { nationalIdSchema, type NationalIdFormValues } from '../schemas/enrollment-schemas';
import { useEnrollmentDraftStore } from '../store/enrollment-draft-store';
import { EnrollmentStepFrame } from './enrollment-layout';
import { useEnrollmentFixture } from './use-enrollment-fixture';

export function NationalIdScreen() {
  const router = useAppRouter();
  const fixture = useEnrollmentFixture();
  const draftNationalId = useEnrollmentDraftStore((state) => state.nationalId);
  const setNationalId = useEnrollmentDraftStore((state) => state.setNationalId);

  const [serverError, setServerError] = useState<string | undefined>(() =>
    fixture?.errorCode
      ? getEnrollmentErrorMessage(new EnrollmentError(fixture.errorCode))
      : undefined,
  );

  const form = useForm<NationalIdFormValues>({
    resolver: zodResolver(nationalIdSchema),
    mode: 'onTouched',
    defaultValues: {
      nationalId: fixture?.initialInput ?? draftNationalId,
    },
  });

  const watchedNationalId = useWatch({ control: form.control, name: 'nationalId' }) ?? '';
  const fieldError = form.formState.errors.nationalId?.message ?? serverError;
  const canSubmit = nationalIdSchema.safeParse({ nationalId: watchedNationalId }).success;

  useEffect(() => {
    if (!fixture?.touched) {
      return;
    }

    void form.trigger('nationalId');
  }, [fixture?.touched, form]);

  function onSubmit(values: NationalIdFormValues) {
    setServerError(undefined);
    setNationalId(extractDigits(values.nationalId, 10));
    router.push('/enroll/full-name');
  }

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="flex h-full min-h-0 flex-1 flex-col">
      <EnrollmentStepFrame
        header={<AppHeader title="ساخت حساب کاربری" back="/enroll/otp" />}
        footer={
          <div className="flex items-center justify-end">
            <NextButton label="ادامه" disabled={!canSubmit} />
          </div>
        }
      >
        <h2 className="pb-3 text-sm font-medium leading-5 text-foreground">
          کد ملی خود را وارد کنید
        </h2>

        <Field label="کد ملی" error={fieldError} icon={<Icons.nationalId className="size-5" />}>
          {(controlProps) => {
            const registration = form.register('nationalId', {
              onChange: (event) => {
                setServerError(undefined);
                event.target.value = extractDigits(event.target.value, 10);
              },
            });

            return (
              <input
                {...controlProps}
                {...registration}
                type="text"
                inputMode="numeric"
                maxLength={10}
                placeholder="کد ملی ۱۰ رقمی"
                dir={watchedNationalId ? 'ltr' : 'rtl'}
                className={`${controlProps.className} text-end`}
              />
            );
          }}
        </Field>
      </EnrollmentStepFrame>
    </form>
  );
}
