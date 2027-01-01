'use client';

import { useState, type InputHTMLAttributes } from 'react';
import { cn } from '@/lib/cn';
import { Field } from './field';
import { Icons } from './icons';

export interface PasswordFieldProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'type' | 'className'
> {
  label: string;
  error?: string;
  hint?: string;
  revealable?: boolean;
  defaultRevealed?: boolean;
  className?: string;
}

export function PasswordField({
  label,
  error,
  hint,
  revealable = true,
  defaultRevealed = false,
  className,
  placeholder = 'رمز عبور',
  autoComplete = 'new-password',
  ...inputProps
}: PasswordFieldProps) {
  const [revealed, setRevealed] = useState(defaultRevealed);
  const ToggleIcon = revealed ? Icons.hidePassword : Icons.showPassword;

  return (
    <Field
      label={label}
      error={error}
      hint={hint}
      className={className}
      icon={<Icons.passwordKey className="size-5" strokeWidth={1.75} />}
      trailing={
        revealable ? (
          <button
            type="button"
            onClick={() => setRevealed((prev) => !prev)}
            aria-label={revealed ? 'مخفی کردن رمز عبور' : 'نمایش رمز عبور'}
            aria-pressed={revealed}
            className="flex size-9 items-center justify-center rounded-full text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <ToggleIcon className="size-5" strokeWidth={1.75} aria-hidden="true" />
          </button>
        ) : undefined
      }
    >
      {(controlProps) => (
        <input
          {...inputProps}
          {...controlProps}
          type={revealed ? 'text' : 'password'}
          placeholder={placeholder}
          autoComplete={autoComplete}
          dir="ltr"
          className={cn(controlProps.className, 'latin-digits text-end')}
        />
      )}
    </Field>
  );
}
