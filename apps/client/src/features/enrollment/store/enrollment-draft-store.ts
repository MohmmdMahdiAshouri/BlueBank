'use client';

import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

export interface EnrollmentDraftState {
  acceptedTerms: boolean;
  phone: string;
  enrollmentId: string | null;
  sessionNotice: string | null;
  // Kept temporarily until GET /enrollments/:publicId exposes profile fields (see ADR 0018).
  firstName: string;
  lastName: string;
  fullName: string;
  hasHydrated: boolean;
}

export interface EnrollmentDraftActions {
  setAcceptedTerms: (accepted: boolean) => void;
  setPhone: (phone: string) => void;
  markPhoneVerified: (enrollmentId: string) => void;
  setSessionNotice: (notice: string | null) => void;
  setFullNameParts: (firstName: string, lastName: string) => void;
  hydrateFromFixture: (partial: Partial<Omit<EnrollmentDraftState, 'hasHydrated'>>) => void;
  setHasHydrated: (hydrated: boolean) => void;
  reset: () => void;
}

// Security invariant: OTP and password are NEVER stored in sessionStorage or Zustand draft state.
// Phone number is cleared once OTP verification succeeds.
export const INITIAL_DRAFT_STATE: Omit<EnrollmentDraftState, 'hasHydrated'> = {
  acceptedTerms: false,
  phone: '',
  enrollmentId: null,
  sessionNotice: null,
  firstName: '',
  lastName: '',
  fullName: '',
};

export type EnrollmentDraftStore = EnrollmentDraftState & EnrollmentDraftActions;

const noopStorage = {
  getItem: () => null,
  setItem: () => undefined,
  removeItem: () => undefined,
};

export const useEnrollmentDraftStore = create<EnrollmentDraftStore>()(
  persist(
    (set) => ({
      ...INITIAL_DRAFT_STATE,
      hasHydrated: false,
      setAcceptedTerms: (acceptedTerms) => set({ acceptedTerms }),
      setPhone: (phone) => set({ phone }),
      markPhoneVerified: (enrollmentId) => set({ enrollmentId, sessionNotice: null }),
      setSessionNotice: (sessionNotice) => set({ sessionNotice }),
      setFullNameParts: (firstName, lastName) =>
        set({ firstName, lastName, fullName: `${firstName} ${lastName}`.trim() }),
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
        enrollmentId: state.enrollmentId,
        sessionNotice: state.sessionNotice,
        firstName: state.firstName,
        lastName: state.lastName,
        fullName: state.fullName,
      }),
      onRehydrateStorage: () => (state) => {
        state?.setHasHydrated(true);
      },
    },
  ),
);
