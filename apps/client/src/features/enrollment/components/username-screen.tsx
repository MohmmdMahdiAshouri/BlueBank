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
import { useSetUsername } from '../api/hooks';
import { getEnrollmentApiErrorMessage, VALIDATION_MESSAGES } from '../messages';
import { usernameSchema, type UsernameFormValues } from '../schemas/enrollment-schemas';
import { getEnrollmentBackRoute, getEnrollmentStepRoute } from '../steps';
import { isCentrallyHandledEnrollmentError } from './enrollment-error-handler';
import { EnrollmentStepFrame } from './enrollment-layout';
import { useEnrollmentFixture } from './use-enrollment-fixture';
import { useEnrollmentPublicId } from './use-enrollment-public-id';

export function UsernameScreen() {
  const router = useAppRouter();
  const fixture = useEnrollmentFixture();
  const publicId = useEnrollmentPublicId();
  const usernameMutation = useSetUsername(publicId);

  const [serverError, setServerError] = useState<string | undefined>(() =>
    fixture?.apiErrorCode
      ? getEnrollmentApiErrorMessage(new ApiError(fixture.apiErrorCode))
      : undefined,
  );

  const form = useForm<UsernameFormValues>({
    resolver: zodResolver(usernameSchema),
    mode: 'onTouched',
    defaultValues: {
      username: fixture?.initialInput ?? '',
    },
  });

  const watchedUsername = useWatch({ control: form.control, name: 'username' }) ?? '';
  const fieldError = form.formState.errors.username?.message ?? serverError;
  const canSubmit =
    usernameSchema.safeParse({ username: watchedUsername }).success && !usernameMutation.isPending;

  useEffect(() => {
    if (!fixture?.touched) {
      return;
    }

    void form.trigger('username');
  }, [fixture?.touched, form]);

  async function onSubmit(values: UsernameFormValues) {
    setServerError(undefined);
    const parsed = usernameSchema.safeParse(values);
    if (!parsed.success) {
      return;
    }

    try {
      const state = await usernameMutation.mutateAsync({ username: parsed.data.username });
      router.push(getEnrollmentStepRoute(state.publicId, 'PASSWORD'));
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
          <AppHeader title="ساخت حساب کاربری" back={getEnrollmentBackRoute(publicId, 'USERNAME')} />
        }
        footer={
          <div className="flex items-center justify-end">
            <NextButton label="ثبت نام کاربری" disabled={!canSubmit} />
          </div>
        }
      >
        <h2 className="pb-3 text-sm font-medium leading-5 text-foreground">
          نام کاربری دلخواه خود را وارد کنید
        </h2>

        <Field
          label="نام کاربری"
          error={fieldError}
          hint={VALIDATION_MESSAGES.usernameInvalid}
          icon={<Icons.usernameAt className="size-5" strokeWidth={1.75} />}
        >
          {(controlProps) => {
            const registration = form.register('username', {
              onChange: () => {
                setServerError(undefined);
              },
            });

            return (
              <input
                {...controlProps}
                {...registration}
                type="text"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="نام کاربری"
                dir={watchedUsername ? 'ltr' : 'rtl'}
                className={`${controlProps.className} latin-digits text-end`}
              />
            );
          }}
        </Field>
      </EnrollmentStepFrame>
    </form>
  );
}
