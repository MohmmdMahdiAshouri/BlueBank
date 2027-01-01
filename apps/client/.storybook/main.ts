import type { StorybookConfig } from '@storybook/nextjs';

const config: StorybookConfig = {
  stories: ['../src/**/*.stories.@(ts|tsx)'],
  framework: '@storybook/nextjs',
  staticDirs: ['../public', { from: '../src/assets/fonts', to: '/src/assets/fonts' }],
  env: (config) => ({
    ...config,
    NEXT_PUBLIC_FIXTURES: '1',
  }),
  core: {
    disableTelemetry: true,
  },
};

export default config;
