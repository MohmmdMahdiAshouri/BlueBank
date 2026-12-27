import type { EnrollmentState, EnrollmentStatus, EnrollmentStep } from '@repo/contracts';

export const FIXTURE_PUBLIC_ID = '00000000-0000-7000-8000-000000000001';

export const PRE_VERIFICATION_ROUTES = [
  '/enroll/overview',
  '/enroll/phone',
  '/enroll/otp',
] as const;

export const ENROLLMENT_STEP_SLUGS: Record<EnrollmentStep, string> = {
  NATIONAL_CODE: 'national-id',
  FULL_NAME: 'full-name',
  BIRTH_DATE: 'birth-date',
  REFERRAL_CODE: 'referral',
  USERNAME: 'username',
  PASSWORD: 'password',
  OCCUPATION: 'job',
  VIDEO_VERIFICATION: 'video',
  COMPLETED: 'status',
};

export const ENROLLMENT_STEP_ORDER: readonly EnrollmentStep[] = [
  'NATIONAL_CODE',
  'FULL_NAME',
  'BIRTH_DATE',
  'REFERRAL_CODE',
  'USERNAME',
  'PASSWORD',
  'OCCUPATION',
  'VIDEO_VERIFICATION',
  'COMPLETED',
];

export const ENROLLMENT_LOCKED_STATUSES: readonly EnrollmentStatus[] = [
  'PENDING_REVIEW',
  'APPROVED',
  'REJECTED',
];

const SLUG_TO_STEP = new Map<string, EnrollmentStep>(
  Object.entries(ENROLLMENT_STEP_SLUGS).map(([step, slug]) => [slug, step as EnrollmentStep]),
);

const ENROLLMENT_DYNAMIC_ROUTE_REGEX = /^\/enroll\/([^/]+)\/([^/]+)\/?$/;

export function getEnrollmentStepRoute(publicId: string, step: EnrollmentStep): string {
  return `/enroll/${encodeURIComponent(publicId)}/${ENROLLMENT_STEP_SLUGS[step]}`;
}

export function parseEnrollmentRoute(
  pathname: string,
): { publicId: string; step: EnrollmentStep } | null {
  const match = ENROLLMENT_DYNAMIC_ROUTE_REGEX.exec(pathname);
  if (!match) {
    return null;
  }

  const rawPublicId = match[1];
  const slug = match[2];
  const step = SLUG_TO_STEP.get(slug);
  if (!step) {
    return null;
  }

  let publicId: string;
  try {
    publicId = decodeURIComponent(rawPublicId);
  } catch {
    return null;
  }

  if (!publicId) {
    return null;
  }

  return { publicId, step };
}

export function isPreVerificationRoute(pathname: string): boolean {
  const normalized =
    pathname.endsWith('/') && pathname.length > 1 ? pathname.slice(0, -1) : pathname;
  return (PRE_VERIFICATION_ROUTES as readonly string[]).includes(normalized);
}

export function canAccessEnrollmentStep(
  targetStep: EnrollmentStep,
  serverState: Pick<EnrollmentState, 'publicId' | 'status' | 'currentStep'>,
): { allowed: true } | { allowed: false; redirectTo: string } {
  const isLocked =
    ENROLLMENT_LOCKED_STATUSES.includes(serverState.status) ||
    serverState.currentStep === 'COMPLETED';

  if (isLocked) {
    if (targetStep === 'COMPLETED') {
      return { allowed: true };
    }

    return {
      allowed: false,
      redirectTo: getEnrollmentStepRoute(serverState.publicId, 'COMPLETED'),
    };
  }

  const targetIndex = ENROLLMENT_STEP_ORDER.indexOf(targetStep);
  const currentIndex = ENROLLMENT_STEP_ORDER.indexOf(serverState.currentStep);

  if (targetIndex > currentIndex) {
    return {
      allowed: false,
      redirectTo: getEnrollmentStepRoute(serverState.publicId, serverState.currentStep),
    };
  }

  return { allowed: true };
}

export function getEnrollmentBackRoute(publicId: string, currentStep: EnrollmentStep): string {
  if (currentStep === 'NATIONAL_CODE') {
    return '/enroll/otp';
  }

  if (currentStep === 'COMPLETED') {
    return '/';
  }

  const currentIndex = ENROLLMENT_STEP_ORDER.indexOf(currentStep);
  const previousStep = ENROLLMENT_STEP_ORDER[currentIndex - 1];
  if (!previousStep) {
    return '/enroll/otp';
  }

  return getEnrollmentStepRoute(publicId, previousStep);
}
