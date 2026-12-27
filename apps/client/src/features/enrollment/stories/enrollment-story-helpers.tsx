import type { SharedApiErrorCode } from '@/lib/api';
import type { ArgTypes, Parameters } from '@storybook/nextjs';
import { useEffect, type ComponentType } from 'react';
import { setMockEnrollmentScenario } from '../api';
import type { EnrollmentErrorCode, EnrollmentScenario } from '../api/types';
import { EnrollmentLayout } from '../components/enrollment-layout';
import { EnrollmentFixtureContext } from '../components/use-enrollment-fixture';
import { ENROLLMENT_JOBS } from '../data/jobs';
import {
  ENROLLMENT_FIXTURES,
  type EnrollmentFixtureConfig,
  type StatusFixturePhase,
  type VideoFixturePhase,
} from '../dev/fixtures';
import { useEnrollmentDraftStore } from '../store/enrollment-draft-store';

export type FrameWidthOption = 'auto' | '390px' | '448px';
export type EnrollmentErrorControl = 'none' | EnrollmentErrorCode;

export const FRAME_WIDTH_OPTIONS: readonly FrameWidthOption[] = ['auto', '390px', '448px'];

export const ERROR_CODE_OPTIONS: readonly EnrollmentErrorControl[] = [
  'none',
  'InvalidCode',
  'RateLimited',
  'UsernameTaken',
  'ReferralUnknown',
  'NationalIdTaken',
  'VideoTooLarge',
  'Locked',
  'Network',
  'Timeout',
  'Unknown',
];

export const VIDEO_PHASE_OPTIONS: readonly VideoFixturePhase[] = [
  'opening',
  'ready',
  'recording',
  'review',
  'confirm',
  'sending',
  'failed',
  'permission-denied',
  'no-microphone',
];

export const STATUS_PHASE_OPTIONS: readonly StatusFixturePhase[] = [
  'loading',
  'pending',
  'approved',
  'rejected',
  'error',
];

export const JOB_ID_OPTIONS: readonly string[] = ['', ...ENROLLMENT_JOBS.map((job) => job.id)];

export const FRAME_WIDTH_ARG_TYPE = {
  control: { type: 'inline-radio' },
  options: [...FRAME_WIDTH_OPTIONS],
  description: 'عرض قاب پیش‌نمایش صفحه',
} as const;

export const ERROR_CODE_ARG_TYPE = {
  control: { type: 'select' },
  options: [...ERROR_CODE_OPTIONS],
  description: 'کد خطای سرور برای نمایش پیام خطای متناظر',
} as const;

export const COMMON_BASE_ARG_TYPES: ArgTypes<{ frameWidth: FrameWidthOption }> = {
  frameWidth: FRAME_WIDTH_ARG_TYPE,
};

export function toErrorCode(value: EnrollmentErrorControl): EnrollmentErrorCode | undefined {
  return value === 'none' ? undefined : value;
}

export function toApiErrorCode(value: EnrollmentErrorControl): SharedApiErrorCode | undefined {
  switch (value) {
    case 'none':
      return undefined;
    case 'InvalidCode':
      return 'INVALID_OR_EXPIRED_OTP';
    case 'RateLimited':
      return 'RATE_LIMITED';
    case 'UsernameTaken':
      return 'USERNAME_TAKEN';
    case 'ReferralUnknown':
      return 'VALIDATION_FAILED';
    case 'NationalIdTaken':
      return 'NATIONAL_CODE_TAKEN';
    case 'VideoTooLarge':
      return 'VIDEO_TOO_LARGE';
    case 'Locked':
      return 'ENROLLMENT_LOCKED';
    case 'Network':
      return 'NETWORK';
    case 'Timeout':
      return 'TIMEOUT';
    case 'Unknown':
      return 'UNKNOWN';
  }
}

export function errorCodeToScenario(
  value: EnrollmentErrorControl,
  fallback: EnrollmentScenario = 'default',
): EnrollmentScenario {
  switch (value) {
    case 'InvalidCode':
      return 'invalid-code';
    case 'RateLimited':
      return 'rate-limited';
    case 'UsernameTaken':
      return 'username-taken';
    case 'ReferralUnknown':
      return 'referral-unknown';
    case 'NationalIdTaken':
      return 'national-id-taken';
    case 'VideoTooLarge':
      return 'video-too-large';
    case 'Locked':
      return 'locked';
    case 'Network':
      return 'network';
    case 'Timeout':
      return 'timeout';
    case 'Unknown':
      return 'unknown';
    case 'none':
      return fallback;
  }
}

export function getFixtureDraft(fixtureId: string) {
  return ENROLLMENT_FIXTURES[fixtureId]?.draft ?? {};
}

export function findJobTitle(jobId: string): string {
  if (!jobId) {
    return '';
  }

  return ENROLLMENT_JOBS.find((job) => job.id === jobId)?.title ?? '';
}

export function createEnrollmentStoryParameters(fixtureId: string, pathname: string): Parameters {
  return {
    nextjs: {
      appDirectory: true,
      navigation: {
        pathname,
        query: { fixture: fixtureId },
      },
    },
  };
}

export function EnrollmentFixtureFrame({
  fixture,
  frameWidth = 'auto',
  withLayout = true,
  children: Screen,
}: {
  fixture: EnrollmentFixtureConfig;
  frameWidth?: FrameWidthOption;
  withLayout?: boolean;
  children: ComponentType;
}) {
  const remountKey = JSON.stringify({
    id: fixture.id,
    draft: fixture.draft,
    initialInput: fixture.initialInput,
    touched: fixture.touched,
    focus: fixture.focus,
    isPending: fixture.isPending,
    errorCode: fixture.errorCode,
    apiErrorCode: fixture.apiErrorCode,
    firstName: fixture.firstName,
    lastName: fixture.lastName,
    supportSheetOpen: fixture.supportSheetOpen,
    passwordRevealed: fixture.passwordRevealed,
    jobSearch: fixture.jobSearch,
    videoPhase: fixture.videoPhase,
    recordingSeconds: fixture.recordingSeconds,
    uploadProgress: fixture.uploadProgress,
    statusPhase: fixture.statusPhase,
    referenceDate: fixture.referenceDate?.toISOString(),
  });

  useEffect(() => {
    if (fixture.draft) {
      useEnrollmentDraftStore.getState().hydrateFromFixture(fixture.draft);
    } else {
      useEnrollmentDraftStore.getState().reset();
      useEnrollmentDraftStore.getState().setHasHydrated(true);
    }

    setMockEnrollmentScenario(fixture.scenario ?? 'default');
  }, [fixture]);

  const widthClass =
    frameWidth === '390px'
      ? 'mx-auto w-full max-w-[390px]'
      : frameWidth === '448px'
        ? 'mx-auto w-full max-w-[448px]'
        : 'w-full';

  return (
    <EnrollmentFixtureContext.Provider value={fixture}>
      <div className="-m-4">
        <div key={remountKey} className={widthClass}>
          {withLayout ? (
            <EnrollmentLayout>
              <Screen />
            </EnrollmentLayout>
          ) : (
            <Screen />
          )}
        </div>
      </div>
    </EnrollmentFixtureContext.Provider>
  );
}
