import type { Meta, StoryObj } from '@storybook/nextjs';
import { VideoScreen } from '../components/video-screen';
import { FIXTURE_TEST_DATA, type VideoFixturePhase } from '../dev/fixtures';
import { FIXTURE_PUBLIC_ID } from '../steps';
import {
  COMMON_BASE_ARG_TYPES,
  createEnrollmentStoryParameters,
  EnrollmentFixtureFrame,
  ERROR_CODE_ARG_TYPE,
  getFixtureDraft,
  toApiErrorCode,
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

const VIDEO_ROUTE = `/enroll/${FIXTURE_PUBLIC_ID}/video`;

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
        apiErrorCode: toApiErrorCode(args.errorCode),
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
  parameters: createEnrollmentStoryParameters('E12-video-opening', VIDEO_ROUTE),
  args: { videoPhase: 'opening' },
};

export const Ready: Story = {
  name: 'E12-video-ready',
  parameters: createEnrollmentStoryParameters('E12-video-ready', VIDEO_ROUTE),
  args: { videoPhase: 'ready' },
};

export const Recording: Story = {
  name: 'E12-video-recording',
  parameters: createEnrollmentStoryParameters('E12-video-recording', VIDEO_ROUTE),
  args: { videoPhase: 'recording', recordingSeconds: 19 },
};

export const Review: Story = {
  name: 'E12-video-review',
  parameters: createEnrollmentStoryParameters('E12-video-review', VIDEO_ROUTE),
  args: { videoPhase: 'review' },
};

export const ConfirmDialog: Story = {
  name: 'E12-video-confirm',
  parameters: createEnrollmentStoryParameters('E12-video-confirm', VIDEO_ROUTE),
  args: { videoPhase: 'confirm' },
};

export const Sending: Story = {
  name: 'E12-video-sending',
  parameters: createEnrollmentStoryParameters('E12-video-sending', VIDEO_ROUTE),
  args: { videoPhase: 'sending', uploadProgress: 45 },
};

export const Failed: Story = {
  name: 'E12-video-failed',
  parameters: createEnrollmentStoryParameters('E12-video-failed', VIDEO_ROUTE),
  args: { videoPhase: 'failed', errorCode: 'NETWORK' },
};

export const PermissionDenied: Story = {
  name: 'E12-video-permission-denied',
  parameters: createEnrollmentStoryParameters('E12-video-permission-denied', VIDEO_ROUTE),
  args: { videoPhase: 'permission-denied' },
};

export const NoMicrophone: Story = {
  name: 'E12-video-no-microphone',
  parameters: createEnrollmentStoryParameters('E12-video-no-microphone', VIDEO_ROUTE),
  args: { videoPhase: 'no-microphone' },
};
