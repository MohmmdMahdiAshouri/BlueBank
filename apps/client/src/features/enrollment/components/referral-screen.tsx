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
import { useSetReferralCode } from '../api/enrollment-hooks';
import { getEnrollmentApiErrorMessage } from '../messages';
import { referralSchema, type ReferralFormValues } from '../schemas/enrollment-schemas';
import { getEnrollmentBackRoute, getEnrollmentStepRoute } from '../steps';
import { useEnrollmentDraftStore } from '../store/enrollment-draft-store';
import { isCentrallyHandledEnrollmentError } from './enrollment-error-handler';
import { EnrollmentStepFrame } from './enrollment-layout';
import { useEnrollmentFixture } from './use-enrollment-fixture';
import { useEnrollmentPublicId } from './use-enrollment-public-id';

export function ReferralScreen() {
  const router = useAppRouter();
  const fixture = useEnrollmentFixture();
  const publicId = useEnrollmentPublicId();
  const draftReferralCode = useEnrollmentDraftStore((state) => state.referralCode);
  const setReferralCode = useEnrollmentDraftStore((state) => state.setReferralCode);
  const referralMutation = useSetReferralCode(publicId);

  const [serverError, setServerError] = useState<string | undefined>(() =>
    fixture?.apiErrorCode
      ? getEnrollmentApiErrorMessage(new ApiError(fixture.apiErrorCode))
      : undefined,
  );

  const form = useForm<ReferralFormValues>({
    resolver: zodResolver(referralSchema),
    mode: 'onTouched',
    defaultValues: {
      referralCode: fixture?.initialInput ?? draftReferralCode,
    },
  });

  const watchedReferral = useWatch({ control: form.control, name: 'referralCode' }) ?? '';
  const isBusy = Boolean(fixture?.isPending) || referralMutation.isPending;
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
      const state = await referralMutation.mutateAsync({ referralCode: trimmed || null });
      setReferralCode(trimmed);
      router.push(getEnrollmentStepRoute(state.publicId, 'USERNAME'));
    } catch (error) {
      if (isCentrallyHandledEnrollmentError(error)) {
        return;
      }

      setServerError(getEnrollmentApiErrorMessage(error));
    }
  }

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="flex h-full min-h-0 flex-1 flex-col">
      <EnrollmentStepFrame
        header={
          <AppHeader
            title="ساخت حساب کاربری"
            back={getEnrollmentBackRoute(publicId, 'REFERRAL_CODE')}
          />
        }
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
