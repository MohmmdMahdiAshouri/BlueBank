'use client';

import { cva } from 'class-variance-authority';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

export interface StepListItem {
  id: string;
  title: ReactNode;
  description?: ReactNode;
  status: 'active' | 'pending' | 'done';
}

const stepDotVariants = cva('relative z-10 shrink-0 rounded-full', {
  variants: {
    status: {
      active: 'size-4 border-[5px] border-brand-500 bg-background',
      pending: 'mt-1.5 size-2 bg-brand-400',
      done: 'mt-1 size-3 bg-credit',
    },
  },
  defaultVariants: {
    status: 'pending',
  },
});

const stepTitleVariants = cva('text-sm leading-5', {
  variants: {
    status: {
      active: 'font-bold text-foreground',
      pending: 'font-medium text-brand-600',
      done: 'font-medium text-credit',
    },
  },
  defaultVariants: {
    status: 'pending',
  },
});

export interface StepListProps {
  items: StepListItem[];
  className?: string;
}

export function StepList({ items, className }: StepListProps) {
  return (
    <ol className={cn('flex flex-col', className)}>
      {items.map((item, index) => {
        const isLast = index === items.length - 1;

        return (
          <li
            key={item.id}
            className={cn('relative flex gap-3 last:pb-0', item.description ? 'pb-6' : 'pb-4')}
          >
            <div className="relative flex w-4 shrink-0 flex-col items-center">
              <span aria-hidden="true" className={stepDotVariants({ status: item.status })} />
              {!isLast ? (
                <span
                  aria-hidden="true"
                  className={cn(
                    'absolute top-3 w-px bg-border',
                    item.description ? '-bottom-6' : '-bottom-4',
                  )}
                />
              ) : null}
            </div>

            <div className="min-w-0 flex-1 pt-0.5">
              <p className={stepTitleVariants({ status: item.status })}>{item.title}</p>
              {item.description ? (
                <p className="mt-1 text-xs leading-5 text-muted-foreground">{item.description}</p>
              ) : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
