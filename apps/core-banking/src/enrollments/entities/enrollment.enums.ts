export enum EnrollmentStatus {
  INITIAL = 'INITIAL',
  IN_PROGRESS = 'IN_PROGRESS',
  PENDING_REVIEW = 'PENDING_REVIEW',
  EXPIRED = 'EXPIRED',
  REJECTED = 'REJECTED',
  APPROVED = 'APPROVED',
}

export enum EnrollmentStep {
  NATIONAL_CODE = 'NATIONAL_CODE',
  FULL_NAME = 'FULL_NAME',
  BIRTH_DATE = 'BIRTH_DATE',
  REFERRAL_CODE = 'REFERRAL_CODE',
  USERNAME = 'USERNAME',
  PASSWORD = 'PASSWORD',
  OCCUPATION = 'OCCUPATION',
  VIDEO_VERIFICATION = 'VIDEO_VERIFICATION',
  COMPLETED = 'COMPLETED',
}

export const ENROLLMENT_STEPS: readonly EnrollmentStep[] = [
  EnrollmentStep.NATIONAL_CODE,
  EnrollmentStep.FULL_NAME,
  EnrollmentStep.BIRTH_DATE,
  EnrollmentStep.REFERRAL_CODE,
  EnrollmentStep.USERNAME,
  EnrollmentStep.PASSWORD,
  EnrollmentStep.OCCUPATION,
  EnrollmentStep.VIDEO_VERIFICATION,
  EnrollmentStep.COMPLETED,
];

export const EXPIRABLE_STATUSES: readonly EnrollmentStatus[] = [
  EnrollmentStatus.INITIAL,
  EnrollmentStatus.IN_PROGRESS,
];

export const ENROLLMENT_STATUS_TRANSITIONS: Record<EnrollmentStatus, readonly EnrollmentStatus[]> =
  {
    [EnrollmentStatus.INITIAL]: [EnrollmentStatus.IN_PROGRESS, EnrollmentStatus.EXPIRED],
    [EnrollmentStatus.IN_PROGRESS]: [EnrollmentStatus.PENDING_REVIEW, EnrollmentStatus.EXPIRED],
    [EnrollmentStatus.PENDING_REVIEW]: [EnrollmentStatus.APPROVED, EnrollmentStatus.REJECTED],
    [EnrollmentStatus.EXPIRED]: [],
    [EnrollmentStatus.REJECTED]: [],
    [EnrollmentStatus.APPROVED]: [],
  };
