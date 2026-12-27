import { isFixturesEnabled } from '@/env';
import type { SharedApiErrorCode } from '@/lib/api';
import type { ApplicationStatus, EnrollmentErrorCode, EnrollmentScenario } from '../api/types';
import { FIXTURE_PUBLIC_ID } from '../steps';
import type { EnrollmentDraftState } from '../store/enrollment-draft-store';

export const PINNED_FIXTURE_DATE = new Date('2026-04-01T12:00:00Z');

export const FIXTURE_TEST_DATA = {
  phone: '09123456789',
  invalidPhone: '0999123',
  otpPartial: '123',
  otpCode: '123456',
  nationalId: '1234567891',
  invalidNationalId: '1234567890',
  firstName: 'زهرا',
  lastName: 'محمدی',
  fullName: 'زهرا محمدی',
  birthDate: '1380/01/01',
  referralValid: 'BLU7Q2',
  referralInvalid: 'AB',
  usernameTaken: 'zahra_m',
  usernameInvalid: 'ab',
  passwordPartial: 'Blubank',
  passwordValid: 'Blubank2026',
  jobSearchEmpty: 'فضانورد',
  jobSearchTerm: 'مهندس',
  selectedJobId: 'employee',
  selectedJobTitle: 'کارمند / کارشناس',
} as const;

export type VideoFixturePhase =
  | 'opening'
  | 'ready'
  | 'recording'
  | 'review'
  | 'confirm'
  | 'sending'
  | 'failed'
  | 'permission-denied'
  | 'no-microphone';

export type StatusFixturePhase = 'loading' | ApplicationStatus | 'error';

export interface EnrollmentFixtureConfig {
  id: string;
  draft?: Partial<Omit<EnrollmentDraftState, 'hasHydrated'>>;
  scenario?: EnrollmentScenario;
  supportSheetOpen?: boolean;
  initialInput?: string;
  touched?: boolean;
  focus?: boolean;
  isPending?: boolean;
  errorCode?: EnrollmentErrorCode;
  apiErrorCode?: SharedApiErrorCode;
  errorMessageOverride?: string;
  firstName?: string;
  lastName?: string;
  passwordRevealed?: boolean;
  jobSearch?: string;
  videoPhase?: VideoFixturePhase;
  recordingSeconds?: number;
  uploadProgress?: number;
  statusPhase?: StatusFixturePhase;
  referenceDate?: Date;
}

const VERIFIED_DRAFT: Partial<Omit<EnrollmentDraftState, 'hasHydrated'>> = {
  acceptedTerms: true,
  phone: FIXTURE_TEST_DATA.phone,
  phoneVerified: true,
  challengeId: 'chl_fixture',
  enrollmentId: FIXTURE_PUBLIC_ID,
};

const IDENTITY_DRAFT: Partial<Omit<EnrollmentDraftState, 'hasHydrated'>> = {
  ...VERIFIED_DRAFT,
  nationalId: FIXTURE_TEST_DATA.nationalId,
  firstName: FIXTURE_TEST_DATA.firstName,
  lastName: FIXTURE_TEST_DATA.lastName,
  fullName: FIXTURE_TEST_DATA.fullName,
  birthDate: FIXTURE_TEST_DATA.birthDate,
};

const CREDENTIALS_DRAFT: Partial<Omit<EnrollmentDraftState, 'hasHydrated'>> = {
  ...IDENTITY_DRAFT,
  username: FIXTURE_TEST_DATA.usernameTaken,
};

const JOB_DRAFT: Partial<Omit<EnrollmentDraftState, 'hasHydrated'>> = {
  ...CREDENTIALS_DRAFT,
  jobId: FIXTURE_TEST_DATA.selectedJobId,
  jobTitle: FIXTURE_TEST_DATA.selectedJobTitle,
};

