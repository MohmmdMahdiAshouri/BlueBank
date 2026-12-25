export type EnrollmentErrorCode =
  | 'InvalidCode'
  | 'RateLimited'
  | 'UsernameTaken'
  | 'ReferralUnknown'
  | 'NationalIdTaken'
  | 'VideoTooLarge'
  | 'Locked'
  | 'Network'
  | 'Timeout'
  | 'Unknown';

export class EnrollmentError extends Error {
  readonly code: EnrollmentErrorCode;
  readonly retryAfterSeconds?: number;

  constructor(
    code: EnrollmentErrorCode,
    options?: { retryAfterSeconds?: number; cause?: unknown },
  ) {
    super(code, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'EnrollmentError';
    this.code = code;
    this.retryAfterSeconds = options?.retryAfterSeconds;
  }
}

export type ApplicationStatus = 'pending' | 'approved' | 'rejected';

export type EnrollmentScenario =
  | 'default'
  | 'invalid-code'
  | 'rate-limited'
  | 'username-taken'
  | 'referral-unknown'
  | 'national-id-taken'
  | 'video-too-large'
  | 'locked'
  | 'network'
  | 'timeout'
  | 'unknown'
  | 'status-pending'
  | 'status-approved'
  | 'status-rejected'
  | 'status-error';

export interface JobOption {
  readonly id: string;
  readonly title: string;
}

export interface StartEnrollmentResult {
  challengeId: string;
  phone: string;
  expiresInSeconds: number;
}

export interface VerifyOtpInput {
  phone: string;
  code: string;
}

export interface VerifyOtpResult {
  verified: true;
  enrollmentId: string;
}

export interface CheckUsernameResult {
  username: string;
  available: boolean;
}

export interface SaveIdentityInput {
  nationalId: string;
  fullName: string;
  birthDate: string;
  referralCode?: string;
}

export interface SaveIdentityResult {
  saved: true;
}

export interface SaveCredentialsInput {
  username: string;
  password: string;
}

export interface SaveCredentialsResult {
  saved: true;
}

export interface SaveJobInput {
  jobId: string;
  jobTitle: string;
}

export interface SaveJobResult {
  saved: true;
}

export interface UploadVideoInput {
  blob: Blob;
  mimeType: string;
  durationSeconds: number;
}

export interface UploadVideoResult {
  videoId: string;
  uploadedBytes: number;
}

export interface SubmitEnrollmentResult {
  enrollmentId: string;
  status: ApplicationStatus;
}

export interface EnrollmentStatusResult {
  enrollmentId: string;
  status: ApplicationStatus;
  maskedPhone: string;
  username: string;
  rejectionReason?: string;
}
