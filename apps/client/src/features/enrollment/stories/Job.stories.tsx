import type { Meta, StoryObj } from '@storybook/nextjs';
import { JobScreen } from '../components/job-screen';
import { FIXTURE_PUBLIC_ID } from '../steps';
import { FIXTURE_TEST_DATA } from '../dev/fixtures';
import {
  COMMON_BASE_ARG_TYPES,
  createEnrollmentStoryParameters,
  EnrollmentFixtureFrame,
  ERROR_CODE_ARG_TYPE,
  errorCodeToScenario,
  findJobTitle,
  getFixtureDraft,
  JOB_ID_OPTIONS,
  toErrorCode,
  type EnrollmentErrorControl,
  type FrameWidthOption,
} from './enrollment-story-helpers';

interface JobStoryArgs {
  jobSearch: string;
  jobId: string;
  focus: boolean;
  errorCode: EnrollmentErrorControl;
  frameWidth: FrameWidthOption;
}

const meta: Meta<JobStoryArgs> = {
  title: 'Enrollment/E11 Job',
  args: {
    jobSearch: '',
    jobId: '',
    focus: false,
    errorCode: 'none',
    frameWidth: 'auto',
  },
  argTypes: {
    jobSearch: { control: 'text', description: 'عبارت جستجوی شغل' },
    jobId: {
      control: { type: 'select' },
      options: [...JOB_ID_OPTIONS],
      description: 'شناسه شغل انتخاب‌شده',
    },
    focus: { control: 'boolean', description: 'فوکوس خودکار روی فیلد جستجو' },
    errorCode: ERROR_CODE_ARG_TYPE,
    ...COMMON_BASE_ARG_TYPES,
  },
  render: (args) => (
    <EnrollmentFixtureFrame
      fixture={{
        id: args.errorCode !== 'none' ? 'E11-job-error' : 'E11-job',
        draft: {
          ...getFixtureDraft('E11-job'),
          jobId: args.jobId,
          jobTitle: findJobTitle(args.jobId),
        },
        jobSearch: args.jobSearch,
        focus: args.focus,
        errorCode: toErrorCode(args.errorCode),
        scenario: errorCodeToScenario(args.errorCode),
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
  parameters: createEnrollmentStoryParameters('E11-job', `/enroll/${FIXTURE_PUBLIC_ID}/job`),
};

export const SearchResults: Story = {
  name: 'E11-job-search',
  parameters: createEnrollmentStoryParameters('E11-job-search', `/enroll/${FIXTURE_PUBLIC_ID}/job`),
  args: { jobSearch: FIXTURE_TEST_DATA.jobSearchTerm, focus: true },
};

export const SearchEmpty: Story = {
  name: 'E11-job-search-empty',
  parameters: createEnrollmentStoryParameters(
    'E11-job-search-empty',
    `/enroll/${FIXTURE_PUBLIC_ID}/job`,
  ),
  args: { jobSearch: FIXTURE_TEST_DATA.jobSearchEmpty, focus: true },
};

export const Selected: Story = {
  name: 'E11-job-selected',
  parameters: createEnrollmentStoryParameters(
    'E11-job-selected',
    `/enroll/${FIXTURE_PUBLIC_ID}/job`,
  ),
  args: { jobId: FIXTURE_TEST_DATA.selectedJobId },
};

export const ServerError: Story = {
  name: 'E11-job-error',
  parameters: createEnrollmentStoryParameters('E11-job-error', `/enroll/${FIXTURE_PUBLIC_ID}/job`),
  args: { jobId: FIXTURE_TEST_DATA.selectedJobId, errorCode: 'Network' },
};
