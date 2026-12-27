'use client';

import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { ApplicationStatus } from '../api/types';

export interface EnrollmentDraftState {
  acceptedTerms: boolean;
  phone: string;
  phoneVerified: boolean;
  challengeId: string | null;
  enrollmentId: string | null;
  sessionNotice: string | null;
  nationalId: string;
  firstName: string;
  lastName: string;
  fullName: string;
  birthDate: string;
  referralCode: string;
  username: string;
  jobId: string;
  jobTitle: string;
  submitted: boolean;
  applicationStatus: ApplicationStatus | null;
  rejectionReason: string | null;
  hasHydrated: boolean;
}

export interface EnrollmentDraftActions {
  setAcceptedTerms: (accepted: boolean) => void;
  setPhone: (phone: string, challengeId?: string | null) => void;
  markPhoneVerified: (enrollmentId: string) => void;
  setSessionNotice: (notice: string | null) => void;
  setNationalId: (nationalId: string) => void;
  setFullName: (fullName: string) => void;
  setFullNameParts: (firstName: string, lastName: string) => void;
  setBirthDate: (birthDate: string) => void;
  setReferralCode: (referralCode: string) => void;
  setUsername: (username: string) => void;
  setJob: (jobId: string, jobTitle: string) => void;
  markSubmitted: (status: ApplicationStatus, enrollmentId?: string) => void;
  setApplicationStatus: (status: ApplicationStatus, rejectionReason?: string | null) => void;
  hydrateFromFixture: (partial: Partial<Omit<EnrollmentDraftState, 'hasHydrated'>>) => void;
  setHasHydrated: (hydrated: boolean) => void;
  reset: () => void;
}

// Security invariant: OTP and password are NEVER stored in sessionStorage or Zustand draft state.
// Phone number is cleared once OTP verification succeeds.
export const INITIAL_DRAFT_STATE: Omit<EnrollmentDraftState, 'hasHydrated'> = {
  acceptedTerms: false,
  phone: '',
  phoneVerified: false,
  challengeId: null,
  enrollmentId: null,
  sessionNotice: null,
  nationalId: '',
  firstName: '',
  lastName: '',
  fullName: '',
  birthDate: '1380/01/01',
  referralCode: '',
  username: '',
  jobId: '',
  jobTitle: '',
  submitted: false,
  applicationStatus: null,
  rejectionReason: null,
};

export type EnrollmentDraftStore = EnrollmentDraftState & EnrollmentDraftActions;

const noopStorage = {
  getItem: () => null,
  setItem: () => undefined,
  removeItem: () => undefined,
};

export const ENROLLMENT_ROUTE_ORDER = [
  '/enroll/overview',
  '/enroll/phone',
  '/enroll/otp',
  '/enroll/national-id',
  '/enroll/full-name',
  '/enroll/birth-date',
  '/enroll/referral',
  '/enroll/username',
  '/enroll/password',
  '/enroll/job',
  '/enroll/video',
  '/enroll/status',
] as const;

export type EnrollmentRoute = (typeof ENROLLMENT_ROUTE_ORDER)[number];

export function getFirstIncompleteRoute(
  draft: Omit<EnrollmentDraftState, 'hasHydrated'>,
): EnrollmentRoute {
  if (!draft.acceptedTerms) {
    return '/enroll/overview';
  }

  if (!draft.phone) {
    return '/enroll/phone';
  }

  if (!draft.phoneVerified) {
    return '/enroll/otp';
  }

  if (!draft.nationalId) {
    return '/enroll/national-id';
  }

  if (!draft.fullName) {
    return '/enroll/full-name';
  }

  if (!draft.birthDate) {
    return '/enroll/birth-date';
  }

  if (!draft.username) {
    return '/enroll/username';
  }

  if (!draft.jobId) {
    return '/enroll/job';
  }

  if (!draft.submitted) {
    return '/enroll/video';
  }

  return '/enroll/status';
}

