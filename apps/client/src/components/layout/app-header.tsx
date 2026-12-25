'use client';

import { cva } from 'class-variance-authority';
import type { ReactNode } from 'react';
import { Icons } from '@/components/ui/icons';
import { cn } from '@/lib/cn';
import { useAppRouter } from '@/lib/navigation';
import { SupportButton } from './support-button';

const headerIconVariants = cva(
  'inline-flex size-9 shrink-0 items-center justify-center rounded-full transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
  {
    variants: {
      tone: {
        brand: 'text-brand-600 hover:bg-brand-50',
        inverse: 'text-on-fill hover:bg-on-fill/15',
      },
    },
    defaultVariants: {
      tone: 'brand',
    },
  },
);

export interface AppHeaderProps {
  title?: ReactNode;
  subtitle?: ReactNode;
  center?: ReactNode;
  back?: string | (() => void) | false;
  backMark?: 'arrow' | 'close';
  start?: ReactNode;
  actions?: ReactNode;
  showSupport?: boolean;
  supportDefaultOpen?: boolean;
  tone?: 'brand' | 'inverse';
  className?: string;
}

export function AppHeader({
  title,
  subtitle,
  center,
  back = false,
  backMark = 'arrow',
  start,
  actions,
  showSupport = true,
  supportDefaultOpen = false,
  tone = 'brand',
  className,
}: AppHeaderProps) {
  const router = useAppRouter();
  const BackIcon = backMark === 'close' ? Icons.close : Icons.back;

  function handleBack() {
    if (typeof back === 'function') {
      back();
      return;
    }

    if (typeof back === 'string') {
      router.push(back);
    }
  }

  return (
    <header
      className={cn(
        'grid min-h-16 shrink-0 grid-cols-[1fr_auto_1fr] items-center px-4 pt-[var(--spacing-header-top)] pb-4',
        className,
      )}
    >
      <div className="flex items-center justify-start gap-1">
        {start ? (
          start
        ) : back ? (
          <button
            type="button"
            onClick={handleBack}
            aria-label={backMark === 'close' ? 'بستن' : 'بازگشت'}
            className={headerIconVariants({ tone })}
          >
            <BackIcon className="size-6" strokeWidth={1.75} aria-hidden="true" />
          </button>
        ) : null}
      </div>

      <div className="flex flex-col items-center justify-center text-center">
        {center ? (
          center
        ) : title ? (
          <h1
            className={cn(
              'text-[var(--text-app-bar)] font-semibold leading-[1.5]',
              tone === 'inverse' ? 'text-on-fill' : 'text-foreground',
            )}
          >
            {title}
          </h1>
        ) : null}
        {subtitle ? (
          <p
            className={cn(
              'text-xs leading-4',
              tone === 'inverse' ? 'text-on-fill/80' : 'text-muted-foreground',
            )}
          >
            {subtitle}
          </p>
        ) : null}
      </div>

      <div className="flex items-center justify-end gap-1">
        {actions}
        {showSupport ? (
          <SupportButton
            defaultOpen={supportDefaultOpen}
            className={tone === 'inverse' ? 'text-on-fill hover:bg-on-fill/15' : undefined}
          />
        ) : null}
      </div>
    </header>
  );
}
