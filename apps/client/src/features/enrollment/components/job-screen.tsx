'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { AppHeader } from '@/components/layout/app-header';
import { Field } from '@/components/ui/field';
import { Icons } from '@/components/ui/icons';
import { PrimaryButton } from '@/components/ui/primary-button';
import { cn } from '@/lib/cn';
import { useAppRouter } from '@/lib/navigation';
import { useSaveJob } from '../api/hooks';
import { EnrollmentError } from '../api/types';
import { filterJobs } from '../data/jobs';
import { getEnrollmentErrorMessage } from '../messages';
import { getEnrollmentBackRoute, getEnrollmentStepRoute } from '../steps';
import { useEnrollmentDraftStore } from '../store/enrollment-draft-store';
import { EnrollmentStepFrame } from './enrollment-layout';
import { useEnrollmentFixture } from './use-enrollment-fixture';
import { useEnrollmentPublicId } from './use-enrollment-public-id';

export function JobScreen() {
  const router = useAppRouter();
  const fixture = useEnrollmentFixture();
  const publicId = useEnrollmentPublicId();
  const draftJobId = useEnrollmentDraftStore((state) => state.jobId);
  const draftJobTitle = useEnrollmentDraftStore((state) => state.jobTitle);
  const setJob = useEnrollmentDraftStore((state) => state.setJob);
  const saveJobMutation = useSaveJob();

  const [query, setQuery] = useState(() => fixture?.jobSearch ?? '');
  const [selectedId, setSelectedId] = useState<string>(() => fixture?.draft?.jobId ?? draftJobId);
  const [selectedTitle, setSelectedTitle] = useState<string>(
    () => fixture?.draft?.jobTitle ?? draftJobTitle,
  );
  const [serverError, setServerError] = useState<string | undefined>(() =>
    fixture?.errorCode
      ? getEnrollmentErrorMessage(new EnrollmentError(fixture.errorCode))
      : undefined,
  );

  const selectedItemRef = useRef<HTMLButtonElement | null>(null);
  const visibleJobs = useMemo(() => filterJobs(query), [query]);
  const canSubmit = Boolean(selectedId) && !saveJobMutation.isPending;

  useEffect(() => {
    if (!selectedId || fixture?.id === 'E11-job-error') {
      return;
    }

    selectedItemRef.current?.scrollIntoView({ block: 'end' });
  }, [fixture?.id, selectedId]);

  async function handleConfirm() {
    if (!selectedId || saveJobMutation.isPending) {
      return;
    }

    setServerError(undefined);
    try {
      await saveJobMutation.mutateAsync({ jobId: selectedId, jobTitle: selectedTitle });
      setJob(selectedId, selectedTitle);
      router.push(getEnrollmentStepRoute(publicId, 'VIDEO_VERIFICATION'));
    } catch (error) {
      setServerError(getEnrollmentErrorMessage(error));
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
          <PrimaryButton disabled={!canSubmit} onClick={handleConfirm}>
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
        {visibleJobs.length === 0 ? (
          <p className="py-12 text-center text-sm text-muted-foreground">شغلی پیدا نشد.</p>
        ) : (
          <ul role="listbox" aria-label="لیست مشاغل" className="flex flex-col">
            {visibleJobs.map((job) => {
              const isSelected = job.id === selectedId;

              return (
                <li key={job.id}>
                  <button
                    ref={isSelected ? selectedItemRef : null}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => {
                      setSelectedId(job.id);
                      setSelectedTitle(job.title);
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
