'use client';

import { useEffect, type ReactNode } from 'react';
import { isFixturesEnabled } from '@/env';
import { useAppPathname, useAppRouter, useAppSearchParams } from '@/lib/navigation';
import { canAccessEnrollmentRoute, useEnrollmentDraftStore } from '../store/enrollment-draft-store';

export function EnrollmentRouteGuard({ children }: { children: ReactNode }) {
  const pathname = useAppPathname();
  const router = useAppRouter();
  const searchParams = useAppSearchParams();
  const draft = useEnrollmentDraftStore();

  const fixtureActive = isFixturesEnabled && Boolean(searchParams.get('fixture'));

  useEffect(() => {
    if (fixtureActive) {
      return;
    }

    if (!draft.hasHydrated) {
      return;
    }

    const access = canAccessEnrollmentRoute(pathname, draft);
    if (!access.allowed) {
      router.replace(access.redirectTo);
    }
  }, [draft, fixtureActive, pathname, router]);

  if (fixtureActive) {
    return <>{children}</>;
  }

  if (!draft.hasHydrated) {
    return null;
  }

  const access = canAccessEnrollmentRoute(pathname, draft);
  if (!access.allowed) {
    return null;
  }

  return <>{children}</>;
}
