'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { AppHeader } from '@/components/layout/app-header';
import { Field } from '@/components/ui/field';
import { Icons } from '@/components/ui/icons';
import { NextButton } from '@/components/ui/next-button';
import { useAppRouter } from '@/lib/navigation';
import { useSaveIdentity } from '../api/hooks';
import { EnrollmentError } from '../api/types';
import { getEnrollmentErrorMessage } from '../messages';
import { referralSchema, type ReferralFormValues } from '../schemas/enrollment-schemas';
import { useEnrollmentDraftStore } from '../store/enrollment-draft-store';
import { EnrollmentStepFrame } from './enrollment-layout';
import { useEnrollmentFixture } from './use-enrollment-fixture';

export function ReferralScreen() {
  const router = useAppRouter();
  const fixture = useEnrollmentFixture();
  const draft = useEnrollmentDraftStore();
  const saveIdentityMutation = useSaveIdentity();

  const [serverError, setServerError] = useState<string | undefined>(() =>
    fixture?.errorCode
      ? getEnrollmentErrorMessage(new EnrollmentError(fixture.errorCode))
      : undefined,
  );

  const form = useForm<ReferralFormValues>({
    resolver: zodResolver(referralSchema),
    mode: 'onTouched',
    defaultValues: {
      referralCode: fixture?.initialInput ?? draft.referralCode,
    },
  });

  const watchedReferral = useWatch({ control: form.control, name: 'referralCode' }) ?? '';
  const isBusy = Boolean(fixture?.isPending) || saveIdentityMutation.isPending;
  const fieldError = form.formState.errors.referralCode?.message ?? serverError;
  const canSubmit = referralSchema.safeParse({ referralCode: watchedReferral }).success && !isBusy;

  useEffect(() => {
    if (!fixture?.touched) {
      return;
    }

    void form.trigger('referralCode');
  }, [fixture?.touched, form]);

  async function onSubmit(values: ReferralFormValues) {
    setServerError(undefined);
    const trimmed = values.referralCode.trim().toUpperCase();

    try {
      await saveIdentityMutation.mutateAsync({
        nationalId: draft.nationalId,
        fullName: draft.fullName,
        birthDate: draft.birthDate,
        referralCode: trimmed || undefined,
      });
      draft.setReferralCode(trimmed);
      router.push('/enroll/username');
    } catch (error) {
      setServerError(getEnrollmentErrorMessage(error));
    }
  }

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="flex h-full min-h-0 flex-1 flex-col">
      <EnrollmentStepFrame
        header={<AppHeader title="ساخت حساب کاربری" back="/enroll/birth-date" />}
        footer={
          <div className="flex items-center justify-between gap-4">
            <p className="text-xs leading-4 text-muted-foreground">
              کد معرف اختیاری است و می‌توانید از این مرحله بگذرید
            </p>
            <NextButton label="ادامه" disabled={!canSubmit} />
          </div>
        }
      >
        <h2 className="pb-3 text-sm font-medium leading-5 text-foreground">
          اگر کد معرف دارید وارد کنید
        </h2>

        <Field
          label="کد معرف"
          error={fieldError}
          icon={<Icons.referralTicket className="size-5" strokeWidth={1.75} />}
        >
          {(controlProps) => {
            const registration = form.register('referralCode', {
              onChange: () => {
                setServerError(undefined);
              },
            });

            return (
              <input
                {...controlProps}
                {...registration}
                type="text"
                autoCapitalize="characters"
                placeholder="کد معرف (اختیاری)"
                dir={watchedReferral ? 'ltr' : 'rtl'}
                className={`${controlProps.className} latin-digits text-end`}
              />
            );
          }}
        </Field>
      </EnrollmentStepFrame>
    </form>
  );
}
