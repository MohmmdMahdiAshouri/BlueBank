import type { Meta, StoryObj } from '@storybook/nextjs';
import { useState } from 'react';
import { BrandText } from '@/components/brand/brand-text';
import { BrandWordmark } from '@/components/brand/brand-wordmark';
import { AppHeader } from '@/components/layout/app-header';
import { SupportButton } from '@/components/layout/support-button';
import { ThemeToggle } from '@/components/layout/theme-toggle';
import {
  ActionSheet,
  ActionSheetCancel,
  ActionSheetContent,
  ActionSheetGroup,
  ActionSheetHeader,
  ActionSheetItem,
  ActionSheetTrigger,
} from '@/components/ui/action-sheet';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Icons } from '@/components/ui/icons';
import { brand } from '@/config/brand';

interface OverlaysStoryArgs {
  headerTitle: string;
  supportSheetDefaultOpen: boolean;
  dialogOpen: boolean;
  dialogTone: 'brand' | 'danger' | 'success' | 'muted';
  dialogTitle: string;
  dialogDescription: string;
  confirmLabel: string;
  cancelLabel: string;
}

const meta: Meta<OverlaysStoryArgs> = {
  title: 'Layout & Overlays/Shell & Dialogs',
  args: {
    headerTitle: 'ساخت حساب کاربری',
    supportSheetDefaultOpen: false,
    dialogOpen: false,
    dialogTone: 'brand',
    dialogTitle: 'بررسی ویدیو',
    dialogDescription: 'در صورت درست بودن موارد زیر، ویدیو خود را ارسال کنید',
    confirmLabel: 'تایید و ارسال',
    cancelLabel: 'دوباره بررسی می‌کنم',
  },
  argTypes: {
    headerTitle: { control: 'text' },
    supportSheetDefaultOpen: { control: 'boolean' },
    dialogOpen: { control: 'boolean' },
    dialogTone: {
      control: { type: 'select' },
      options: ['brand', 'danger', 'success', 'muted'],
    },
    dialogTitle: { control: 'text' },
    dialogDescription: { control: 'text' },
    confirmLabel: { control: 'text' },
    cancelLabel: { control: 'text' },
  },
};

export default meta;

function OverlaysDemo(args: OverlaysStoryArgs) {
  const [dialogOpen, setDialogOpen] = useState(args.dialogOpen);

  return (
    <div className="mx-auto flex max-w-md flex-col gap-5 rounded-2xl border border-border bg-background p-5">
      <div className="flex items-center justify-between">
        <BrandWordmark />
        <ThemeToggle />
      </div>

      <div className="rounded-xl border border-border">
        <AppHeader
          title={args.headerTitle}
          back={() => undefined}
          supportDefaultOpen={args.supportSheetDefaultOpen}
        />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <ActionSheet>
          <ActionSheetTrigger asChild>
            <Button variant="soft" size="md">
              باز کردن ActionSheet
            </Button>
          </ActionSheetTrigger>
          <ActionSheetContent>
            <ActionSheetGroup>
              <ActionSheetHeader
                title={<BrandText>{brand.supportName}</BrandText>}
                description={brand.tagline}
              />
              <ActionSheetItem icon={<Icons.supportFaq className="size-5" />}>
                سوالات متداول
              </ActionSheetItem>
              <ActionSheetItem icon={<Icons.supportChat className="size-5" />}>
                گفتگو
              </ActionSheetItem>
              <ActionSheetItem icon={<Icons.supportCall className="size-5" />}>
                تماس
              </ActionSheetItem>
            </ActionSheetGroup>
            <ActionSheetCancel>انصراف</ActionSheetCancel>
          </ActionSheetContent>
        </ActionSheet>

        <Button variant="outline" size="md" onClick={() => setDialogOpen(true)}>
          باز کردن ConfirmDialog
        </Button>

        <SupportButton />
      </div>

      <ConfirmDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        tone={args.dialogTone}
        icon={<Icons.video className="size-6" strokeWidth={1.75} />}
        title={args.dialogTitle}
        description={args.dialogDescription}
        confirmLabel={args.confirmLabel}
        cancelLabel={args.cancelLabel}
        onConfirm={() => setDialogOpen(false)}
      >
        <ul className="flex flex-col gap-1 text-xs text-muted-foreground">
          <li>صدا واضح و رسا است</li>
          <li>چهره مقابل دوربین است</li>
          <li>نور مناسب است</li>
        </ul>
      </ConfirmDialog>
    </div>
  );
}

export const ShellAndOverlays: StoryObj<OverlaysStoryArgs> = {
  render: (args) => (
    <OverlaysDemo
      key={`${String(args.dialogOpen)}|${String(args.supportSheetDefaultOpen)}`}
      {...args}
    />
  ),
};
