'use client';

import { cva } from 'class-variance-authority';
import { useId, type ReactNode } from 'react';
import { cn } from '@/lib/cn';

export const fieldContainerVariants = cva(
  'flex items-center gap-3 rounded-xl border bg-muted px-4 transition-colors',
  {
    variants: {
      variant: {
        default: 'h-14',
        search: 'h-12',
      },
      state: {
        default: 'border-brand-500',
        search: 'border-transparent focus-within:border-brand-500',
        error: 'border-destructive',
      },
    },
    defaultVariants: {
      variant: 'default',
      state: 'default',
    },
  },
);

export interface FieldControlProps {
  id: string;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
  className: string;
}

export interface FieldProps {
  label: string;
  hideLabel?: boolean;
  error?: string;
  hint?: string;
  icon?: ReactNode;
  trailing?: ReactNode;
  variant?: 'default' | 'search';
  className?: string;
  children: (controlProps: FieldControlProps) => ReactNode;
}

export function Field({
  label,
  hideLabel = true,
  error,
  hint,
  icon,
  trailing,
  variant = 'default',
  className,
  children,
}: FieldProps) {
  const generatedId = useId();
  const messageId = `${generatedId}-message`;
  const hasError = Boolean(error);
  const message = hasError ? error : hint;
  const containerState = hasError ? 'error' : variant === 'search' ? 'search' : 'default';

  // Flex-sibling layout keeps icon and trailing slots immune to `dir="ltr"` on the input itself.
  const controlClassName =
    'h-full min-w-0 flex-1 bg-transparent text-sm leading-5 text-foreground placeholder:text-muted-foreground outline-none';

  return (
    <div className={cn('w-full', className)}>
      <label
        htmlFor={generatedId}
        className={hideLabel ? 'sr-only' : 'mb-2 block text-xs font-medium text-foreground'}
      >
        {label}
      </label>

      <div
        className={cn(
          fieldContainerVariants({ variant, state: containerState }),
          trailing && 'pe-2',
        )}
      >
        {icon ? (
          <span
            aria-hidden="true"
            className={cn(
              'flex shrink-0 items-center justify-center',
              variant === 'search' ? 'text-muted-foreground' : 'text-brand-500',
            )}
          >
            {icon}
          </span>
        ) : null}

        {children({
          id: generatedId,
          'aria-invalid': hasError || undefined,
          'aria-describedby': message ? messageId : undefined,
          className: controlClassName,
        })}

        {trailing ? (
          <span className="flex shrink-0 items-center justify-center">{trailing}</span>
        ) : null}
      </div>

      {message ? (
        <p
          id={messageId}
          role={hasError ? 'alert' : undefined}
          className={cn(
            'mt-2 text-xs leading-4',
            hasError ? 'text-destructive' : 'text-muted-foreground',
          )}
        >
          {message}
        </p>
      ) : null}
    </div>
  );
}
