'use client';

import { brand } from '@/config/brand';
import { cn } from '@/lib/cn';

export interface BrandWordmarkProps {
  className?: string;
}

export function BrandWordmark({ className }: BrandWordmarkProps) {
  return (
    <span
      data-brand-wordmark
      className={cn(
        'inline-flex items-center text-3xl font-bold tracking-tight text-brand-500 lowercase select-none dark:text-foreground',
        className,
      )}
    >
      {brand.wordmark}
    </span>
  );
}
