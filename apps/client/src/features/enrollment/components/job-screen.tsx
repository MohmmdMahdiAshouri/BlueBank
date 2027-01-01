'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { AppHeader } from '@/components/layout/app-header';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Icons } from '@/components/ui/icons';
import { PrimaryButton } from '@/components/ui/primary-button';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useAppRouter } from '@/lib/navigation';
import { useEnrollmentOccupations, useSetOccupation } from '../api/hooks';
import { FIXTURE_OCCUPATIONS } from '../dev/fixtures';
import { getEnrollmentApiErrorMessage } from '../messages';
import { getEnrollmentBackRoute, getEnrollmentStepRoute } from '../steps';
import { isCentrallyHandledEnrollmentError } from './enrollment-error-handler';
import { EnrollmentStepFrame } from './enrollment-layout';
import { useEnrollmentFixture } from './use-enrollment-fixture';
import { useEnrollmentPublicId } from './use-enrollment-public-id';

export function JobScreen() {
  const router = useAppRouter();
  const fixture = useEnrollmentFixture();
  const publicId = useEnrollmentPublicId();
  const occupationsQuery = useEnrollmentOccupations({ enabled: !fixture });
  const occupationMutation = useSetOccupation(publicId);

  const [query, setQuery] = useState(() => fixture?.jobSearch ?? '');
  const [selectedCode, setSelectedCode] = useState<string>(() => fixture?.occupationCode ?? '');
  const [serverError, setServerError] = useState<string | undefined>(() =>
    fixture?.apiErrorCode
      ? getEnrollmentApiErrorMessage(new ApiError(fixture.apiErrorCode))
      : undefined,
  );

  const selectedItemRef = useRef<HTMLButtonElement | null>(null);

  const visibleOccupations = useMemo(() => {
    const allOccupations = fixture ? FIXTURE_OCCUPATIONS : (occupationsQuery.data ?? []);
    const trimmed = query.trim();
    if (!trimmed) {
      return allOccupations;
    }

    return allOccupations.filter(
      (item) => item.title.includes(trimmed) || item.category.includes(trimmed),
    );
  }, [fixture, occupationsQuery.data, query]);

  const canSubmit =
    Boolean(selectedCode) && !occupationMutation.isPending && !occupationsQuery.isPending;

  useEffect(() => {
    if (!selectedCode || fixture?.id === 'E11-job-error') {
      return;
    }

    selectedItemRef.current?.scrollIntoView({ block: 'end' });
  }, [fixture?.id, selectedCode]);

  async function handleConfirm() {
    if (!selectedCode || occupationMutation.isPending) {
      return;
    }

    setServerError(undefined);
    try {
      const state = await occupationMutation.mutateAsync({ occupationCode: selectedCode });
      router.push(getEnrollmentStepRoute(state.publicId, 'VIDEO_VERIFICATION'));
    } catch (error) {
      if (isCentrallyHandledEnrollmentError(error)) {
        return;
      }

      setServerError(getEnrollmentApiErrorMessage(error));
    }
  }

  return (
    <EnrollmentStepFrame
      header={
        <AppHeader title="شناسایی هویت" back={getEnrollmentBackRoute(publicId, 'OCCUPATION')} />
      }
      contentClassName="flex flex-col overflow-hidden"
      footer={
        <div className="flex flex-col">
          <PrimaryButton disabled={!canSubmit} onClick={() => void handleConfirm()}>
            تایید و ادامه
          </PrimaryButton>
          {serverError ? (
            <p role="alert" className="pt-3 text-center text-xs leading-4 text-destructive">
              {serverError}
            </p>
          ) : null}
        </div>
      }
    >
      <div className="shrink-0 pb-5">
        <Field
          label="جستجوی شغل"
          variant="search"
          icon={<Icons.search className="size-5" strokeWidth={1.75} />}
          trailing={
            query ? (
              <button
                type="button"
                aria-label="پاک کردن جستجو"
                onClick={() => setQuery('')}
                className="flex size-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground"
              >
                <Icons.close className="size-4" strokeWidth={2} aria-hidden="true" />
              </button>
            ) : undefined
          }
        >
          {(controlProps) => (
            <input
              {...controlProps}
              type="text"
              value={query}
              autoFocus={Boolean(fixture?.focus)}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="جستجوی شغل"
            />
          )}
        </Field>
      </div>

      <h2 className="shrink-0 pb-3 text-sm font-medium leading-5 text-foreground">
        شغل خود را انتخاب کنید
      </h2>

      <div className="min-h-0 flex-1 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {!fixture && occupationsQuery.isPending ? (
          <p className="py-12 text-center text-sm text-muted-foreground">
            در حال دریافت لیست مشاغل...
          </p>
        ) : !fixture && occupationsQuery.isError ? (
          <div className="flex flex-col items-center gap-3 py-12 text-center">
            <p role="alert" className="text-sm text-destructive">
              {getEnrollmentApiErrorMessage(occupationsQuery.error)}
            </p>
            <Button variant="quiet" size="sm" onClick={() => void occupationsQuery.refetch()}>
              تلاش دوباره
            </Button>
          </div>
        ) : visibleOccupations.length === 0 ? (
          <p className="py-12 text-center text-sm text-muted-foreground">شغلی پیدا نشد.</p>
        ) : (
          <ul role="listbox" aria-label="لیست مشاغل" className="flex flex-col">
            {visibleOccupations.map((job) => {
              const isSelected = job.code === selectedCode;

              return (
                <li key={job.code}>
                  <button
                    ref={isSelected ? selectedItemRef : null}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => {
                      setSelectedCode(job.code);
                      setServerError(undefined);
                    }}
                    className={cn(
                      'flex min-h-[52px] w-full items-center justify-between gap-2 rounded-xl px-3 py-3.5 text-start text-sm leading-5 transition-colors outline-none',
                      'focus-visible:ring-[3px] focus-visible:ring-ring/50',
                      isSelected
                        ? 'bg-brand-50 font-semibold text-brand-600'
                        : 'text-foreground hover:bg-muted',
                    )}
                  >
                    <span>{job.title}</span>
                    {isSelected ? (
                      <Icons.check
                        className="size-4 shrink-0 text-brand-600"
                        strokeWidth={2.25}
                        aria-hidden="true"
                      />
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </EnrollmentStepFrame>
  );
}
