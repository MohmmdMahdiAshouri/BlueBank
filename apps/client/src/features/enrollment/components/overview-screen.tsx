'use client';

import { useState } from 'react';
import { BrandText } from '@/components/brand/brand-text';
import { AppHeader } from '@/components/layout/app-header';
import { PrimaryButton } from '@/components/ui/primary-button';
import { StepList, type StepListItem } from '@/components/ui/step-list';
import { Switch } from '@/components/ui/switch';
import { brand } from '@/config/brand';
import { useAppRouter } from '@/lib/navigation';
import { useEnrollmentDraftStore } from '../store/enrollment-draft-store';
import { EnrollmentStepFrame } from './enrollment-layout';
import { useEnrollmentFixture } from './use-enrollment-fixture';

export function OverviewScreen() {
  const router = useAppRouter();
  const fixture = useEnrollmentFixture();
  const storeAccepted = useEnrollmentDraftStore((state) => state.acceptedTerms);
  const setAcceptedTerms = useEnrollmentDraftStore((state) => state.setAcceptedTerms);

  const [fixtureAccepted, setFixtureAccepted] = useState<boolean | null>(
    fixture?.draft?.acceptedTerms ?? null,
  );

  const accepted = fixtureAccepted ?? storeAccepted;

  function handleToggle(checked: boolean) {
    if (fixture) {
      setFixtureAccepted(checked);
    }

    setAcceptedTerms(checked);
  }

  function handleStart() {
    if (!accepted) {
      return;
    }

    setAcceptedTerms(true);
    router.push('/enroll/phone');
  }

  const steps: StepListItem[] = [
    {
      id: 'account',
      title: 'ساخت حساب کاربری',
      description: 'در این مرحله اطلاعات خودتان را وارد می‌کنید و رمز عبور انتخاب می‌کنید.',
      status: 'active',
    },
    {
      id: 'identity',
      title: 'شناسایی هویت شما',
      status: 'pending',
    },
    {
      id: 'review',
      title: (
        <>
          بررسی اطلاعات شما توسط <BrandText>{brand.shortName}</BrandText>
        </>
      ),
      status: 'pending',
    },
    {
      id: 'card',
      title: (
        <>
          سفارش رایگان <BrandText>{brand.cardName}</BrandText>
        </>
      ),
      status: 'pending',
    },
  ];

  return (
    <EnrollmentStepFrame
      header={<AppHeader back="/" backMark="close" />}
      contentClassName="pt-0"
      footer={
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <Switch
              id="accept-terms"
              checked={accepted}
              onCheckedChange={handleToggle}
              aria-label="پذیرش قوانین و شرایط"
            />
            <label htmlFor="accept-terms" className="text-xs leading-4 text-foreground">
              <span className="font-medium text-brand-600 underline underline-offset-4">
                قوانین و شرایط
              </span>{' '}
              را خوانده و قبول می‌کنم
            </label>
          </div>

          <PrimaryButton disabled={!accepted} onClick={handleStart}>
            شروع می‌کنم
          </PrimaryButton>
        </div>
      }
    >
      <h1 className="text-base font-bold leading-6 text-foreground">
        بازکردن حساب در <BrandText>{brand.shortName}</BrandText>
      </h1>
      <p className="pt-1 pb-6 text-xs leading-4 text-muted-foreground">
        تکمیل مراحل زیر، فقط چند دقیقه زمان دارد
      </p>

      <StepList items={steps} />
    </EnrollmentStepFrame>
  );
}