export function canAccessEnrollmentRoute(
  pathname: string,
  draft: Omit<EnrollmentDraftState, 'hasHydrated'>,
): { allowed: true } | { allowed: false; redirectTo: EnrollmentRoute } {
  const targetIndex = ENROLLMENT_ROUTE_ORDER.indexOf(pathname as EnrollmentRoute);
  if (targetIndex <= 0) {
    return { allowed: true };
  }

  // Referral is optional; reaching username requires birthDate only.
  // Password step can be entered once username is set.
  const requiredRoute = getFirstIncompleteRoute(draft);
  const requiredIndex = ENROLLMENT_ROUTE_ORDER.indexOf(requiredRoute);

  // Special case: when username is missing, user can still stay on /enroll/referral.
  if (pathname === '/enroll/referral' && draft.birthDate && draft.fullName && draft.nationalId) {
    return { allowed: true };
  }

  // Special case: allow navigating from /enroll/username -> /enroll/password once username exists.
  if (targetIndex <= requiredIndex) {
    return { allowed: true };
  }

  return { allowed: false, redirectTo: requiredRoute };
}

export const useEnrollmentDraftStore = create<EnrollmentDraftStore>()(
  persist(
    (set) => ({
      ...INITIAL_DRAFT_STATE,
      hasHydrated: false,
      setAcceptedTerms: (acceptedTerms) => set({ acceptedTerms }),
      setPhone: (phone, challengeId = null) => set({ phone, challengeId, phoneVerified: false }),
      markPhoneVerified: (enrollmentId) =>
        set({ phoneVerified: true, enrollmentId, phone: '', sessionNotice: null }),
      setSessionNotice: (sessionNotice) => set({ sessionNotice }),
      setNationalId: (nationalId) => set({ nationalId }),
      setFullName: (fullName) => set({ fullName }),
      setFullNameParts: (firstName, lastName) =>
        set({ firstName, lastName, fullName: `${firstName} ${lastName}`.trim() }),
      setBirthDate: (birthDate) => set({ birthDate }),
      setReferralCode: (referralCode) => set({ referralCode }),
      setUsername: (username) => set({ username }),
      setJob: (jobId, jobTitle) => set({ jobId, jobTitle }),
      markSubmitted: (status, enrollmentId) =>
        set((state) => ({
          submitted: true,
          applicationStatus: status,
          enrollmentId: enrollmentId ?? state.enrollmentId,
        })),
      setApplicationStatus: (applicationStatus, rejectionReason = null) =>
        set({ applicationStatus, rejectionReason }),
      hydrateFromFixture: (partial) =>
        set({ ...INITIAL_DRAFT_STATE, ...partial, hasHydrated: true }),
      setHasHydrated: (hasHydrated) => set({ hasHydrated }),
      reset: () => set({ ...INITIAL_DRAFT_STATE }),
    }),
    {
      name: 'enrollment-draft',
      storage: createJSONStorage(() =>
        typeof window !== 'undefined' ? window.sessionStorage : noopStorage,
      ),
      partialize: (state) => ({
        acceptedTerms: state.acceptedTerms,
        phone: state.phone,
        phoneVerified: state.phoneVerified,
        challengeId: state.challengeId,
        enrollmentId: state.enrollmentId,
        sessionNotice: state.sessionNotice,
        nationalId: state.nationalId,
        firstName: state.firstName,
        lastName: state.lastName,
        fullName: state.fullName,
        birthDate: state.birthDate,
        referralCode: state.referralCode,
        username: state.username,
        jobId: state.jobId,
        jobTitle: state.jobTitle,
        submitted: state.submitted,
        applicationStatus: state.applicationStatus,
        rejectionReason: state.rejectionReason,
      }),
      onRehydrateStorage: () => (state) => {
        state?.setHasHydrated(true);
      },
    },
  ),
);
