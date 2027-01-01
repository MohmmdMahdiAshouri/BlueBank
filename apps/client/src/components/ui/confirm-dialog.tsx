'use client';

import { cva } from 'class-variance-authority';
import { AlertDialog as AlertDialogPrimitive } from 'radix-ui';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { Button } from './button';
import { scrimClassName } from './scrim';

const iconDiscVariants = cva('mx-auto mb-4 flex size-12 items-center justify-center rounded-full', {
  variants: {
    tone: {
      brand: 'bg-brand-fill text-on-fill',
      danger: 'bg-destructive/10 text-destructive',
      success: 'bg-credit-surface text-credit',
      muted: 'bg-muted text-muted-foreground',
    },
  },
  defaultVariants: {
    tone: 'brand',
  },
});

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange?: (open: boolean) => void;
  tone?: 'brand' | 'danger' | 'success' | 'muted';
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  confirmLabel: string;
  onConfirm: () => void;
  confirmVariant?: 'solid' | 'danger';
  cancelLabel?: string;
  onCancel?: () => void;
  className?: string;
}

export function ConfirmDialog({
  open,
  onOpenChange,
  tone = 'brand',
  icon,
  title,
  description,
  children,
  confirmLabel,
  onConfirm,
  confirmVariant = 'solid',
  cancelLabel,
  onCancel,
  className,
}: ConfirmDialogProps) {
  return (
    <AlertDialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <AlertDialogPrimitive.Portal>
        <AlertDialogPrimitive.Overlay className={scrimClassName} />
        <AlertDialogPrimitive.Content
          data-slot="confirm-dialog"
          className={cn(
            'fixed start-1/2 top-1/2 z-50 w-[calc(100%-2.5rem)] max-w-[21.875rem] -translate-y-1/2 ltr:-translate-x-1/2 rtl:translate-x-1/2',
            'rounded-2xl bg-background p-5 shadow-xl outline-none',
            'data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95',
            className,
          )}
        >
          {icon ? (
            <div aria-hidden="true" className={iconDiscVariants({ tone })}>
              {icon}
            </div>
          ) : null}

          <AlertDialogPrimitive.Title className="text-center text-base font-bold leading-6 text-foreground">
            {title}
          </AlertDialogPrimitive.Title>

          {description ? (
            <AlertDialogPrimitive.Description className="mt-2 text-center text-xs leading-5 text-muted-foreground">
              {description}
            </AlertDialogPrimitive.Description>
          ) : null}

          {children ? <div className="mt-4">{children}</div> : null}

          <div className="mt-5 flex flex-col gap-2">
            <AlertDialogPrimitive.Action asChild>
              <Button variant={confirmVariant} size="md" block onClick={onConfirm}>
                {confirmLabel}
              </Button>
            </AlertDialogPrimitive.Action>

            {cancelLabel ? (
              <AlertDialogPrimitive.Cancel asChild>
                <Button variant="soft" size="md" block onClick={onCancel}>
                  {cancelLabel}
                </Button>
              </AlertDialogPrimitive.Cancel>
            ) : null}
          </div>
        </AlertDialogPrimitive.Content>
      </AlertDialogPrimitive.Portal>
    </AlertDialogPrimitive.Root>
  );
}
