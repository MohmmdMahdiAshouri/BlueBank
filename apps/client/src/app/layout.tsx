import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { vazirmatn } from '@/assets/fonts';
import { AppProviders } from '@/components/providers/app-providers';
import { brand } from '@/config/brand';
import './globals.css';

export const metadata: Metadata = {
  title: brand.appName,
  description: brand.tagline,
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  viewportFit: 'cover',
  interactiveWidget: 'resizes-content',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#1b2028' },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fa" dir="rtl" suppressHydrationWarning className={vazirmatn.variable}>
      <body>
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  );
}
