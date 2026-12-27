'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { AppHeader } from '@/components/layout/app-header';
import { NextButton } from '@/components/ui/next-button';
import { PasswordField } from '@/components/ui/password-field';
import { PasswordRules } from '@/components/ui/password-rules';
import { useAppRouter } from '@/lib/navigation';
import { useSaveCredentials } from '../api/hooks';
import { EnrollmentError } from '../api/types';
import { CREDENTIALS_USERNAME_CONFLICT_MESSAGE, getEnrollmentErrorMessage } from '../messages';
import { passwordSchema, type PasswordFormValues } from '../schemas/enrollment-schemas';
import { getEnrollmentBackRoute, getEnrollmentStepRoute } from '../steps';
import { useEnrollmentDraftStore } from '../store/enrollment-draft-store';
import { EnrollmentStepFrame } from './enrollment-layout';
import { useEnrollmentFixture } from './use-enrollment-fixture';
import { useEnrollmentPublicId } from './use-enrollment-public-id';

export function PasswordScreen() {
  const router = useAppRouter();
  const fixture = useEnrollmentFixture();
  const publicId = useEnrollmentPublicId();
  const username = useEnrollmentDraftStore((state) => state.username);
  const saveCredentialsMutation = useSaveCredentials();

  const [serverError, setServerError] = useState<string | undefined>(() => {
    if (!fixture?.errorCode) {
      return undefined;
    }

    if (fixture.errorCode === 'UsernameTaken') {
      return CREDENTIALS_USERNAME_CONFLICT_MESSAGE;
    }

    return getEnrollmentErrorMessage(new EnrollmentError(fixture.errorCode));
  });

  // Password is kept strictly in component form state and NEVER persisted to Zustand/sessionStorage.
  const form = useForm<PasswordFormValues>({
    resolver: zodResolver(passwordSchema),
    mode: 'onTouched',
    defaultValues: {
      password: fixture?.initialInput ?? '',
    },
  });

  const watchedPassword = useWatch({ control: form.control, name: 'password' }) ?? '';
  const canSubmit =
    passwordSchema.safeParse({ password: watchedPassword }).success &&
    !saveCredentialsMutation.isPending;

  async function onSubmit(values: PasswordFormValues) {
    setServerError(undefined);

    try {
      await saveCredentialsMutation.mutateAsync({
        username: fixture?.draft?.username ?? username,
        password: values.password,
      });
      router.push(getEnrollmentStepRoute(publicId, 'OCCUPATION'));
    } catch (error) {
      if (error instanceof EnrollmentError && error.code === 'UsernameTaken') {
        setServerError(CREDENTIALS_USERNAME_CONFLICT_MESSAGE);
        return;
      }

      setServerError(getEnrollmentErrorMessage(error));
    }
  }

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="flex h-full min-h-0 flex-1 flex-col">
      <EnrollmentStepFrame
        header={
          <AppHeader title="ساخت حساب کاربری" back={getEnrollmentBackRoute(publicId, 'PASSWORD')} />
        }
        footer={
          <div className="flex items-center justify-between gap-4">
            <p className="text-xs leading-4 text-muted-foreground">
              رمز عبور شما همان رمز بانکی شماست!
            </p>
            <NextButton mark="check" label="ثبت رمز عبور" disabled={!canSubmit} />
          </div>
        }
      >
        <h2 className="pb-3 text-sm font-medium leading-5 text-foreground">
          رمز عبور امنی برای خود انتخاب کنید
        </h2>

        <PasswordField
          label="رمز عبور"
          defaultRevealed={Boolean(fixture?.passwordRevealed)}
          {...form.register('password', {
            onChange: () => {
              setServerError(undefined);
            },
          })}
        />

        <div className="mt-3">
          <PasswordRules value={watchedPassword} />
        </div>

        {serverError ? (
          <p role="alert" className="pt-3 text-xs leading-5 text-destructive">
            {serverError}
          </p>
        ) : null}
      </EnrollmentStepFrame>
    </form>
  );
}
