'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { AppHeader } from '@/components/layout/app-header';
import { Field } from '@/components/ui/field';
import { Icons } from '@/components/ui/icons';
import { NextButton } from '@/components/ui/next-button';
import { ApiError } from '@/lib/api';
import { extractDigits } from '@/lib/digits';
import { useAppRouter } from '@/lib/navigation';
import { useSetNationalCode } from '../api/enrollment-hooks';
import { getEnrollmentApiErrorMessage } from '../messages';
import { nationalIdSchema, type NationalIdFormValues } from '../schemas/enrollment-schemas';
import { getEnrollmentBackRoute, getEnrollmentStepRoute } from '../steps';
import { useEnrollmentDraftStore } from '../store/enrollment-draft-store';
import { isCentrallyHandledEnrollmentError } from './enrollment-error-handler';
import { EnrollmentStepFrame } from './enrollment-layout';
import { useEnrollmentFixture } from './use-enrollment-fixture';
import { useEnrollmentPublicId } from './use-enrollment-public-id';

export function NationalIdScreen() {
  const router = useAppRouter();
  const fixture = useEnrollmentFixture();
  const publicId = useEnrollmentPublicId();
  const draftNationalId = useEnrollmentDraftStore((state) => state.nationalId);
  const setNationalId = useEnrollmentDraftStore((state) => state.setNationalId);
  const nationalCodeMutation = useSetNationalCode(publicId);

  const [serverError, setServerError] = useState<string | undefined>(() =>
    fixture?.apiErrorCode
      ? getEnrollmentApiErrorMessage(new ApiError(fixture.apiErrorCode))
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
  const canSubmit =
    nationalIdSchema.safeParse({ nationalId: watchedNationalId }).success &&
    !nationalCodeMutation.isPending;

  useEffect(() => {
    if (!fixture?.touched) {
      return;
    }

    void form.trigger('nationalId');
  }, [fixture?.touched, form]);

  async function onSubmit(values: NationalIdFormValues) {
    setServerError(undefined);
    const normalized = extractDigits(values.nationalId, 10);

    try {
      const state = await nationalCodeMutation.mutateAsync({ nationalCode: normalized });
      setNationalId(normalized);
      router.push(getEnrollmentStepRoute(state.publicId, 'FULL_NAME'));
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
            back={getEnrollmentBackRoute(publicId, 'NATIONAL_CODE')}
          />
        }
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
