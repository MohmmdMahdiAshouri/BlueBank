import type { Meta, StoryObj } from '@storybook/nextjs';
import { VideoScreen } from '../components/video-screen';
import { FIXTURE_PUBLIC_ID } from '../steps';
import { FIXTURE_TEST_DATA, type VideoFixturePhase } from '../dev/fixtures';
import {
  COMMON_BASE_ARG_TYPES,
  createEnrollmentStoryParameters,
  EnrollmentFixtureFrame,
  ERROR_CODE_ARG_TYPE,
  errorCodeToScenario,
  getFixtureDraft,
  toErrorCode,
  VIDEO_PHASE_OPTIONS,
  type EnrollmentErrorControl,
  type FrameWidthOption,
} from './enrollment-story-helpers';

interface VideoStoryArgs {
  videoPhase: VideoFixturePhase;
  fullName: string;
  recordingSeconds: number;
  uploadProgress: number;
  errorCode: EnrollmentErrorControl;
  frameWidth: FrameWidthOption;
}

const meta: Meta<VideoStoryArgs> = {
  title: 'Enrollment/E12 Video',
  args: {
    videoPhase: 'opening',
    fullName: FIXTURE_TEST_DATA.fullName,
    recordingSeconds: 0,
    uploadProgress: 0,
    errorCode: 'none',
    frameWidth: 'auto',
  },
  argTypes: {
    videoPhase: {
      control: { type: 'select' },
      options: [...VIDEO_PHASE_OPTIONS],
      description: 'وضعیت فعلی صفحه احراز هویت ویدیویی',
    },
    fullName: { control: 'text', description: 'نام نمایش‌داده‌شده روی متن راهنمای دوربین' },
    recordingSeconds: {
      control: { type: 'range', min: 0, max: 20, step: 1 },
      description: 'ثانیه سپری‌شده در حالت recording',
    },
    uploadProgress: {
      control: { type: 'range', min: 0, max: 100, step: 5 },
      description: 'درصد پیشرفت آپلود در حالت sending',
    },
    errorCode: ERROR_CODE_ARG_TYPE,
    ...COMMON_BASE_ARG_TYPES,
  },
  render: (args) => (
    <EnrollmentFixtureFrame
      fixture={{
        id: `E12-video-${args.videoPhase}`,
        draft: { ...getFixtureDraft('E12-video-opening'), fullName: args.fullName },
        videoPhase: args.videoPhase,
        recordingSeconds: args.recordingSeconds,
        uploadProgress: args.uploadProgress,
        errorCode: toErrorCode(args.errorCode),
        scenario: errorCodeToScenario(args.errorCode),
      }}
      frameWidth={args.frameWidth}
    >
      {VideoScreen}
    </EnrollmentFixtureFrame>
  ),
};

export default meta;
type Story = StoryObj<VideoStoryArgs>;

export const Opening: Story = {
  name: 'E12-video-opening',
  parameters: createEnrollmentStoryParameters(
    'E12-video-opening',
    `/enroll/${FIXTURE_PUBLIC_ID}/video`,
  ),
  args: { videoPhase: 'opening' },
};

export const Ready: Story = {
  name: 'E12-video-ready',
  parameters: createEnrollmentStoryParameters(
    'E12-video-ready',
    `/enroll/${FIXTURE_PUBLIC_ID}/video`,
  ),
  args: { videoPhase: 'ready' },
};

export const Recording: Story = {
  name: 'E12-video-recording',
  parameters: createEnrollmentStoryParameters(
    'E12-video-recording',
    `/enroll/${FIXTURE_PUBLIC_ID}/video`,
  ),
  args: { videoPhase: 'recording', recordingSeconds: 19 },
};

export const Review: Story = {
  name: 'E12-video-review',
  parameters: createEnrollmentStoryParameters(
    'E12-video-review',
    `/enroll/${FIXTURE_PUBLIC_ID}/video`,
  ),
  args: { videoPhase: 'review' },
};

export const ConfirmDialog: Story = {
  name: 'E12-video-confirm',
  parameters: createEnrollmentStoryParameters(
    'E12-video-confirm',
    `/enroll/${FIXTURE_PUBLIC_ID}/video`,
  ),
  args: { videoPhase: 'confirm' },
};

export const Sending: Story = {
  name: 'E12-video-sending',
  parameters: createEnrollmentStoryParameters(
    'E12-video-sending',
    `/enroll/${FIXTURE_PUBLIC_ID}/video`,
  ),
  args: { videoPhase: 'sending', uploadProgress: 0 },
};

export const Failed: Story = {
  name: 'E12-video-failed',
  parameters: createEnrollmentStoryParameters(
    'E12-video-failed',
    `/enroll/${FIXTURE_PUBLIC_ID}/video`,
  ),
  args: { videoPhase: 'failed', errorCode: 'Network' },
};

export const PermissionDenied: Story = {
  name: 'E12-video-permission-denied',
  parameters: createEnrollmentStoryParameters(
    'E12-video-permission-denied',
    `/enroll/${FIXTURE_PUBLIC_ID}/video`,
  ),
  args: { videoPhase: 'permission-denied' },
};

export const NoMicrophone: Story = {
  name: 'E12-video-no-microphone',
  parameters: createEnrollmentStoryParameters(
    'E12-video-no-microphone',
    `/enroll/${FIXTURE_PUBLIC_ID}/video`,
  ),
  args: { videoPhase: 'no-microphone' },
};
