'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { isFixturesEnabled } from '@/env';
import { isApiError, registerApiErrorHandler, SHARED_API_ERROR_MESSAGES } from '@/lib/api';
import { useAppPathname, useAppRouter, useAppSearchParams } from '@/lib/navigation';
import { getEnrollmentState } from '../api/endpoints';
import { enrollmentKeys } from '../api/query-keys';
import { ENROLLMENT_API_ERROR_MESSAGES } from '../messages';
import { getEnrollmentStepRoute, parseEnrollmentRoute } from '../steps';
import { useEnrollmentDraftStore } from '../store/enrollment-draft-store';

const SESSION_LOST_CODES = new Set(['ENROLLMENT_NOT_FOUND', 'ENROLLMENT_EXPIRED']);
const STEP_CONFLICT_CODES = new Set([
  'ENROLLMENT_STEP_NOT_ALLOWED',
  'ENROLLMENT_CHANGED',
  'ENROLLMENT_LOCKED',
]);

export function isCentrallyHandledEnrollmentError(error: unknown): boolean {
  if (!isApiError(error)) {
    return false;
  }

  return SESSION_LOST_CODES.has(error.code) || STEP_CONFLICT_CODES.has(error.code);
}

export function EnrollmentErrorHandler() {
  const queryClient = useQueryClient();
  const router = useAppRouter();
  const pathname = useAppPathname();
  const searchParams = useAppSearchParams();
  const pathnameRef = useRef(pathname);
  const recoveringRef = useRef(false);

  const fixtureActive = isFixturesEnabled && Boolean(searchParams.get('fixture'));

  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);

  useEffect(() => {
    if (fixtureActive) {
      return;
    }

    return registerApiErrorHandler((error) => {
      if (SESSION_LOST_CODES.has(error.code)) {
        const notice =
          error.code === 'ENROLLMENT_EXPIRED'
            ? (ENROLLMENT_API_ERROR_MESSAGES.ENROLLMENT_EXPIRED ??
              SHARED_API_ERROR_MESSAGES.UNKNOWN)
            : (ENROLLMENT_API_ERROR_MESSAGES.ENROLLMENT_NOT_FOUND ??
              SHARED_API_ERROR_MESSAGES.UNKNOWN);

        queryClient.removeQueries({ queryKey: enrollmentKeys.all });
        const draftStore = useEnrollmentDraftStore.getState();
        draftStore.reset();
        draftStore.setAcceptedTerms(true);
        draftStore.setSessionNotice(notice);
        router.replace('/enroll/phone');
        return true;
      }

      if (STEP_CONFLICT_CODES.has(error.code)) {
        const publicId =
          parseEnrollmentRoute(pathnameRef.current)?.publicId ??
          useEnrollmentDraftStore.getState().enrollmentId;
        if (!publicId || recoveringRef.current) {
          return false;
        }

        recoveringRef.current = true;
        void queryClient
          .fetchQuery({
            queryKey: enrollmentKeys.details(publicId),
            queryFn: ({ signal }) => getEnrollmentState(publicId, signal),
            staleTime: 0,
          })
          .then((state) => {
            router.replace(getEnrollmentStepRoute(state.publicId, state.currentStep));
          })
          .catch(() => undefined)
          .finally(() => {
            recoveringRef.current = false;
          });
        return true;
      }

      return false;
    });
  }, [fixtureActive, queryClient, router]);

  return null;
}
