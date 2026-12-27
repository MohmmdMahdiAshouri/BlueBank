import type { Meta, StoryObj } from '@storybook/nextjs';
import type { EnrollmentScenario } from '../api/types';
import { StatusScreen } from '../components/status-screen';
import { FIXTURE_PUBLIC_ID } from '../steps';
import { FIXTURE_TEST_DATA, type StatusFixturePhase } from '../dev/fixtures';
import {
  COMMON_BASE_ARG_TYPES,
  createEnrollmentStoryParameters,
  EnrollmentFixtureFrame,
  ERROR_CODE_ARG_TYPE,
  getFixtureDraft,
  STATUS_PHASE_OPTIONS,
  toErrorCode,
  type EnrollmentErrorControl,
  type FrameWidthOption,
} from './enrollment-story-helpers';

interface StatusStoryArgs {
  statusPhase: StatusFixturePhase;
  phone: string;
  username: string;
  rejectionReason: string;
  errorCode: EnrollmentErrorControl;
  frameWidth: FrameWidthOption;
}

function statusPhaseToScenario(phase: StatusFixturePhase): EnrollmentScenario {
  switch (phase) {
    case 'pending':
      return 'status-pending';
    case 'approved':
      return 'status-approved';
    case 'rejected':
      return 'status-rejected';
    case 'error':
      return 'status-error';
    case 'loading':
      return 'default';
  }
}

const meta: Meta<StatusStoryArgs> = {
  title: 'Enrollment/E13 Status',
  args: {
    statusPhase: 'pending',
    phone: FIXTURE_TEST_DATA.phone,
    username: FIXTURE_TEST_DATA.usernameTaken,
    rejectionReason: 'چهره در ویدیو به‌وضوح دیده نمی‌شود.',
    errorCode: 'none',
    frameWidth: 'auto',
  },
  argTypes: {
    statusPhase: {
      control: { type: 'select' },
      options: [...STATUS_PHASE_OPTIONS],
      description: 'وضعیت بررسی پرونده ثبت‌نام',
    },
    phone: { control: 'text', description: 'شماره موبایل نمایش‌داده‌شده به‌صورت ماسک‌شده' },
    username: { control: 'text', description: 'نام کاربری کاربر' },
    rejectionReason: { control: 'text', description: 'دلیل رد شدن در حالت rejected' },
    errorCode: ERROR_CODE_ARG_TYPE,
    ...COMMON_BASE_ARG_TYPES,
  },
  render: (args) => (
    <EnrollmentFixtureFrame
      fixture={{
        id: `E13-status-${args.statusPhase}`,
        draft: {
          ...getFixtureDraft('E13-status-pending'),
          phone: args.phone,
          username: args.username,
          rejectionReason: args.rejectionReason,
          applicationStatus:
            args.statusPhase === 'loading' || args.statusPhase === 'error'
              ? 'pending'
              : args.statusPhase,
        },
        statusPhase: args.statusPhase,
        scenario: statusPhaseToScenario(args.statusPhase),
        errorCode: toErrorCode(args.errorCode),
      }}
      frameWidth={args.frameWidth}
    >
      {StatusScreen}
    </EnrollmentFixtureFrame>
  ),
};

export default meta;
type Story = StoryObj<StatusStoryArgs>;

export const Loading: Story = {
  name: 'E13-status-loading',
  parameters: createEnrollmentStoryParameters(
    'E13-status-loading',
    `/enroll/${FIXTURE_PUBLIC_ID}/status`,
  ),
  args: { statusPhase: 'loading' },
};

export const Pending: Story = {
  name: 'E13-status-pending',
  parameters: createEnrollmentStoryParameters(
    'E13-status-pending',
    `/enroll/${FIXTURE_PUBLIC_ID}/status`,
  ),
  args: { statusPhase: 'pending' },
};

export const Approved: Story = {
  name: 'E13-status-approved',
  parameters: createEnrollmentStoryParameters(
    'E13-status-approved',
    `/enroll/${FIXTURE_PUBLIC_ID}/status`,
  ),
  args: { statusPhase: 'approved' },
};

export const Rejected: Story = {
  name: 'E13-status-rejected',
  parameters: createEnrollmentStoryParameters(
    'E13-status-rejected',
    `/enroll/${FIXTURE_PUBLIC_ID}/status`,
  ),
  args: { statusPhase: 'rejected' },
};

export const ErrorDialog: Story = {
  name: 'E13-status-error',
  parameters: createEnrollmentStoryParameters(
    'E13-status-error',
    `/enroll/${FIXTURE_PUBLIC_ID}/status`,
  ),
  args: { statusPhase: 'error', errorCode: 'Network' },
};
