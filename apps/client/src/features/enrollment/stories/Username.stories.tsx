import type { Meta, StoryObj } from '@storybook/nextjs';
import { UsernameScreen } from '../components/username-screen';
import { FIXTURE_TEST_DATA } from '../dev/fixtures';
import { FIXTURE_PUBLIC_ID } from '../steps';
import {
  COMMON_BASE_ARG_TYPES,
  createEnrollmentStoryParameters,
  EnrollmentFixtureFrame,
  ERROR_CODE_ARG_TYPE,
  errorCodeToScenario,
  getFixtureDraft,
  toErrorCode,
  type EnrollmentErrorControl,
  type FrameWidthOption,
} from './enrollment-story-helpers';

interface UsernameStoryArgs {
  initialInput: string;
  touched: boolean;
  errorCode: EnrollmentErrorControl;
  frameWidth: FrameWidthOption;
}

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
        errorCode: toErrorCode(args.errorCode),
        scenario: errorCodeToScenario(args.errorCode),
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
  parameters: createEnrollmentStoryParameters(
    'E09-username',
    `/enroll/${FIXTURE_PUBLIC_ID}/username`,
  ),
};

export const Filled: Story = {
  name: 'E09-username-filled',
  parameters: createEnrollmentStoryParameters(
    'E09-username-filled',
    `/enroll/${FIXTURE_PUBLIC_ID}/username`,
  ),
  args: { initialInput: FIXTURE_TEST_DATA.usernameTaken },
};

export const Invalid: Story = {
  name: 'E09-username-invalid',
  parameters: createEnrollmentStoryParameters(
    'E09-username-invalid',
    `/enroll/${FIXTURE_PUBLIC_ID}/username`,
  ),
  args: { initialInput: FIXTURE_TEST_DATA.usernameInvalid },
};

export const TakenError: Story = {
  name: 'E09-username-taken',
  parameters: createEnrollmentStoryParameters(
    'E09-username-taken',
    `/enroll/${FIXTURE_PUBLIC_ID}/username`,
  ),
  args: { initialInput: FIXTURE_TEST_DATA.usernameTaken, errorCode: 'UsernameTaken' },
};
