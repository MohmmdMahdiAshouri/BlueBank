'use client';

import type { ButtonHTMLAttributes, ComponentProps, HTMLAttributes, ReactNode } from 'react';
import { Drawer as DrawerPrimitive } from 'vaul';
import { cn } from '@/lib/cn';
import { scrimClassName } from './scrim';

export const ActionSheet = DrawerPrimitive.Root;
export const ActionSheetTrigger = DrawerPrimitive.Trigger;
export const ActionSheetClose = DrawerPrimitive.Close;

export function ActionSheetContent({
  className,
  children,
  ...props
}: ComponentProps<typeof DrawerPrimitive.Content>) {
  return (
    <DrawerPrimitive.Portal>
      <DrawerPrimitive.Overlay className={scrimClassName} />
      <DrawerPrimitive.Content
        data-slot="action-sheet-content"
        className={cn(
          'fixed inset-x-0 bottom-0 z-50 mx-auto flex w-full max-w-[var(--container-column)] flex-col gap-2 px-2 pb-[var(--spacing-sheet-bottom)] outline-none',
          className,
        )}
        {...props}
      >
        {children}
      </DrawerPrimitive.Content>
    </DrawerPrimitive.Portal>
  );
}

export function ActionSheetGroup({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-slot="action-sheet-group"
      className={cn('overflow-hidden rounded-2xl bg-background', className)}
      {...props}
    />
  );
}

export function ActionSheetHeader({
  className,
  title,
  description,
}: {
  className?: string;
  title: ReactNode;
  description?: ReactNode;
}) {
  return (
    <div className={cn('flex flex-col items-center gap-1 px-4 py-4 text-center', className)}>
      <DrawerPrimitive.Title className="text-base font-bold leading-6 text-foreground">
        {title}
      </DrawerPrimitive.Title>
      {description ? (
        <DrawerPrimitive.Description className="text-xs font-normal leading-5 text-brand-600">
          {description}
        </DrawerPrimitive.Description>
      ) : null}
    </div>
  );
}

export interface ActionSheetItemProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon?: ReactNode;
}

export function ActionSheetItem({
  className,
  icon,
  children,
  type = 'button',
  ...props
}: ActionSheetItemProps) {
  return (
    <button
      type={type}
      data-slot="action-sheet-item"
      className={cn(
        'flex h-14 w-full items-center gap-3 border-t border-border px-4 text-start text-[var(--text-app-bar)] leading-6 text-foreground transition-colors outline-none',
        'hover:bg-muted focus-visible:bg-muted disabled:pointer-events-none disabled:opacity-50',
        className,
      )}
      {...props}
    >
      {icon ? (
        <span
          aria-hidden="true"
          className="flex size-6 shrink-0 items-center justify-center text-brand-600"
        >
          {icon}
        </span>
      ) : null}
      <span className="truncate">{children}</span>
    </button>
  );
}

export function ActionSheetCancel({
  className,
  children = 'انصراف',
  ...props
}: ComponentProps<typeof DrawerPrimitive.Close>) {
  return (
    <DrawerPrimitive.Close
      data-slot="action-sheet-cancel"
      className={cn(
        'flex h-14 w-full items-center justify-center rounded-2xl bg-background text-[var(--text-app-bar)] font-semibold leading-6 text-brand-600 transition-colors outline-none',
        'hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50',
        className,
      )}
      {...props}
    >
      {children}
    </DrawerPrimitive.Close>
  );
}
