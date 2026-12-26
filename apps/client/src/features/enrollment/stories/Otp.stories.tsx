import type { Meta, StoryObj } from '@storybook/nextjs';
import { OtpScreen } from '../components/otp-screen';
import { FIXTURE_TEST_DATA } from '../dev/fixtures';
import {
  COMMON_BASE_ARG_TYPES,
  createEnrollmentStoryParameters,
  EnrollmentFixtureFrame,
  ERROR_CODE_ARG_TYPE,
  errorCodeToScenario,
  toErrorCode,
  type EnrollmentErrorControl,
  type FrameWidthOption,
} from './enrollment-story-helpers';

interface OtpStoryArgs {
  phone: string;
  initialInput: string;
  isPending: boolean;
  errorCode: EnrollmentErrorControl;
  frameWidth: FrameWidthOption;
}

const meta: Meta<OtpStoryArgs> = {
  title: 'Enrollment/E04 OTP',
  args: {
    phone: FIXTURE_TEST_DATA.phone,
    initialInput: '',
    isPending: false,
    errorCode: 'none',
    frameWidth: 'auto',
  },
  argTypes: {
    phone: { control: 'text', description: 'شماره موبایل نمایش‌داده‌شده در عنوان' },
    initialInput: { control: 'text', description: 'کد تایید واردشده (حداکثر ۶ رقم)' },
    isPending: { control: 'boolean', description: 'حالت در حال بررسی کد' },
    errorCode: ERROR_CODE_ARG_TYPE,
    ...COMMON_BASE_ARG_TYPES,
  },
  render: (args) => (
    <EnrollmentFixtureFrame
      fixture={{
        id: 'E04-otp',
        draft: { acceptedTerms: true, phone: args.phone, phoneVerified: false },
        initialInput: args.initialInput,
        isPending: args.isPending,
        errorCode: toErrorCode(args.errorCode),
        scenario: errorCodeToScenario(args.errorCode),
      }}
      frameWidth={args.frameWidth}
    >
      {OtpScreen}
    </EnrollmentFixtureFrame>
  ),
};

export default meta;
type Story = StoryObj<OtpStoryArgs>;

export const Default: Story = {
  name: 'E04-otp',
  parameters: createEnrollmentStoryParameters('E04-otp', '/enroll/otp'),
};

export const Partial: Story = {
  name: 'E04-otp-partial',
  parameters: createEnrollmentStoryParameters('E04-otp-partial', '/enroll/otp'),
  args: { initialInput: FIXTURE_TEST_DATA.otpPartial },
};

export const Verifying: Story = {
  name: 'E04-otp-verifying',
  parameters: createEnrollmentStoryParameters('E04-otp-verifying', '/enroll/otp'),
  args: { initialInput: FIXTURE_TEST_DATA.otpCode, isPending: true },
};

export const InvalidCodeError: Story = {
  name: 'E04-otp-error',
  parameters: createEnrollmentStoryParameters('E04-otp-error', '/enroll/otp'),
  args: { initialInput: FIXTURE_TEST_DATA.otpCode, errorCode: 'InvalidCode' },
};

export const NetworkError: Story = {
  name: 'E04-otp-network-error',
  parameters: createEnrollmentStoryParameters('E04-otp-network-error', '/enroll/otp'),
  args: { initialInput: FIXTURE_TEST_DATA.otpCode, errorCode: 'Network' },
};

export const RateLimited: Story = {
  name: 'E04-otp-rate-limited',
  parameters: createEnrollmentStoryParameters('E04-otp-rate-limited', '/enroll/otp'),
  args: { initialInput: FIXTURE_TEST_DATA.otpCode, errorCode: 'RateLimited' },
};
