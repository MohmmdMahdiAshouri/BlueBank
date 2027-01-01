'use client';

import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

export interface AppShellProps {
  children: ReactNode;
  className?: string;
}

export function AppShell({ children, className }: AppShellProps) {
  return (
    <div
      data-slot="app-shell"
      className={cn(
        'mx-auto flex min-h-dvh w-full max-w-[var(--container-column)] flex-col bg-background shadow-[var(--shadow-column)]',
        className,
      )}
    >
      {children}
    </div>
  );
}
