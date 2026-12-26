import type { Meta, StoryObj } from '@storybook/nextjs';
import { ReferralScreen } from '../components/referral-screen';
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

interface ReferralStoryArgs {
  initialInput: string;
  touched: boolean;
  isPending: boolean;
  errorCode: EnrollmentErrorControl;
  frameWidth: FrameWidthOption;
}

const meta: Meta<ReferralStoryArgs> = {
  title: 'Enrollment/E08 Referral',
  args: {
    initialInput: '',
    touched: false,
    isPending: false,
    errorCode: 'none',
    frameWidth: 'auto',
  },
  argTypes: {
    initialInput: { control: 'text', description: 'کد معرف اختیاری' },
    touched: { control: 'boolean', description: 'نمایش خطای اعتبارسنجی کلاینت' },
    isPending: { control: 'boolean', description: 'حالت در حال ثبت اطلاعات' },
    errorCode: ERROR_CODE_ARG_TYPE,
    ...COMMON_BASE_ARG_TYPES,
  },
  render: (args) => (
    <EnrollmentFixtureFrame
      fixture={{
        id: 'E08-referral',
        draft: getFixtureDraft('E08-referral'),
        initialInput: args.initialInput,
        touched: args.touched,
        isPending: args.isPending,
        errorCode: toErrorCode(args.errorCode),
        scenario: errorCodeToScenario(args.errorCode),
      }}
      frameWidth={args.frameWidth}
    >
      {ReferralScreen}
    </EnrollmentFixtureFrame>
  ),
};

export default meta;
type Story = StoryObj<ReferralStoryArgs>;

export const Default: Story = {
  name: 'E08-referral',
  parameters: createEnrollmentStoryParameters('E08-referral', '/enroll/referral'),
};

export const Filled: Story = {
  name: 'E08-referral-filled',
  parameters: createEnrollmentStoryParameters('E08-referral-filled', '/enroll/referral'),
  args: { initialInput: FIXTURE_TEST_DATA.referralValid },
};

export const Saving: Story = {
  name: 'E08-referral-saving',
  parameters: createEnrollmentStoryParameters('E08-referral-saving', '/enroll/referral'),
  args: { initialInput: FIXTURE_TEST_DATA.referralValid, isPending: true },
};

export const UnknownCodeError: Story = {
  name: 'E08-referral-error',
  parameters: createEnrollmentStoryParameters('E08-referral-error', '/enroll/referral'),
  args: { initialInput: FIXTURE_TEST_DATA.referralUnknown, errorCode: 'ReferralUnknown' },
};

export const ValidationError: Story = {
  name: 'E08-referral-validation-error',
  parameters: createEnrollmentStoryParameters('E08-referral-validation-error', '/enroll/referral'),
  args: { initialInput: '', touched: true, errorCode: 'Unknown' },
};
