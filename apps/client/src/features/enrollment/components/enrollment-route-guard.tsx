'use client';

import { useEffect, type ReactNode } from 'react';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Icons } from '@/components/ui/icons';
import { isFixturesEnabled } from '@/env';
import { useAppPathname, useAppRouter, useAppSearchParams } from '@/lib/navigation';
import { useEnrollmentState } from '../api/hooks';
import { getEnrollmentApiErrorMessage } from '../messages';
import { canAccessEnrollmentStep, parseEnrollmentRoute } from '../steps';
import { useEnrollmentDraftStore } from '../store/enrollment-draft-store';
import { isCentrallyHandledEnrollmentError } from './enrollment-error-handler';

export function EnrollmentRouteGuard({ children }: { children: ReactNode }) {
  const pathname = useAppPathname();
  const router = useAppRouter();
  const searchParams = useAppSearchParams();
  const acceptedTerms = useEnrollmentDraftStore((state) => state.acceptedTerms);
  const phone = useEnrollmentDraftStore((state) => state.phone);
  const sessionNotice = useEnrollmentDraftStore((state) => state.sessionNotice);
  const setPhone = useEnrollmentDraftStore((state) => state.setPhone);
  const hasHydrated = useEnrollmentDraftStore((state) => state.hasHydrated);

  const fixtureActive = isFixturesEnabled && Boolean(searchParams.get('fixture'));
  const parsedDynamic = parseEnrollmentRoute(pathname);
  const publicId = parsedDynamic?.publicId ?? '';
  const shouldFetchState = !fixtureActive && parsedDynamic !== null;

  const stateQuery = useEnrollmentState(publicId, { enabled: shouldFetchState });

  useEffect(() => {
    if (fixtureActive) {
      return;
    }

    if (parsedDynamic) {
      // Clear pre-verification phone once we have entered a verified enrollment route (D11).
      if (phone) {
        setPhone('');
      }

      if (!stateQuery.data) {
        return;
      }

      const access = canAccessEnrollmentStep(parsedDynamic.step, stateQuery.data);
      if (!access.allowed) {
        router.replace(access.redirectTo);
      }
      return;
    }

    if (!hasHydrated) {
      return;
    }

    if (pathname === '/enroll/phone' && !acceptedTerms && !sessionNotice) {
      router.replace('/enroll/overview');
      return;
    }

    if (pathname === '/enroll/otp') {
      if (!acceptedTerms) {
        router.replace('/enroll/overview');
        return;
      }
      if (!phone) {
        router.replace('/enroll/phone');
      }
    }
  }, [
    acceptedTerms,
    fixtureActive,
    hasHydrated,
    parsedDynamic,
    pathname,
    phone,
    router,
    sessionNotice,
    setPhone,
    stateQuery.data,
  ]);

  if (fixtureActive) {
    return <>{children}</>;
  }

  if (parsedDynamic) {
    if (stateQuery.isPending) {
      return null;
    }

    if (stateQuery.isError) {
      if (isCentrallyHandledEnrollmentError(stateQuery.error)) {
        return null;
      }

      return (
        <ConfirmDialog
          open
          tone="danger"
          icon={<Icons.statusRejected className="size-6" strokeWidth={1.75} />}
          title="خطا در دریافت وضعیت پرونده"
          description={getEnrollmentApiErrorMessage(stateQuery.error)}
          confirmLabel="تلاش دوباره"
          cancelLabel="بازگشت به شروع"
          onConfirm={() => void stateQuery.refetch()}
          onCancel={() => router.replace('/enroll/phone')}
        />
      );
    }

    const access = canAccessEnrollmentStep(parsedDynamic.step, stateQuery.data);
    if (!access.allowed) {
      return null;
    }

    return <>{children}</>;
  }

  if (!hasHydrated) {
    return null;
  }

  if (pathname === '/enroll/phone' && !acceptedTerms && !sessionNotice) {
    return null;
  }

  if (pathname === '/enroll/otp' && (!acceptedTerms || !phone)) {
    return null;
  }

  return <>{children}</>;
}
