import type { Meta, StoryObj } from '@storybook/nextjs';
import { PhoneScreen } from '../components/phone-screen';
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

interface PhoneStoryArgs {
  initialInput: string;
  touched: boolean;
  focus: boolean;
  errorCode: EnrollmentErrorControl;
  supportSheetOpen: boolean;
  frameWidth: FrameWidthOption;
}

const meta: Meta<PhoneStoryArgs> = {
  title: 'Enrollment/E03 Phone',
  args: {
    initialInput: '',
    touched: false,
    focus: false,
    errorCode: 'none',
    supportSheetOpen: false,
    frameWidth: 'auto',
  },
  argTypes: {
    initialInput: { control: 'text', description: 'شماره تلفن همراه اولیه' },
    touched: { control: 'boolean', description: 'نمایش خطای اعتبارسنجی کلاینت' },
    focus: { control: 'boolean', description: 'فوکوس خودکار روی ورودی' },
    errorCode: ERROR_CODE_ARG_TYPE,
    supportSheetOpen: { control: 'boolean', description: 'باز بودن باتم‌شیت پشتیبانی' },
    ...COMMON_BASE_ARG_TYPES,
  },
  render: (args) => (
    <EnrollmentFixtureFrame
      fixture={{
        id: 'E03-phone',
        draft: { acceptedTerms: true },
        initialInput: args.initialInput,
        touched: args.touched,
        focus: args.focus,
        errorCode: toErrorCode(args.errorCode),
        scenario: errorCodeToScenario(args.errorCode),
        supportSheetOpen: args.supportSheetOpen,
      }}
      frameWidth={args.frameWidth}
    >
      {PhoneScreen}
    </EnrollmentFixtureFrame>
  ),
};

export default meta;
type Story = StoryObj<PhoneStoryArgs>;

export const Default: Story = {
  name: 'E03-phone',
  parameters: createEnrollmentStoryParameters('E03-phone', '/enroll/phone'),
};

export const Focused: Story = {
  name: 'E03-phone-focus',
  parameters: createEnrollmentStoryParameters('E03-phone-focus', '/enroll/phone'),
  args: { focus: true },
};

export const Filled: Story = {
  name: 'E03-phone-filled',
  parameters: createEnrollmentStoryParameters('E03-phone-filled', '/enroll/phone'),
  args: { initialInput: FIXTURE_TEST_DATA.phone },
};

export const ValidationError: Story = {
  name: 'E03-phone-error',
  parameters: createEnrollmentStoryParameters('E03-phone-error', '/enroll/phone'),
  args: { initialInput: FIXTURE_TEST_DATA.invalidPhone, touched: true },
};

export const RateLimited: Story = {
  name: 'E03-phone-rate-limited',
  parameters: createEnrollmentStoryParameters('E03-phone-rate-limited', '/enroll/phone'),
  args: { initialInput: FIXTURE_TEST_DATA.phone, errorCode: 'RateLimited' },
};

export const SupportSheetOpen: Story = {
  name: 'E03-phone-support-sheet',
  parameters: createEnrollmentStoryParameters('E03-phone-support-sheet', '/enroll/phone'),
  args: { supportSheetOpen: true },
};
