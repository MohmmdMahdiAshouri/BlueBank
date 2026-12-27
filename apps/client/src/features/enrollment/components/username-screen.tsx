'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { AppHeader } from '@/components/layout/app-header';
import { Field } from '@/components/ui/field';
import { Icons } from '@/components/ui/icons';
import { NextButton } from '@/components/ui/next-button';
import { useAppRouter } from '@/lib/navigation';
import { useCheckUsername } from '../api/hooks';
import { EnrollmentError } from '../api/types';
import { ENROLLMENT_ERROR_MESSAGES, getEnrollmentErrorMessage } from '../messages';
import { usernameSchema, type UsernameFormValues } from '../schemas/enrollment-schemas';
import { getEnrollmentBackRoute, getEnrollmentStepRoute } from '../steps';
import { useEnrollmentDraftStore } from '../store/enrollment-draft-store';
import { EnrollmentStepFrame } from './enrollment-layout';
import { useEnrollmentFixture } from './use-enrollment-fixture';
import { useEnrollmentPublicId } from './use-enrollment-public-id';

export function UsernameScreen() {
  const router = useAppRouter();
  const fixture = useEnrollmentFixture();
  const publicId = useEnrollmentPublicId();
  const draftUsername = useEnrollmentDraftStore((state) => state.username);
  const setUsername = useEnrollmentDraftStore((state) => state.setUsername);
  const checkUsernameMutation = useCheckUsername();

  const [serverError, setServerError] = useState<string | undefined>(() =>
    fixture?.errorCode
      ? getEnrollmentErrorMessage(new EnrollmentError(fixture.errorCode))
      : undefined,
  );

  const form = useForm<UsernameFormValues>({
    resolver: zodResolver(usernameSchema),
    mode: 'onTouched',
    defaultValues: {
      username: fixture?.initialInput ?? draftUsername,
    },
  });

  const watchedUsername = useWatch({ control: form.control, name: 'username' }) ?? '';
  const fieldError = form.formState.errors.username?.message ?? serverError;
  const canSubmit =
    usernameSchema.safeParse({ username: watchedUsername }).success &&
    !checkUsernameMutation.isPending;

  useEffect(() => {
    if (!fixture?.touched) {
      return;
    }

    void form.trigger('username');
  }, [fixture?.touched, form]);

  async function onSubmit(values: UsernameFormValues) {
    setServerError(undefined);
    const trimmed = values.username.trim();

    try {
      const result = await checkUsernameMutation.mutateAsync(trimmed);
      if (!result.available) {
        setServerError(ENROLLMENT_ERROR_MESSAGES.UsernameTaken);
        return;
      }

      setUsername(trimmed);
      router.push(getEnrollmentStepRoute(publicId, 'PASSWORD'));
    } catch (error) {
      setServerError(getEnrollmentErrorMessage(error));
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
            <NextButton label="بررسی نام کاربری" disabled={!canSubmit} />
          </div>
        }
      >
        <h2 className="pb-3 text-sm font-medium leading-5 text-foreground">
          نام کاربری دلخواه خود را وارد کنید
        </h2>

        <Field
          label="نام کاربری"
          error={fieldError}
          hint="با حرف انگلیسی شروع شود و حداقل ۵ کاراکتر باشد."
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
