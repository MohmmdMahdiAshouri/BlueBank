import type { Preview } from '@storybook/nextjs';
import { useTheme } from 'next-themes';
import { useEffect, type ReactNode } from 'react';
import { vazirmatn } from '../src/assets/fonts';
import { AppProviders } from '../src/components/providers/app-providers';
import '../src/app/globals.css';

function ThemeSync({ theme, children }: { theme: 'light' | 'dark'; children: ReactNode }) {
  const { setTheme } = useTheme();

  useEffect(() => {
    const html = document.documentElement;
    html.lang = 'fa';
    html.dir = 'rtl';
    html.classList.add(...vazirmatn.variable.split(/\s+/).filter(Boolean));
    setTheme(theme);
  }, [setTheme, theme]);

  return (
    <div
      dir="rtl"
      lang="fa"
      className={`${vazirmatn.variable} min-h-screen bg-muted p-4 text-foreground`}
    >
      {children}
    </div>
  );
}

const preview: Preview = {
  globalTypes: {
    theme: {
      name: 'پوسته',
      description: 'تغییر بین تم روشن و تاریک',
      defaultValue: 'light',
      toolbar: {
        icon: 'circlehollow',
        items: [
          { value: 'light', title: 'روشن (Light)' },
          { value: 'dark', title: 'تاریک (Dark)' },
        ],
        dynamicTitle: true,
      },
    },
  },
  parameters: {
    nextjs: {
      appDirectory: true,
    },
    layout: 'fullscreen',
    viewport: {
      options: {
        mobile390: {
          name: 'Mobile 390×844',
          styles: { width: '390px', height: '844px' },
        },
        desktop1280: {
          name: 'Desktop 1280×800',
          styles: { width: '1280px', height: '800px' },
        },
      },
    },
    controls: {
      matchers: {
        color: /(background|color)$/i,
        date: /Date$/i,
      },
    },
  },
  decorators: [
    (Story, context) => {
      const selectedTheme = context.globals.theme === 'dark' ? 'dark' : 'light';

      return (
        <AppProviders>
          <ThemeSync theme={selectedTheme}>
            <Story />
          </ThemeSync>
        </AppProviders>
      );
    },
  ],
};

export default preview;
