import type { Meta, StoryObj } from '@storybook/nextjs';
import { PasswordScreen } from '../components/password-screen';
import { FIXTURE_PUBLIC_ID } from '../steps';
import { FIXTURE_TEST_DATA } from '../dev/fixtures';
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

interface PasswordStoryArgs {
  initialInput: string;
  passwordRevealed: boolean;
  errorCode: EnrollmentErrorControl;
  frameWidth: FrameWidthOption;
}

const meta: Meta<PasswordStoryArgs> = {
  title: 'Enrollment/E10 Password',
  args: {
    initialInput: '',
    passwordRevealed: false,
    errorCode: 'none',
    frameWidth: 'auto',
  },
  argTypes: {
    initialInput: { control: 'text', description: 'رمز عبور اولیه برای سنجش قوانین' },
    passwordRevealed: { control: 'boolean', description: 'نمایش متن رمز عبور' },
    errorCode: ERROR_CODE_ARG_TYPE,
    ...COMMON_BASE_ARG_TYPES,
  },
  render: (args) => (
    <EnrollmentFixtureFrame
      fixture={{
        id: 'E10-password',
        draft: getFixtureDraft('E10-password'),
        initialInput: args.initialInput,
        passwordRevealed: args.passwordRevealed,
        errorCode: toErrorCode(args.errorCode),
        scenario: errorCodeToScenario(args.errorCode),
      }}
      frameWidth={args.frameWidth}
    >
      {PasswordScreen}
    </EnrollmentFixtureFrame>
  ),
};

export default meta;
type Story = StoryObj<PasswordStoryArgs>;

export const Default: Story = {
  name: 'E10-password',
  parameters: createEnrollmentStoryParameters(
    'E10-password',
    `/enroll/${FIXTURE_PUBLIC_ID}/password`,
  ),
};

export const PartialRules: Story = {
  name: 'E10-password-partial',
  parameters: createEnrollmentStoryParameters(
    'E10-password-partial',
    `/enroll/${FIXTURE_PUBLIC_ID}/password`,
  ),
  args: { initialInput: FIXTURE_TEST_DATA.passwordPartial },
};

export const Valid: Story = {
  name: 'E10-password-valid',
  parameters: createEnrollmentStoryParameters(
    'E10-password-valid',
    `/enroll/${FIXTURE_PUBLIC_ID}/password`,
  ),
  args: { initialInput: FIXTURE_TEST_DATA.passwordValid },
};

export const Revealed: Story = {
  name: 'E10-password-revealed',
  parameters: createEnrollmentStoryParameters(
    'E10-password-revealed',
    `/enroll/${FIXTURE_PUBLIC_ID}/password`,
  ),
  args: { initialInput: FIXTURE_TEST_DATA.passwordValid, passwordRevealed: true },
};

export const ServerError: Story = {
  name: 'E10-password-error',
  parameters: createEnrollmentStoryParameters(
    'E10-password-error',
    `/enroll/${FIXTURE_PUBLIC_ID}/password`,
  ),
  args: { initialInput: FIXTURE_TEST_DATA.passwordValid, errorCode: 'UsernameTaken' },
};
