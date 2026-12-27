import type { Meta, StoryObj } from '@storybook/nextjs';
import { JobScreen } from '../components/job-screen';
import { FIXTURE_TEST_DATA } from '../dev/fixtures';
import { FIXTURE_PUBLIC_ID } from '../steps';
import {
  COMMON_BASE_ARG_TYPES,
  createEnrollmentStoryParameters,
  EnrollmentFixtureFrame,
  ERROR_CODE_ARG_TYPE,
  getFixtureDraft,
  OCCUPATION_CODE_OPTIONS,
  toApiErrorCode,
  type EnrollmentErrorControl,
  type FrameWidthOption,
} from './enrollment-story-helpers';

interface JobStoryArgs {
  jobSearch: string;
  occupationCode: string;
  focus: boolean;
  errorCode: EnrollmentErrorControl;
  frameWidth: FrameWidthOption;
}

const JOB_ROUTE = `/enroll/${FIXTURE_PUBLIC_ID}/job`;

const meta: Meta<JobStoryArgs> = {
  title: 'Enrollment/E11 Job',
  args: {
    jobSearch: '',
    occupationCode: '',
    focus: false,
    errorCode: 'none',
    frameWidth: 'auto',
  },
  argTypes: {
    jobSearch: { control: 'text', description: 'عبارت جستجوی شغل' },
    occupationCode: {
      control: { type: 'select' },
      options: [...OCCUPATION_CODE_OPTIONS],
      description: 'کد شغل انتخاب‌شده',
    },
    focus: { control: 'boolean', description: 'فوکوس خودکار روی فیلد جستجو' },
    errorCode: ERROR_CODE_ARG_TYPE,
    ...COMMON_BASE_ARG_TYPES,
  },
  render: (args) => (
    <EnrollmentFixtureFrame
      fixture={{
        id: args.errorCode !== 'none' ? 'E11-job-error' : 'E11-job',
        draft: getFixtureDraft('E11-job'),
        occupationCode: args.occupationCode,
        jobSearch: args.jobSearch,
        focus: args.focus,
        apiErrorCode: toApiErrorCode(args.errorCode),
      }}
      frameWidth={args.frameWidth}
    >
      {JobScreen}
    </EnrollmentFixtureFrame>
  ),
};

export default meta;
type Story = StoryObj<JobStoryArgs>;

export const Default: Story = {
  name: 'E11-job',
  parameters: createEnrollmentStoryParameters('E11-job', JOB_ROUTE),
};

export const SearchResults: Story = {
  name: 'E11-job-search',
  parameters: createEnrollmentStoryParameters('E11-job-search', JOB_ROUTE),
  args: { jobSearch: FIXTURE_TEST_DATA.jobSearchTerm, focus: true },
};

export const SearchEmpty: Story = {
  name: 'E11-job-search-empty',
  parameters: createEnrollmentStoryParameters('E11-job-search-empty', JOB_ROUTE),
  args: { jobSearch: FIXTURE_TEST_DATA.jobSearchEmpty, focus: true },
};

export const Selected: Story = {
  name: 'E11-job-selected',
  parameters: createEnrollmentStoryParameters('E11-job-selected', JOB_ROUTE),
  args: { occupationCode: FIXTURE_TEST_DATA.selectedOccupationCode },
};

export const ServerError: Story = {
  name: 'E11-job-error',
  parameters: createEnrollmentStoryParameters('E11-job-error', JOB_ROUTE),
  args: { occupationCode: FIXTURE_TEST_DATA.selectedOccupationCode, errorCode: 'NETWORK' },
};
