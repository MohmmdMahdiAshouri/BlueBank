'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { AppHeader } from '@/components/layout/app-header';
import { Field } from '@/components/ui/field';
import { Icons } from '@/components/ui/icons';
import { NextButton } from '@/components/ui/next-button';
import { useAppRouter } from '@/lib/navigation';
import { fullNameSchema, type FullNameFormValues } from '../schemas/enrollment-schemas';
import { useEnrollmentDraftStore } from '../store/enrollment-draft-store';
import { EnrollmentStepFrame } from './enrollment-layout';
import { useEnrollmentFixture } from './use-enrollment-fixture';

export function FullNameScreen() {
  const router = useAppRouter();
  const fixture = useEnrollmentFixture();
  const draftFullName = useEnrollmentDraftStore((state) => state.fullName);
  const setFullName = useEnrollmentDraftStore((state) => state.setFullName);

  const form = useForm<FullNameFormValues>({
    resolver: zodResolver(fullNameSchema),
    mode: 'onTouched',
    defaultValues: {
      fullName: fixture?.initialInput ?? draftFullName,
    },
  });

  const watchedFullName = useWatch({ control: form.control, name: 'fullName' }) ?? '';
  const fieldError = form.formState.errors.fullName?.message;
  const canSubmit = fullNameSchema.safeParse({ fullName: watchedFullName }).success;

  useEffect(() => {
    if (!fixture?.touched) {
      return;
    }

    void form.trigger('fullName');
  }, [fixture?.touched, form]);

  function onSubmit(values: FullNameFormValues) {
    setFullName(values.fullName.trim());
    router.push('/enroll/birth-date');
  }

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="flex h-full min-h-0 flex-1 flex-col">
      <EnrollmentStepFrame
        header={<AppHeader title="ساخت حساب کاربری" back="/enroll/national-id" />}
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

        <Field
          label="نام و نام خانوادگی"
          error={fieldError}
          hint="مثلاً: زهرا محمدی"
          icon={<Icons.person className="size-5" strokeWidth={1.75} />}
        >
          {(controlProps) => (
            <input
              {...controlProps}
              {...form.register('fullName')}
              type="text"
              autoComplete="name"
              placeholder="نام و نام خانوادگی"
            />
          )}
        </Field>
      </EnrollmentStepFrame>
    </form>
  );
}
