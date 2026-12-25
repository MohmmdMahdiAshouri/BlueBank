'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { enrollmentService } from './index';
import type {
  SaveCredentialsInput,
  SaveIdentityInput,
  SaveJobInput,
  UploadVideoInput,
  VerifyOtpInput,
} from './types';

export const enrollmentQueryKeys = {
  all: ['enrollment'] as const,
  status: (enrollmentId?: string) =>
    [...enrollmentQueryKeys.all, 'status', enrollmentId ?? 'me'] as const,
  username: (username: string) => [...enrollmentQueryKeys.all, 'username', username] as const,
};

export function useStartEnrollment() {
  return useMutation({
    mutationFn: (phone: string) => enrollmentService.start(phone),
  });
}

export function useVerifyOtp() {
  return useMutation({
    mutationFn: (input: VerifyOtpInput) => enrollmentService.verify(input),
  });
}

export function useCheckUsername() {
  return useMutation({
    mutationFn: (username: string) => enrollmentService.checkUsername(username),
  });
}

export function useSaveIdentity() {
  return useMutation({
    mutationFn: (input: SaveIdentityInput) => enrollmentService.saveIdentity(input),
  });
}

export function useSaveCredentials() {
  return useMutation({
    mutationFn: (input: SaveCredentialsInput) => enrollmentService.saveCredentials(input),
  });
}

export function useSaveJob() {
  return useMutation({
    mutationFn: (input: SaveJobInput) => enrollmentService.saveJob(input),
  });
}

export function useUploadVideo() {
  const [progress, setProgress] = useState(0);

  const mutation = useMutation({
    mutationFn: (input: UploadVideoInput) => {
      setProgress(0);
      return enrollmentService.uploadVideo(input, (percent) => {
        setProgress(percent);
      });
    },
  });

  return {
    ...mutation,
    progress,
    resetProgress: () => setProgress(0),
  };
}

export function useSubmitEnrollment() {
  return useMutation({
    mutationFn: () => enrollmentService.submit(),
  });
}

export function useEnrollmentStatus(enrollmentId?: string, enabled: boolean = true) {
  return useQuery({
    queryKey: enrollmentQueryKeys.status(enrollmentId),
    queryFn: () => enrollmentService.getStatus(enrollmentId),
    enabled,
  });
}

export function useRestartEnrollment() {
  return useMutation({
    mutationFn: () => enrollmentService.restart(),
  });
}
