import type { Meta, StoryObj } from '@storybook/nextjs';
import { StatusScreen } from '../components/status-screen';
import { type StatusFixturePhase } from '../dev/fixtures';
import { FIXTURE_PUBLIC_ID } from '../steps';
import {
  COMMON_BASE_ARG_TYPES,
  createEnrollmentStoryParameters,
  EnrollmentFixtureFrame,
  ERROR_CODE_ARG_TYPE,
  getFixtureDraft,
  STATUS_PHASE_OPTIONS,
  toApiErrorCode,
  type EnrollmentErrorControl,
  type FrameWidthOption,
} from './enrollment-story-helpers';

interface StatusStoryArgs {
  statusPhase: StatusFixturePhase;
  errorCode: EnrollmentErrorControl;
  frameWidth: FrameWidthOption;
}

const STATUS_ROUTE = `/enroll/${FIXTURE_PUBLIC_ID}/status`;

const meta: Meta<StatusStoryArgs> = {
  title: 'Enrollment/E13 Status',
  args: {
    statusPhase: 'PENDING_REVIEW',
    errorCode: 'none',
    frameWidth: 'auto',
  },
  argTypes: {
    statusPhase: {
      control: { type: 'select' },
      options: [...STATUS_PHASE_OPTIONS],
      description: 'وضعیت بررسی پرونده ثبت‌نام',
    },
    errorCode: ERROR_CODE_ARG_TYPE,
    ...COMMON_BASE_ARG_TYPES,
  },
  render: (args) => (
    <EnrollmentFixtureFrame
      fixture={{
        id: `E13-status-${args.statusPhase}`,
        draft: getFixtureDraft('E13-status-pending'),
        statusPhase: args.statusPhase,
        apiErrorCode: toApiErrorCode(args.errorCode),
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
  parameters: createEnrollmentStoryParameters('E13-status-loading', STATUS_ROUTE),
  args: { statusPhase: 'loading' },
};

export const Pending: Story = {
  name: 'E13-status-pending',
  parameters: createEnrollmentStoryParameters('E13-status-pending', STATUS_ROUTE),
  args: { statusPhase: 'PENDING_REVIEW' },
};

export const Approved: Story = {
  name: 'E13-status-approved',
  parameters: createEnrollmentStoryParameters('E13-status-approved', STATUS_ROUTE),
  args: { statusPhase: 'APPROVED' },
};

export const Rejected: Story = {
  name: 'E13-status-rejected',
  parameters: createEnrollmentStoryParameters('E13-status-rejected', STATUS_ROUTE),
  args: { statusPhase: 'REJECTED' },
};

export const ErrorDialog: Story = {
  name: 'E13-status-error',
  parameters: createEnrollmentStoryParameters('E13-status-error', STATUS_ROUTE),
  args: { statusPhase: 'error', errorCode: 'NETWORK' },
};
