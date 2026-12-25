'use client';

import { useTheme } from 'next-themes';
import { useSyncExternalStore } from 'react';
import { Icons } from '@/components/ui/icons';
import { cn } from '@/lib/cn';

const OPTIONS = [
  { value: 'light', label: 'روشن', Icon: Icons.sun },
  { value: 'dark', label: 'تاریک', Icon: Icons.moon },
  { value: 'system', label: 'سیستم', Icon: Icons.monitor },
] as const;

const emptySubscribe = () => () => {};

export interface ThemeToggleProps {
  className?: string;
}

export function ThemeToggle({ className }: ThemeToggleProps) {
  const { theme, setTheme } = useTheme();
  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );

  return (
    <div
      role="group"
      aria-label="تغییر پوسته"
      className={cn(
        'inline-flex items-center gap-1 rounded-xl border border-border bg-muted p-1',
        className,
      )}
    >
      {OPTIONS.map(({ value, label, Icon }) => {
        const active = mounted && theme === value;

        return (
          <button
            key={value}
            type="button"
            aria-pressed={active}
            aria-label={label}
            onClick={() => setTheme(value)}
            className={cn(
              'inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-colors outline-none',
              'focus-visible:ring-[3px] focus-visible:ring-ring/50',
              active
                ? 'bg-background text-brand-600'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <Icon className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
            <span>{label}</span>
          </button>
        );
      })}
    </div>
  );
}
