'use client';

import { createContext, useContext, useEffect } from 'react';
import { useAppSearchParams } from '@/lib/navigation';
import { setMockEnrollmentScenario } from '../api';
import { resolveFixture, type EnrollmentFixtureConfig } from '../dev/fixtures';
import { useEnrollmentDraftStore } from '../store/enrollment-draft-store';

export const EnrollmentFixtureContext = createContext<EnrollmentFixtureConfig | null | undefined>(
  undefined,
);

export function useEnrollmentFixture(): EnrollmentFixtureConfig | null {
  const searchParams = useAppSearchParams();
  const overrideFixture = useContext(EnrollmentFixtureContext);
  const hydrateFromFixture = useEnrollmentDraftStore((state) => state.hydrateFromFixture);
  const fixtureId = searchParams.get('fixture');
  const fixture = overrideFixture !== undefined ? overrideFixture : resolveFixture(fixtureId);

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
