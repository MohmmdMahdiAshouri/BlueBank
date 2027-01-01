import type { Meta, StoryObj } from '@storybook/nextjs';
import { BirthDateScreen } from '../components/birth-date-screen';
import { FIXTURE_TEST_DATA, PINNED_FIXTURE_DATE } from '../dev/fixtures';
import { FIXTURE_PUBLIC_ID } from '../steps';
import {
  COMMON_BASE_ARG_TYPES,
  createEnrollmentStoryParameters,
  EnrollmentFixtureFrame,
  getFixtureDraft,
  type FrameWidthOption,
} from './enrollment-story-helpers';

interface BirthDateStoryArgs {
  birthDate: string;
  frameWidth: FrameWidthOption;
}

const meta: Meta<BirthDateStoryArgs> = {
  title: 'Enrollment/E07 Birth Date',
  args: {
    birthDate: FIXTURE_TEST_DATA.birthDate,
    frameWidth: 'auto',
  },
  argTypes: {
    birthDate: { control: 'text', description: 'تاریخ تولد شمسی (YYYY/MM/DD)' },
    ...COMMON_BASE_ARG_TYPES,
  },
  render: (args) => (
    <EnrollmentFixtureFrame
      fixture={{
        id: 'E07-birth-date',
        draft: getFixtureDraft('E07-birth-date'),
        birthDate: args.birthDate,
        referenceDate: PINNED_FIXTURE_DATE,
      }}
      frameWidth={args.frameWidth}
    >
      {BirthDateScreen}
    </EnrollmentFixtureFrame>
  ),
};

export default meta;
type Story = StoryObj<BirthDateStoryArgs>;

export const Default: Story = {
  name: 'E07-birth-date',
  parameters: createEnrollmentStoryParameters(
    'E07-birth-date',
    `/enroll/${FIXTURE_PUBLIC_ID}/birth-date`,
  ),
};
