import type { Meta, StoryObj } from '@storybook/nextjs';
import { OverviewScreen } from '../components/overview-screen';
import {
  COMMON_BASE_ARG_TYPES,
  createEnrollmentStoryParameters,
  EnrollmentFixtureFrame,
  type FrameWidthOption,
} from './enrollment-story-helpers';

interface OverviewStoryArgs {
  acceptedTerms: boolean;
  frameWidth: FrameWidthOption;
}

const meta: Meta<OverviewStoryArgs> = {
  title: 'Enrollment/E02 Overview',
  args: {
    acceptedTerms: false,
    frameWidth: 'auto',
  },
  argTypes: {
    acceptedTerms: { control: 'boolean', description: 'وضعیت کلید پذیرش قوانین و شرایط' },
    ...COMMON_BASE_ARG_TYPES,
  },
  render: (args) => (
    <EnrollmentFixtureFrame
      fixture={{
        id: 'E02-overview',
        draft: { acceptedTerms: args.acceptedTerms },
      }}
      frameWidth={args.frameWidth}
    >
      {OverviewScreen}
    </EnrollmentFixtureFrame>
  ),
};

export default meta;
type Story = StoryObj<OverviewStoryArgs>;

export const Default: Story = {
  name: 'E02-overview',
  parameters: createEnrollmentStoryParameters('E02-overview', '/enroll/overview'),
  args: { acceptedTerms: false },
};

export const Accepted: Story = {
  name: 'E02-overview-accepted',
  parameters: createEnrollmentStoryParameters('E02-overview-accepted', '/enroll/overview'),
  args: { acceptedTerms: true },
};
