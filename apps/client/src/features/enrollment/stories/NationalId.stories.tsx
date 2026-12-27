import type { Meta, StoryObj } from '@storybook/nextjs';
import { NationalIdScreen } from '../components/national-id-screen';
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

interface NationalIdStoryArgs {
  initialInput: string;
  touched: boolean;
  errorCode: EnrollmentErrorControl;
  frameWidth: FrameWidthOption;
}

const meta: Meta<NationalIdStoryArgs> = {
  title: 'Enrollment/E05 National ID',
  args: {
    initialInput: '',
    touched: false,
    errorCode: 'none',
    frameWidth: 'auto',
  },
  argTypes: {
    initialInput: { control: 'text', description: 'کد ملی اولیه' },
    touched: { control: 'boolean', description: 'نمایش خطای اعتبارسنجی کلاینت' },
    errorCode: ERROR_CODE_ARG_TYPE,
    ...COMMON_BASE_ARG_TYPES,
  },
  render: (args) => (
    <EnrollmentFixtureFrame
      fixture={{
        id: 'E05-national-id',
        draft: getFixtureDraft('E05-national-id'),
        initialInput: args.initialInput,
        touched: args.touched,
        apiErrorCode: toApiErrorCode(args.errorCode),
      }}
      frameWidth={args.frameWidth}
    >
      {NationalIdScreen}
    </EnrollmentFixtureFrame>
  ),
};

export default meta;
type Story = StoryObj<NationalIdStoryArgs>;

export const Default: Story = {
  name: 'E05-national-id',
  parameters: createEnrollmentStoryParameters(
    'E05-national-id',
    `/enroll/${FIXTURE_PUBLIC_ID}/national-id`,
  ),
};

export const Filled: Story = {
  name: 'E05-national-id-filled',
  parameters: createEnrollmentStoryParameters(
    'E05-national-id-filled',
    `/enroll/${FIXTURE_PUBLIC_ID}/national-id`,
  ),
  args: { initialInput: FIXTURE_TEST_DATA.nationalId },
};

export const ValidationError: Story = {
  name: 'E05-national-id-error',
  parameters: createEnrollmentStoryParameters(
    'E05-national-id-error',
    `/enroll/${FIXTURE_PUBLIC_ID}/national-id`,
  ),
  args: { initialInput: FIXTURE_TEST_DATA.invalidNationalId, touched: true },
};
