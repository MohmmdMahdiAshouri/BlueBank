'use client';

import { cva, type VariantProps } from 'class-variance-authority';
import { Slot } from 'radix-ui';
import type { ButtonHTMLAttributes } from 'react';
import { cn } from '@/lib/cn';

export const buttonVariants = cva(
  [
    'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap font-semibold',
    'transition-colors outline-none select-none',
    'focus-visible:ring-[3px] focus-visible:ring-ring/50',
    'disabled:pointer-events-none disabled:cursor-not-allowed',
  ],
  {
    variants: {
      variant: {
        solid:
          'bg-brand-fill text-on-fill hover:bg-brand-fill-hover disabled:bg-disabled disabled:text-on-fill',
        soft: 'bg-brand-50 text-brand-600 hover:bg-brand-100 disabled:opacity-50',
        outline:
          'border border-border bg-transparent text-brand-600 hover:bg-brand-50 disabled:opacity-50',
        quiet: 'bg-transparent text-muted-foreground hover:bg-muted disabled:opacity-50',
        danger: 'bg-destructive text-on-fill hover:opacity-90 disabled:opacity-50',
      },
      size: {
        lg: 'h-14 rounded-xl px-5 text-sm leading-5',
        md: 'h-12 rounded-xl px-5 text-sm leading-5',
        sm: 'h-11 rounded-xl px-4 text-sm leading-5',
        fab: 'size-14 rounded-full p-0 text-base leading-6',
      },
      block: {
        true: 'w-full',
        false: '',
      },
    },
    defaultVariants: {
      variant: 'solid',
      size: 'md',
      block: false,
    },
  },
);

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export function Button({
  className,
  variant,
  size,
  block,
  asChild = false,
  type = 'button',
  ...props
}: ButtonProps) {
  const Comp = asChild ? Slot.Root : 'button';

  return (
    <Comp
      data-slot="button"
      type={asChild ? undefined : type}
      className={cn(buttonVariants({ variant, size, block }), className)}
      {...props}
    />
  );
}
