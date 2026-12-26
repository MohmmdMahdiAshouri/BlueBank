'use client';

import { useEffect } from 'react';
import { useAppSearchParams } from '@/lib/navigation';
import { setMockEnrollmentScenario } from '../api';
import { resolveFixture, type EnrollmentFixtureConfig } from '../dev/fixtures';
import { useEnrollmentDraftStore } from '../store/enrollment-draft-store';

export function useEnrollmentFixture(): EnrollmentFixtureConfig | null {
  const searchParams = useAppSearchParams();
  const hydrateFromFixture = useEnrollmentDraftStore((state) => state.hydrateFromFixture);
  const fixtureId = searchParams.get('fixture');
  const fixture = resolveFixture(fixtureId);

  useEffect(() => {
    if (!fixture) {
      return;
    }

    if (fixture.draft) {
      hydrateFromFixture(fixture.draft);
    }

    setMockEnrollmentScenario(fixture.scenario ?? 'default');
  }, [fixture, hydrateFromFixture]);

  return fixture;
}
