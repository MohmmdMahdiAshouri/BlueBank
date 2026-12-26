'use client';

import type { ReactNode } from 'react';
import { AppShell } from '@/components/layout/app-shell';
import { cn } from '@/lib/cn';

export interface EnrollmentLayoutProps {
  children: ReactNode;
  className?: string;
}

export function EnrollmentLayout({ children, className }: EnrollmentLayoutProps) {
  return <AppShell className={cn('h-dvh overflow-hidden', className)}>{children}</AppShell>;
}

export interface EnrollmentStepFrameProps {
  header?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  contentClassName?: string;
  footerClassName?: string;
}

export function EnrollmentStepFrame({
  header,
  children,
  footer,
  contentClassName,
  footerClassName,
}: EnrollmentStepFrameProps) {
  return (
    <div className="flex h-full min-h-0 flex-1 flex-col">
      {header}

      <main className={cn('min-h-0 flex-1 overflow-y-auto px-5 pt-0', contentClassName)}>
        {children}
      </main>

      {footer ? (
        <div className={cn('shrink-0 px-5 pt-3 pb-[var(--spacing-flow-bottom)]', footerClassName)}>
          {footer}
        </div>
      ) : null}
    </div>
  );
}
