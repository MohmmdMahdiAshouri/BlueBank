'use client';

import type {
  EnrollmentBirthDateRequest,
  EnrollmentChallengeRequest,
  EnrollmentFullNameRequest,
  EnrollmentNationalCodeRequest,
  EnrollmentOccupationRequest,
  EnrollmentPasswordRequest,
  EnrollmentReferralCodeRequest,
  EnrollmentState,
  EnrollmentUsernameRequest,
  EnrollmentVerifyRequest,
} from '@repo/contracts';
import {
  useMutation,
  useQuery,
  useQueryClient,
  type Query,
  type QueryClient,
} from '@tanstack/react-query';
import { useCallback, useRef, useState } from 'react';
import type { ApiError } from '@/lib/api';
import {
  createEnrollmentChallenge,
  getEnrollmentState,
  listEnrollmentOccupations,
  setEnrollmentBirthDate,
  setEnrollmentFullName,
  setEnrollmentNationalCode,
  setEnrollmentOccupation,
  setEnrollmentPassword,
  setEnrollmentReferralCode,
  setEnrollmentUsername,
  uploadEnrollmentVideo,
  verifyEnrollmentOtp,
} from './endpoints';
import { enrollmentKeys } from './query-keys';

function syncEnrollmentState(queryClient: QueryClient, state: EnrollmentState): void {
  queryClient.setQueryData(enrollmentKeys.details(state.publicId), state);
  void queryClient.invalidateQueries({ queryKey: enrollmentKeys.details(state.publicId) });
}

export function useCreateEnrollmentChallenge() {
  return useMutation({
    mutationFn: (body: EnrollmentChallengeRequest) => createEnrollmentChallenge(body),
  });
}

export function useVerifyEnrollmentOtp() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (body: EnrollmentVerifyRequest) => verifyEnrollmentOtp(body),
    onSuccess: (state) => {
      syncEnrollmentState(queryClient, state);
    },
  });
}

export function useEnrollmentState(
  publicId: string,
  options?: {
    enabled?: boolean;
    refetchInterval?:
      number | false | ((query: Query<EnrollmentState, ApiError>) => number | false | undefined);
  },
) {
  return useQuery({
    queryKey: enrollmentKeys.details(publicId),
    queryFn: ({ signal }) => getEnrollmentState(publicId, signal),
    enabled: Boolean(publicId) && (options?.enabled ?? true),
    refetchInterval: options?.refetchInterval,
  });
}

export function useEnrollmentOccupations(options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: enrollmentKeys.occupations(),
    queryFn: ({ signal }) => listEnrollmentOccupations(signal),
    staleTime: Infinity,
    enabled: options?.enabled ?? true,
  });
}

export function useSetNationalCode(publicId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (body: EnrollmentNationalCodeRequest) => setEnrollmentNationalCode(publicId, body),
    onSuccess: (state) => {
      syncEnrollmentState(queryClient, state);
    },
  });
}

export function useSetFullName(publicId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (body: EnrollmentFullNameRequest) => setEnrollmentFullName(publicId, body),
    onSuccess: (state) => {
      syncEnrollmentState(queryClient, state);
    },
  });
}

export function useSetBirthDate(publicId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (body: EnrollmentBirthDateRequest) => setEnrollmentBirthDate(publicId, body),
    onSuccess: (state) => {
      syncEnrollmentState(queryClient, state);
    },
  });
}

export function useSetReferralCode(publicId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (body: EnrollmentReferralCodeRequest) => setEnrollmentReferralCode(publicId, body),
    onSuccess: (state) => {
      syncEnrollmentState(queryClient, state);
    },
  });
}

export function useSetUsername(publicId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (body: EnrollmentUsernameRequest) => setEnrollmentUsername(publicId, body),
    onSuccess: (state) => {
      syncEnrollmentState(queryClient, state);
    },
  });
}

export function useSetPassword(publicId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (body: EnrollmentPasswordRequest) => setEnrollmentPassword(publicId, body),
    onSuccess: (state) => {
      syncEnrollmentState(queryClient, state);
    },
  });
}

export function useSetOccupation(publicId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (body: EnrollmentOccupationRequest) => setEnrollmentOccupation(publicId, body),
    onSuccess: (state) => {
      syncEnrollmentState(queryClient, state);
    },
  });
}

export function useUploadEnrollmentVideo(publicId: string) {
  const queryClient = useQueryClient();
  const [progress, setProgress] = useState(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  const mutation = useMutation({
    mutationFn: async (input: { file: Blob; filename?: string }) => {
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;
      setProgress(0);

      try {
        return await uploadEnrollmentVideo(publicId, input.file, {
          filename: input.filename,
          signal: controller.signal,
          onProgress: (percent) => {
            setProgress(percent);
          },
        });
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
      }
    },
    onSuccess: (state) => {
      syncEnrollmentState(queryClient, state);
    },
  });

  const abort = useCallback(() => {
    abortControllerRef.current?.abort();
  }, []);

  const resetProgress = useCallback(() => {
    setProgress(0);
  }, []);

  return {
    ...mutation,
    progress,
    abort,
    resetProgress,
  };
}
