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
import { useSetFullName } from '../api/enrollment-hooks';
import { getEnrollmentApiErrorMessage } from '../messages';
import { fullNameSchema, type FullNameFormValues } from '../schemas/enrollment-schemas';
import { getEnrollmentBackRoute, getEnrollmentStepRoute } from '../steps';
import { useEnrollmentDraftStore } from '../store/enrollment-draft-store';
import { isCentrallyHandledEnrollmentError } from './enrollment-error-handler';
import { EnrollmentStepFrame } from './enrollment-layout';
import { useEnrollmentFixture } from './use-enrollment-fixture';
import { useEnrollmentPublicId } from './use-enrollment-public-id';

export function FullNameScreen() {
  const router = useAppRouter();
  const fixture = useEnrollmentFixture();
  const publicId = useEnrollmentPublicId();
  const draftFirstName = useEnrollmentDraftStore((state) => state.firstName);
  const draftLastName = useEnrollmentDraftStore((state) => state.lastName);
  const setFullNameParts = useEnrollmentDraftStore((state) => state.setFullNameParts);
  const fullNameMutation = useSetFullName(publicId);

  const [serverError, setServerError] = useState<string | undefined>(() =>
    fixture?.apiErrorCode
      ? getEnrollmentApiErrorMessage(new ApiError(fixture.apiErrorCode))
      : undefined,
  );

  const form = useForm<FullNameFormValues>({
    resolver: zodResolver(fullNameSchema),
    mode: 'onTouched',
    defaultValues: {
      firstName: fixture?.firstName ?? draftFirstName,
      lastName: fixture?.lastName ?? draftLastName,
    },
  });

  const watchedFirstName = useWatch({ control: form.control, name: 'firstName' }) ?? '';
  const watchedLastName = useWatch({ control: form.control, name: 'lastName' }) ?? '';
  const canSubmit =
    fullNameSchema.safeParse({ firstName: watchedFirstName, lastName: watchedLastName }).success &&
    !fullNameMutation.isPending;

  useEffect(() => {
    if (!fixture?.touched) {
      return;
    }

    void form.trigger(['firstName', 'lastName']);
  }, [fixture?.touched, form]);

  async function onSubmit(values: FullNameFormValues) {
    setServerError(undefined);
    const parsed = fullNameSchema.safeParse(values);
    if (!parsed.success) {
      return;
    }

    try {
      const state = await fullNameMutation.mutateAsync({
        firstName: parsed.data.firstName,
        lastName: parsed.data.lastName,
      });
      setFullNameParts(parsed.data.firstName, parsed.data.lastName);
      router.push(getEnrollmentStepRoute(state.publicId, 'BIRTH_DATE'));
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
            back={getEnrollmentBackRoute(publicId, 'FULL_NAME')}
          />
        }
        footer={
          <div className="flex items-center justify-end">
            <NextButton label="ادامه" disabled={!canSubmit} />
          </div>
        }
      >
        <h2 className="pb-1.5 text-sm font-medium leading-5 text-foreground">
          نام و نام خانوادگی خود را وارد کنید
        </h2>
        <p className="pb-5 text-xs leading-[1.4rem] text-muted-foreground">
          باید دقیقاً مطابق کارت ملی شما باشد. این نام را در ویدیوی احراز هویت می‌خوانید و با کد
          ملی‌تان بررسی می‌شود؛ اگر مطابقت نداشته باشد، درخواستتان تایید نمی‌شود.
        </p>

        <div className="flex flex-col gap-4">
          <Field
            label="نام"
            error={form.formState.errors.firstName?.message}
            hint="مثلاً: زهرا"
            icon={<Icons.person className="size-5" strokeWidth={1.75} />}
          >
            {(controlProps) => (
              <input
                {...controlProps}
                {...form.register('firstName', {
                  onChange: () => {
                    setServerError(undefined);
                  },
                })}
                type="text"
                autoComplete="given-name"
                placeholder="نام"
              />
            )}
          </Field>

          <Field
            label="نام خانوادگی"
            error={form.formState.errors.lastName?.message}
            hint="مثلاً: محمدی"
            icon={<Icons.person className="size-5" strokeWidth={1.75} />}
          >
            {(controlProps) => (
              <input
                {...controlProps}
                {...form.register('lastName', {
                  onChange: () => {
                    setServerError(undefined);
                  },
                })}
                type="text"
                autoComplete="family-name"
                placeholder="نام خانوادگی"
              />
            )}
          </Field>
        </div>

        {serverError ? (
          <p role="alert" className="pt-3 text-xs leading-4 text-destructive">
            {serverError}
          </p>
        ) : null}
      </EnrollmentStepFrame>
    </form>
  );
}
