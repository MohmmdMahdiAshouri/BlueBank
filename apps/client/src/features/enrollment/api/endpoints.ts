import type {
  EnrollmentBirthDateRequest,
  EnrollmentChallengeRequest,
  EnrollmentFullNameRequest,
  EnrollmentNationalCodeRequest,
  EnrollmentOccupationList,
  EnrollmentOccupationRequest,
  EnrollmentPasswordRequest,
  EnrollmentReferralCodeRequest,
  EnrollmentState,
  EnrollmentUsernameRequest,
  EnrollmentVerifyRequest,
} from '@repo/contracts';
import { apiClient, apiUploader } from '@/lib/api';

const ENROLLMENTS_BASE_PATH = '/api/v1/enrollments';

function enrollmentPath(publicId: string, suffix: string = ''): string {
  return `${ENROLLMENTS_BASE_PATH}/${encodeURIComponent(publicId)}${suffix}`;
}

export interface UploadEnrollmentVideoOptions {
  filename?: string;
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
}

export function createEnrollmentChallenge(body: EnrollmentChallengeRequest): Promise<null> {
  return apiClient.request<null>(`${ENROLLMENTS_BASE_PATH}/challenge`, {
    method: 'POST',
    body,
  });
}

export function verifyEnrollmentOtp(body: EnrollmentVerifyRequest): Promise<EnrollmentState> {
  return apiClient.request<EnrollmentState>(`${ENROLLMENTS_BASE_PATH}/verify`, {
    method: 'POST',
    body,
  });
}

export function getEnrollmentState(
  publicId: string,
  signal?: AbortSignal,
): Promise<EnrollmentState> {
  return apiClient.request<EnrollmentState>(enrollmentPath(publicId), {
    method: 'GET',
    signal,
  });
}

export function listEnrollmentOccupations(signal?: AbortSignal): Promise<EnrollmentOccupationList> {
  return apiClient.request<EnrollmentOccupationList>(`${ENROLLMENTS_BASE_PATH}/occupations`, {
    method: 'GET',
    signal,
  });
}

export function setEnrollmentNationalCode(
  publicId: string,
  body: EnrollmentNationalCodeRequest,
): Promise<EnrollmentState> {
  return apiClient.request<EnrollmentState>(enrollmentPath(publicId, '/national-code'), {
    method: 'PUT',
    body,
  });
}

export function setEnrollmentFullName(
  publicId: string,
  body: EnrollmentFullNameRequest,
): Promise<EnrollmentState> {
  return apiClient.request<EnrollmentState>(enrollmentPath(publicId, '/full-name'), {
    method: 'PUT',
    body,
  });
}

export function setEnrollmentBirthDate(
  publicId: string,
  body: EnrollmentBirthDateRequest,
): Promise<EnrollmentState> {
  return apiClient.request<EnrollmentState>(enrollmentPath(publicId, '/birth-date'), {
    method: 'PUT',
    body,
  });
}

export function setEnrollmentReferralCode(
  publicId: string,
  body: EnrollmentReferralCodeRequest,
): Promise<EnrollmentState> {
  return apiClient.request<EnrollmentState>(enrollmentPath(publicId, '/referral-code'), {
    method: 'PUT',
    body,
  });
}

export function setEnrollmentUsername(
  publicId: string,
  body: EnrollmentUsernameRequest,
): Promise<EnrollmentState> {
  return apiClient.request<EnrollmentState>(enrollmentPath(publicId, '/username'), {
    method: 'PUT',
    body,
  });
}

export function setEnrollmentPassword(
  publicId: string,
  body: EnrollmentPasswordRequest,
): Promise<EnrollmentState> {
  return apiClient.request<EnrollmentState>(enrollmentPath(publicId, '/password'), {
    method: 'PUT',
    body,
  });
}

export function setEnrollmentOccupation(
  publicId: string,
  body: EnrollmentOccupationRequest,
): Promise<EnrollmentState> {
  return apiClient.request<EnrollmentState>(enrollmentPath(publicId, '/occupation'), {
    method: 'PUT',
    body,
  });
}

export function uploadEnrollmentVideo(
  publicId: string,
  file: Blob,
  options: UploadEnrollmentVideoOptions = {},
): Promise<EnrollmentState> {
  const formData = new FormData();
  const filename = options.filename ?? (file.type.includes('mp4') ? 'selfie.mp4' : 'selfie.webm');
  formData.append('video', file, filename);

  return apiUploader.upload<EnrollmentState>(enrollmentPath(publicId, '/video'), {
    method: 'PUT',
    formData,
    onProgress: options.onProgress,
    signal: options.signal,
  });
}