export const ENROLLMENT_FIXTURES: Record<string, EnrollmentFixtureConfig> = {
  // E01 Welcome
  'E01-welcome': { id: 'E01-welcome' },

  // E02 Overview
  'E02-overview': { id: 'E02-overview', draft: { acceptedTerms: false } },
  'E02-overview-accepted': { id: 'E02-overview-accepted', draft: { acceptedTerms: true } },

  // E03 Phone
  'E03-phone': { id: 'E03-phone', draft: { acceptedTerms: true }, initialInput: '' },
  'E03-phone-focus': {
    id: 'E03-phone-focus',
    draft: { acceptedTerms: true },
    initialInput: '',
    focus: true,
  },
  'E03-phone-filled': {
    id: 'E03-phone-filled',
    draft: { acceptedTerms: true },
    initialInput: FIXTURE_TEST_DATA.phone,
  },
  'E03-phone-error': {
    id: 'E03-phone-error',
    draft: { acceptedTerms: true },
    initialInput: FIXTURE_TEST_DATA.invalidPhone,
    touched: true,
  },
  'E03-phone-rate-limited': {
    id: 'E03-phone-rate-limited',
    draft: { acceptedTerms: true },
    initialInput: FIXTURE_TEST_DATA.phone,
    apiErrorCode: 'RATE_LIMITED',
  },
  'E03-phone-support-sheet': {
    id: 'E03-phone-support-sheet',
    draft: { acceptedTerms: true },
    initialInput: '',
    supportSheetOpen: true,
  },

  // E04 OTP
  'E04-otp': {
    id: 'E04-otp',
    draft: { acceptedTerms: true, phone: FIXTURE_TEST_DATA.phone, phoneVerified: false },
    initialInput: '',
    focus: true,
  },
  'E04-otp-partial': {
    id: 'E04-otp-partial',
    draft: { acceptedTerms: true, phone: FIXTURE_TEST_DATA.phone, phoneVerified: false },
    initialInput: FIXTURE_TEST_DATA.otpPartial,
    focus: true,
  },
  'E04-otp-verifying': {
    id: 'E04-otp-verifying',
    draft: { acceptedTerms: true, phone: FIXTURE_TEST_DATA.phone, phoneVerified: false },
    initialInput: FIXTURE_TEST_DATA.otpCode,
    isPending: true,
  },
  'E04-otp-error': {
    id: 'E04-otp-error',
    draft: { acceptedTerms: true, phone: FIXTURE_TEST_DATA.phone, phoneVerified: false },
    initialInput: FIXTURE_TEST_DATA.otpCode,
    apiErrorCode: 'INVALID_OR_EXPIRED_OTP',
  },
  'E04-otp-network-error': {
    id: 'E04-otp-network-error',
    draft: { acceptedTerms: true, phone: FIXTURE_TEST_DATA.phone, phoneVerified: false },
    initialInput: FIXTURE_TEST_DATA.otpCode,
    apiErrorCode: 'NETWORK',
  },
  'E04-otp-rate-limited': {
    id: 'E04-otp-rate-limited',
    draft: { acceptedTerms: true, phone: FIXTURE_TEST_DATA.phone, phoneVerified: false },
    initialInput: FIXTURE_TEST_DATA.otpCode,
    apiErrorCode: 'OTP_VERIFY_ATTEMPTS_EXCEEDED',
  },

  // E05 National ID
  'E05-national-id': { id: 'E05-national-id', draft: VERIFIED_DRAFT, initialInput: '' },
  'E05-national-id-filled': {
    id: 'E05-national-id-filled',
    draft: VERIFIED_DRAFT,
    initialInput: FIXTURE_TEST_DATA.nationalId,
  },
  'E05-national-id-error': {
    id: 'E05-national-id-error',
    draft: VERIFIED_DRAFT,
    initialInput: FIXTURE_TEST_DATA.invalidNationalId,
    touched: true,
  },

  // E06 Full Name
  'E06-full-name': {
    id: 'E06-full-name',
    draft: { ...VERIFIED_DRAFT, nationalId: FIXTURE_TEST_DATA.nationalId },
    firstName: '',
    lastName: '',
  },
  'E06-full-name-filled': {
    id: 'E06-full-name-filled',
    draft: { ...VERIFIED_DRAFT, nationalId: FIXTURE_TEST_DATA.nationalId },
    firstName: FIXTURE_TEST_DATA.firstName,
    lastName: FIXTURE_TEST_DATA.lastName,
  },

  // E07 Birth Date
  'E07-birth-date': {
    id: 'E07-birth-date',
    draft: IDENTITY_DRAFT,
    referenceDate: PINNED_FIXTURE_DATE,
  },

  // E08 Referral
  'E08-referral': { id: 'E08-referral', draft: IDENTITY_DRAFT, initialInput: '' },
  'E08-referral-filled': {
    id: 'E08-referral-filled',
    draft: IDENTITY_DRAFT,
    initialInput: FIXTURE_TEST_DATA.referralValid,
  },
  'E08-referral-saving': {
    id: 'E08-referral-saving',
    draft: IDENTITY_DRAFT,
    initialInput: FIXTURE_TEST_DATA.referralValid,
    isPending: true,
  },
  'E08-referral-error': {
    id: 'E08-referral-error',
    draft: IDENTITY_DRAFT,
    initialInput: FIXTURE_TEST_DATA.referralInvalid,
    touched: true,
    apiErrorCode: 'VALIDATION_FAILED',
  },
  'E08-referral-validation-error': {
    id: 'E08-referral-validation-error',
    draft: IDENTITY_DRAFT,
    initialInput: '',
    touched: true,
    apiErrorCode: 'UNKNOWN',
  },

  // E09 Username
  'E09-username': { id: 'E09-username', draft: IDENTITY_DRAFT, initialInput: '' },
  'E09-username-filled': {
    id: 'E09-username-filled',
    draft: IDENTITY_DRAFT,
    initialInput: FIXTURE_TEST_DATA.usernameTaken,
  },
  'E09-username-invalid': {
    id: 'E09-username-invalid',
    draft: IDENTITY_DRAFT,
    initialInput: FIXTURE_TEST_DATA.usernameInvalid,
  },
  'E09-username-taken': {
    id: 'E09-username-taken',
    draft: IDENTITY_DRAFT,
    initialInput: FIXTURE_TEST_DATA.usernameTaken,
    scenario: 'username-taken',
    errorCode: 'UsernameTaken',
  },

  // E10 Password
  'E10-password': { id: 'E10-password', draft: CREDENTIALS_DRAFT, initialInput: '' },
  'E10-password-partial': {
    id: 'E10-password-partial',
    draft: CREDENTIALS_DRAFT,
    initialInput: FIXTURE_TEST_DATA.passwordPartial,
  },
  'E10-password-valid': {
    id: 'E10-password-valid',
    draft: CREDENTIALS_DRAFT,
    initialInput: FIXTURE_TEST_DATA.passwordValid,
  },
  'E10-password-revealed': {
    id: 'E10-password-revealed',
    draft: CREDENTIALS_DRAFT,
    initialInput: FIXTURE_TEST_DATA.passwordValid,
    passwordRevealed: true,
  },
  'E10-password-error': {
    id: 'E10-password-error',
    draft: CREDENTIALS_DRAFT,
    initialInput: FIXTURE_TEST_DATA.passwordValid,
    scenario: 'username-taken',
    errorCode: 'UsernameTaken',
  },

  // E11 Job
  'E11-job': { id: 'E11-job', draft: { ...CREDENTIALS_DRAFT, jobId: '', jobTitle: '' } },
  'E11-job-search': {
    id: 'E11-job-search',
    draft: { ...CREDENTIALS_DRAFT, jobId: '', jobTitle: '' },
    jobSearch: FIXTURE_TEST_DATA.jobSearchTerm,
    focus: true,
  },
  'E11-job-search-empty': {
    id: 'E11-job-search-empty',
    draft: { ...CREDENTIALS_DRAFT, jobId: '', jobTitle: '' },
    jobSearch: FIXTURE_TEST_DATA.jobSearchEmpty,
    focus: true,
  },
  'E11-job-selected': { id: 'E11-job-selected', draft: JOB_DRAFT },
  'E11-job-error': {
    id: 'E11-job-error',
    draft: JOB_DRAFT,
    scenario: 'network',
    errorCode: 'Network',
  },

  // E12 Video
  'E12-video-opening': { id: 'E12-video-opening', draft: JOB_DRAFT, videoPhase: 'opening' },
  'E12-video-ready': { id: 'E12-video-ready', draft: JOB_DRAFT, videoPhase: 'ready' },
  'E12-video-recording': {
    id: 'E12-video-recording',
    draft: JOB_DRAFT,
    videoPhase: 'recording',
    recordingSeconds: 19,
  },
  'E12-video-review': { id: 'E12-video-review', draft: JOB_DRAFT, videoPhase: 'review' },
  'E12-video-confirm': { id: 'E12-video-confirm', draft: JOB_DRAFT, videoPhase: 'confirm' },
  'E12-video-sending': {
    id: 'E12-video-sending',
    draft: JOB_DRAFT,
    videoPhase: 'sending',
    uploadProgress: 0,
  },
  'E12-video-failed': {
    id: 'E12-video-failed',
    draft: JOB_DRAFT,
    videoPhase: 'failed',
    errorCode: 'Network',
  },
  'E12-video-permission-denied': {
    id: 'E12-video-permission-denied',
    draft: JOB_DRAFT,
    videoPhase: 'permission-denied',
  },
  'E12-video-no-microphone': {
    id: 'E12-video-no-microphone',
    draft: JOB_DRAFT,
    videoPhase: 'no-microphone',
  },

  // E13 Status
  'E13-status-loading': {
    id: 'E13-status-loading',
    draft: { ...JOB_DRAFT, submitted: true, applicationStatus: 'pending' },
    statusPhase: 'loading',
  },
  'E13-status-pending': {
    id: 'E13-status-pending',
    draft: { ...JOB_DRAFT, submitted: true, applicationStatus: 'pending' },
    scenario: 'status-pending',
    statusPhase: 'pending',
  },
  'E13-status-approved': {
    id: 'E13-status-approved',
    draft: { ...JOB_DRAFT, submitted: true, applicationStatus: 'approved' },
    scenario: 'status-approved',
    statusPhase: 'approved',
  },
  'E13-status-rejected': {
    id: 'E13-status-rejected',
    draft: {
      ...JOB_DRAFT,
      submitted: true,
      applicationStatus: 'rejected',
      rejectionReason: 'چهره در ویدیو به‌وضوح دیده نمی‌شود.',
    },
    scenario: 'status-rejected',
    statusPhase: 'rejected',
  },
  'E13-status-error': {
    id: 'E13-status-error',
    draft: { ...JOB_DRAFT, submitted: true, applicationStatus: 'pending' },
    scenario: 'status-error',
    statusPhase: 'error',
    errorCode: 'Network',
  },
};

export function resolveFixture(
  fixtureId: string | null | undefined,
): EnrollmentFixtureConfig | null {
  if (!isFixturesEnabled || !fixtureId) {
    return null;
  }

  return ENROLLMENT_FIXTURES[fixtureId] ?? null;
}
