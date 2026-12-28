'use client';

import { BrandText } from '@/components/brand/brand-text';
import { AppShell } from '@/components/layout/app-shell';
import { Button } from '@/components/ui/button';
import { brand } from '@/config/brand';
import { AppLink } from '@/lib/navigation';
import { useEnrollmentFixture } from './use-enrollment-fixture';

export function WelcomeScreen() {
  useEnrollmentFixture();

  return (
    <AppShell className="relative h-dvh overflow-hidden bg-launch">
      <video
        src="/videos/welcome-hero-poster.mp4"
        poster="/images/welcome-hero-poster.jpg"
        autoPlay
        loop
        muted
        playsInline
        preload="auto"
        aria-hidden="true"
        className="absolute inset-0 h-full w-full object-cover"
      />

      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-48 bg-gradient-to-t from-black/55 via-black/15 to-transparent"
      />

      <div className="relative z-10 mt-auto flex items-center gap-3 px-5 pb-[calc(1.5rem+var(--spacing-safe-bottom))]">
        <Button asChild size="md" className="flex-1 bg-on-fill text-brand-500 hover:bg-on-fill/90">
          <AppLink href="/enroll/overview">باز کردن حساب</AppLink>
        </Button>

        <Button
          type="button"
          variant="outline"
          size="md"
          className="flex-1 border-on-fill/70 bg-transparent text-on-fill hover:bg-on-fill/15"
        >
          حساب <BrandText>{brand.shortName}</BrandText> دارم
        </Button>
      </div>
    </AppShell>
  );
}
