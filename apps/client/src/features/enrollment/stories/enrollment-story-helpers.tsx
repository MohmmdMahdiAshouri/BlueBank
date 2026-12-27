import type { ArgTypes, Parameters } from '@storybook/nextjs';
import { useEffect, type ComponentType } from 'react';
import type { SharedApiErrorCode } from '@/lib/api';
import { EnrollmentLayout } from '../components/enrollment-layout';
import { EnrollmentFixtureContext } from '../components/use-enrollment-fixture';
import {
  ENROLLMENT_FIXTURES,
  FIXTURE_OCCUPATIONS,
  type EnrollmentFixtureConfig,
  type StatusFixturePhase,
  type VideoFixturePhase,
} from '../dev/fixtures';
import { useEnrollmentDraftStore } from '../store/enrollment-draft-store';

export type FrameWidthOption = 'auto' | '390px' | '448px';
export type EnrollmentErrorControl = 'none' | SharedApiErrorCode;

export const FRAME_WIDTH_OPTIONS: readonly FrameWidthOption[] = ['auto', '390px', '448px'];

export const ERROR_CODE_OPTIONS: readonly EnrollmentErrorControl[] = [
  'none',
  'VALIDATION_FAILED',
  'CHALLENGE_COOLDOWN_ACTIVE',
  'CHALLENGE_HOURLY_LIMIT_EXCEEDED',
  'OTP_VERIFY_ATTEMPTS_EXCEEDED',
  'INVALID_OR_EXPIRED_OTP',
  'ENROLLMENT_ALREADY_ACTIVE',
  'ENROLLMENT_NOT_FOUND',
  'ENROLLMENT_EXPIRED',
  'NATIONAL_CODE_TAKEN',
  'USERNAME_TAKEN',
  'INVALID_OCCUPATION',
  'ENROLLMENT_STEP_NOT_ALLOWED',
  'ENROLLMENT_CHANGED',
  'ENROLLMENT_LOCKED',
  'VIDEO_REQUIRED',
  'VIDEO_TOO_LARGE',
  'VIDEO_TYPE_NOT_ALLOWED',
  'RATE_LIMITED',
  'NETWORK',
  'TIMEOUT',
  'UNKNOWN',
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
  'PENDING_REVIEW',
  'APPROVED',
  'REJECTED',
  'error',
];

export const OCCUPATION_CODE_OPTIONS: readonly string[] = [
  '',
  ...FIXTURE_OCCUPATIONS.map((item) => item.code),
];

export const FRAME_WIDTH_ARG_TYPE = {
  control: { type: 'inline-radio' },
  options: [...FRAME_WIDTH_OPTIONS],
  description: 'عرض قاب پیش‌نمایش صفحه',
} as const;

export const ERROR_CODE_ARG_TYPE = {
  control: { type: 'select' },
  options: [...ERROR_CODE_OPTIONS],
  description: 'کد خطای API برای نمایش پیام فارسی متناظر',
} as const;

export const COMMON_BASE_ARG_TYPES: ArgTypes<{ frameWidth: FrameWidthOption }> = {
  frameWidth: FRAME_WIDTH_ARG_TYPE,
};

export function toApiErrorCode(value: EnrollmentErrorControl): SharedApiErrorCode | undefined {
  return value === 'none' ? undefined : value;
}

export function getFixtureDraft(fixtureId: string) {
  return ENROLLMENT_FIXTURES[fixtureId]?.draft ?? {};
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
    apiErrorCode: fixture.apiErrorCode,
    firstName: fixture.firstName,
    lastName: fixture.lastName,
    birthDate: fixture.birthDate,
    supportSheetOpen: fixture.supportSheetOpen,
    passwordRevealed: fixture.passwordRevealed,
    jobSearch: fixture.jobSearch,
    occupationCode: fixture.occupationCode,
    videoPhase: fixture.videoPhase,
    recordingSeconds: fixture.recordingSeconds,
    uploadProgress: fixture.uploadProgress,
    statusPhase: fixture.statusPhase,
    referenceDate: fixture.referenceDate?.toISOString(),
  });

  useEffect(() => {
    if (fixture.draft) {
      useEnrollmentDraftStore.getState().hydrateFromFixture(fixture.draft);
      return;
    }

    useEnrollmentDraftStore.getState().reset();
    useEnrollmentDraftStore.getState().setHasHydrated(true);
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
