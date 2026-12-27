import type { Meta, StoryObj } from '@storybook/nextjs';
import { FullNameScreen } from '../components/full-name-screen';
import { FIXTURE_TEST_DATA } from '../dev/fixtures';
import { FIXTURE_PUBLIC_ID } from '../steps';
import {
  COMMON_BASE_ARG_TYPES,
  createEnrollmentStoryParameters,
  EnrollmentFixtureFrame,
  getFixtureDraft,
  type FrameWidthOption,
} from './enrollment-story-helpers';

interface FullNameStoryArgs {
  firstName: string;
  lastName: string;
  touched: boolean;
  frameWidth: FrameWidthOption;
}

const FULL_NAME_ROUTE = `/enroll/${FIXTURE_PUBLIC_ID}/full-name`;

const meta: Meta<FullNameStoryArgs> = {
  title: 'Enrollment/E06 Full Name',
  args: {
    firstName: '',
    lastName: '',
    touched: false,
    frameWidth: 'auto',
  },
  argTypes: {
    firstName: { control: 'text', description: 'نام اولیه' },
    lastName: { control: 'text', description: 'نام خانوادگی اولیه' },
    touched: { control: 'boolean', description: 'نمایش خطای اعتبارسنجی کلاینت' },
    ...COMMON_BASE_ARG_TYPES,
  },
  render: (args) => (
    <EnrollmentFixtureFrame
      fixture={{
        id: 'E06-full-name',
        draft: getFixtureDraft('E06-full-name'),
        firstName: args.firstName,
        lastName: args.lastName,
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
  parameters: createEnrollmentStoryParameters('E06-full-name', FULL_NAME_ROUTE),
};

export const Filled: Story = {
  name: 'E06-full-name-filled',
  parameters: createEnrollmentStoryParameters('E06-full-name-filled', FULL_NAME_ROUTE),
  args: {
    firstName: FIXTURE_TEST_DATA.firstName,
    lastName: FIXTURE_TEST_DATA.lastName,
  },
};
