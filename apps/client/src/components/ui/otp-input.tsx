'use client';

import { cva } from 'class-variance-authority';
import { useRef, useState } from 'react';
import { extractDigits } from '@/lib/digits';
import { cn } from '@/lib/cn';

const otpCellVariants = cva(
  'flex h-12 flex-1 items-center justify-center rounded-xl border text-base font-semibold leading-6 text-foreground transition-colors',
  {
    variants: {
      state: {
        idle: 'border-transparent bg-muted',
        active: 'border-brand-500 bg-transparent',
        error: 'border-destructive bg-muted',
      },
    },
    defaultVariants: {
      state: 'idle',
    },
  },
);

export interface OtpInputProps {
  value: string;
  onChange: (value: string) => void;
  onComplete?: (value: string) => void;
  length?: number;
  label?: string;
  error?: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
  /** Forces visual active cell ring for deterministic showcases/fixtures. */
  forceActive?: boolean;
  className?: string;
}

export function OtpInput({
  value,
  onChange,
  onComplete,
  length = 6,
  label = 'کد تایید',
  error = false,
  disabled = false,
  autoFocus = false,
  forceActive = false,
  className,
}: OtpInputProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isFocused, setIsFocused] = useState(autoFocus || forceActive);

  const normalized = extractDigits(value, length);
  const activeIndex = Math.min(normalized.length, length - 1);
  const showActive = !disabled && (isFocused || forceActive);

  function handleChange(rawValue: string) {
    const next = extractDigits(rawValue, length);
    onChange(next);
    if (next.length === length) {
      onComplete?.(next);
    }
  }

  return (
    <div className={cn('relative w-full', className)} onClick={() => inputRef.current?.focus()}>
      <div dir="ltr" className="flex items-center gap-2" aria-hidden="true">
        {Array.from({ length }, (_, index) => {
          const digit = normalized[index] ?? '';
          const cellState = error
            ? 'error'
            : showActive && index === activeIndex
              ? 'active'
              : 'idle';

          return (
            <div key={index} className={otpCellVariants({ state: cellState })}>
              {digit}
            </div>
          );
        })}
      </div>

      <input
        ref={inputRef}
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        aria-label={label}
        aria-invalid={error || undefined}
        maxLength={length}
        value={normalized}
        disabled={disabled}
        autoFocus={autoFocus}
        onFocus={() => setIsFocused(true)}
        onBlur={() => setIsFocused(false)}
        onChange={(event) => handleChange(event.target.value)}
        className="absolute inset-0 h-full w-full cursor-text opacity-0 disabled:cursor-not-allowed"
      />
    </div>
  );
}
