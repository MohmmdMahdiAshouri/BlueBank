import type { Meta, StoryObj } from '@storybook/nextjs';
import { FullNameScreen } from '../components/full-name-screen';
import { FIXTURE_TEST_DATA } from '../dev/fixtures';
import {
  COMMON_BASE_ARG_TYPES,
  createEnrollmentStoryParameters,
  EnrollmentFixtureFrame,
  getFixtureDraft,
  type FrameWidthOption,
} from './enrollment-story-helpers';

interface FullNameStoryArgs {
  initialInput: string;
  touched: boolean;
  frameWidth: FrameWidthOption;
}

const meta: Meta<FullNameStoryArgs> = {
  title: 'Enrollment/E06 Full Name',
  args: {
    initialInput: '',
    touched: false,
    frameWidth: 'auto',
  },
  argTypes: {
    initialInput: { control: 'text', description: 'نام و نام خانوادگی اولیه' },
    touched: { control: 'boolean', description: 'نمایش خطای اعتبارسنجی کلاینت' },
    ...COMMON_BASE_ARG_TYPES,
  },
  render: (args) => (
    <EnrollmentFixtureFrame
      fixture={{
        id: 'E06-full-name',
        draft: getFixtureDraft('E06-full-name'),
        initialInput: args.initialInput,
        touched: args.touched,
      }}
      frameWidth={args.frameWidth}
    >
      {FullNameScreen}
    </EnrollmentFixtureFrame>
  ),
};

export default meta;
type Story = StoryObj<FullNameStoryArgs>;

export const Default: Story = {
  name: 'E06-full-name',
  parameters: createEnrollmentStoryParameters('E06-full-name', '/enroll/full-name'),
};

export const Filled: Story = {
  name: 'E06-full-name-filled',
  parameters: createEnrollmentStoryParameters('E06-full-name-filled', '/enroll/full-name'),
  args: { initialInput: FIXTURE_TEST_DATA.fullName },
};
