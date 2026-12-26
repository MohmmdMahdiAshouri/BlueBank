import type { Meta, StoryObj } from '@storybook/nextjs';
import { WelcomeScreen } from '../components/welcome-screen';
import {
  COMMON_BASE_ARG_TYPES,
  createEnrollmentStoryParameters,
  EnrollmentFixtureFrame,
  type FrameWidthOption,
} from './enrollment-story-helpers';

interface WelcomeStoryArgs {
  frameWidth: FrameWidthOption;
}

const meta: Meta<WelcomeStoryArgs> = {
  title: 'Enrollment/E01 Welcome',
  args: {
    frameWidth: 'auto',
  },
  argTypes: {
    ...COMMON_BASE_ARG_TYPES,
  },
  render: (args) => (
    <EnrollmentFixtureFrame
      fixture={{ id: 'E01-welcome' }}
      frameWidth={args.frameWidth}
      withLayout={false}
    >
      {WelcomeScreen}
    </EnrollmentFixtureFrame>
  ),
};

export default meta;
type Story = StoryObj<WelcomeStoryArgs>;

export const Default: Story = {
  name: 'E01-welcome',
  parameters: createEnrollmentStoryParameters('E01-welcome', '/'),
};
