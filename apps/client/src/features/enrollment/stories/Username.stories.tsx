import type { Meta, StoryObj } from '@storybook/nextjs';
import { UsernameScreen } from '../components/username-screen';
import { FIXTURE_TEST_DATA } from '../dev/fixtures';
import { FIXTURE_PUBLIC_ID } from '../steps';
import {
  COMMON_BASE_ARG_TYPES,
  createEnrollmentStoryParameters,
  EnrollmentFixtureFrame,
  ERROR_CODE_ARG_TYPE,
  getFixtureDraft,
  toApiErrorCode,
  type EnrollmentErrorControl,
  type FrameWidthOption,
} from './enrollment-story-helpers';

interface UsernameStoryArgs {
  initialInput: string;
  touched: boolean;
  errorCode: EnrollmentErrorControl;
  frameWidth: FrameWidthOption;
}

const USERNAME_ROUTE = `/enroll/${FIXTURE_PUBLIC_ID}/username`;

const meta: Meta<UsernameStoryArgs> = {
  title: 'Enrollment/E09 Username',
  args: {
    initialInput: '',
    touched: false,
    errorCode: 'none',
    frameWidth: 'auto',
  },
  argTypes: {
    initialInput: { control: 'text', description: 'نام کاربری دلخواه' },
    touched: { control: 'boolean', description: 'نمایش خطای اعتبارسنجی کلاینت' },
    errorCode: ERROR_CODE_ARG_TYPE,
    ...COMMON_BASE_ARG_TYPES,
  },
  render: (args) => (
    <EnrollmentFixtureFrame
      fixture={{
        id: 'E09-username',
        draft: getFixtureDraft('E09-username'),
        initialInput: args.initialInput,
        touched: args.touched,
        apiErrorCode: toApiErrorCode(args.errorCode),
      }}
      frameWidth={args.frameWidth}
    >
      {UsernameScreen}
    </EnrollmentFixtureFrame>
  ),
};

export default meta;
type Story = StoryObj<UsernameStoryArgs>;

export const Default: Story = {
  name: 'E09-username',
  parameters: createEnrollmentStoryParameters('E09-username', USERNAME_ROUTE),
};

export const Filled: Story = {
  name: 'E09-username-filled',
  parameters: createEnrollmentStoryParameters('E09-username-filled', USERNAME_ROUTE),
  args: { initialInput: FIXTURE_TEST_DATA.usernameTaken },
};

export const Invalid: Story = {
  name: 'E09-username-invalid',
  parameters: createEnrollmentStoryParameters('E09-username-invalid', USERNAME_ROUTE),
  args: { initialInput: FIXTURE_TEST_DATA.usernameInvalid, touched: true },
};

export const TakenError: Story = {
  name: 'E09-username-taken',
  parameters: createEnrollmentStoryParameters('E09-username-taken', USERNAME_ROUTE),
  args: { initialInput: FIXTURE_TEST_DATA.usernameTaken, errorCode: 'USERNAME_TAKEN' },
};
