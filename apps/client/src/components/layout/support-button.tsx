'use client';

import { useState, type ReactNode } from 'react';
import { BrandText } from '@/components/brand/brand-text';
import {
  ActionSheet,
  ActionSheetCancel,
  ActionSheetContent,
  ActionSheetGroup,
  ActionSheetHeader,
  ActionSheetItem,
  ActionSheetTrigger,
} from '@/components/ui/action-sheet';
import { Icons } from '@/components/ui/icons';
import { brand } from '@/config/brand';
import { cn } from '@/lib/cn';

export interface SupportButtonProps {
  className?: string;
  children?: ReactNode;
  defaultOpen?: boolean;
}

export function SupportButton({ className, children, defaultOpen = false }: SupportButtonProps) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <ActionSheet open={open} onOpenChange={setOpen}>
      <ActionSheetTrigger asChild>
        <button
          type="button"
          aria-label="پشتیبانی"
          className={cn(
            'inline-flex size-9 shrink-0 items-center justify-center rounded-full text-brand-600 transition-colors outline-none',
            'hover:bg-brand-50 focus-visible:ring-[3px] focus-visible:ring-ring/50',
            className,
          )}
        >
          {children ?? <Icons.help className="size-6" strokeWidth={1.75} aria-hidden="true" />}
        </button>
      </ActionSheetTrigger>

      <ActionSheetContent>
        <ActionSheetGroup>
          <ActionSheetHeader
            title={<BrandText>{brand.supportName}</BrandText>}
            description={brand.tagline}
          />
          <ActionSheetItem
            icon={<Icons.supportFaq className="size-5" strokeWidth={1.75} />}
            onClick={() => setOpen(false)}
          >
            سوالات متداول
          </ActionSheetItem>
          <ActionSheetItem
            icon={<Icons.supportChat className="size-5" strokeWidth={1.75} />}
            onClick={() => setOpen(false)}
          >
            گفتگو
          </ActionSheetItem>
          <ActionSheetItem
            icon={<Icons.supportCall className="size-5" strokeWidth={1.75} />}
            onClick={() => {
              setOpen(false);
              if (typeof window !== 'undefined') {
                window.location.href = `tel:${brand.supportPhone}`;
              }
            }}
          >
            تماس
          </ActionSheetItem>
        </ActionSheetGroup>

        <ActionSheetCancel>انصراف</ActionSheetCancel>
      </ActionSheetContent>
    </ActionSheet>
  );
}
