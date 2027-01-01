import type { Meta, StoryObj } from '@storybook/nextjs';
import { useState } from 'react';
import { BrandText } from '@/components/brand/brand-text';
import { JalaliDateWheel } from '@/components/ui/jalali-date-wheel';
import { OtpInput } from '@/components/ui/otp-input';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { StepList, type StepListItem } from '@/components/ui/step-list';
import { Switch } from '@/components/ui/switch';
import { brand } from '@/config/brand';
import { formatJalaliDate, type JalaliDate } from '@/lib/jalali';

const PINNED_DATE = new Date('2026-04-01T12:00:00Z');

function buildDemoSteps(activeStepIndex: number, allDone: boolean): StepListItem[] {
  const statusFor = (index: number): StepListItem['status'] => {
    if (allDone || index < activeStepIndex) {
      return 'done';
    }

    return index === activeStepIndex ? 'active' : 'pending';
  };

  return [
    {
      id: 'account',
      title: 'ساخت حساب کاربری',
      description: 'در این مرحله اطلاعات خودتان را وارد می‌کنید و رمز عبور انتخاب می‌کنید.',
      status: statusFor(0),
    },
    { id: 'kyc', title: 'شناسایی هویت شما', status: statusFor(1) },
    {
      id: 'review',
      title: (
        <>
          بررسی اطلاعات شما توسط <BrandText>{brand.shortName}</BrandText>
        </>
      ),
      status: statusFor(2),
    },
    {
      id: 'card',
      title: (
        <>
          سفارش رایگان <BrandText>{brand.cardName}</BrandText>
        </>
      ),
      status: statusFor(3),
    },
  ];
}

const meta: Meta = {
  title: 'UI/Controls',
};

export default meta;

interface OtpStoryArgs {
  value: string;
  length: number;
  error: boolean;
  disabled: boolean;
  forceActive: boolean;
}

function OtpDemo(args: OtpStoryArgs) {
  const [otp, setOtp] = useState(args.value);

  return (
    <div className="mx-auto flex max-w-md flex-col gap-4 rounded-2xl border border-border bg-background p-6">
      <div>
        <p className="mb-2 text-xs text-muted-foreground">پیش‌نمایش تعاملی (متصل به Controls)</p>
        <OtpInput
          value={otp}
          onChange={setOtp}
          length={args.length}
          error={args.error}
          disabled={args.disabled}
          forceActive={args.forceActive}
        />
      </div>
      <div className="grid gap-3 border-t border-border pt-4">
        <div>
          <p className="mb-2 text-xs text-muted-foreground">فعال / خالی</p>
          <OtpInput value="" onChange={() => undefined} length={args.length} forceActive />
        </div>
        <div>
          <p className="mb-2 text-xs text-muted-foreground">خطا</p>
          <OtpInput value="123456" onChange={() => undefined} length={args.length} error />
        </div>
      </div>
    </div>
  );
}

interface SwitchStoryArgs {
  checked: boolean;
  disabled: boolean;
  label: string;
  showSkeleton: boolean;
}

function SwitchAndSkeletonDemo(args: SwitchStoryArgs) {
  const [accepted, setAccepted] = useState(args.checked);

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-5 rounded-2xl border border-border bg-background p-6">
      <div className="flex flex-wrap items-center gap-6">
        <label className="flex items-center gap-3 text-xs">
          <Switch checked={accepted} disabled={args.disabled} onCheckedChange={setAccepted} />
          <span>
            {args.label} ({accepted ? 'فعال' : 'غیرفعال'})
          </span>
        </label>
        <Switch checked={false} disabled aria-label="غیرفعال" />
        <Switch checked disabled aria-label="فعال غیرقابل تغییر" />
      </div>
      <Separator />
      {args.showSkeleton ? (
        <div className="flex flex-col gap-2">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-14 w-full" />
        </div>
      ) : null}
    </div>
  );
}

interface WheelStoryArgs {
  year: number;
  month: number;
  day: number;
}

function WheelDemo(args: WheelStoryArgs) {
  const [date, setDate] = useState<JalaliDate>({
    year: args.year,
    month: args.month,
    day: args.day,
  });

  return (
    <div className="mx-auto flex max-w-sm flex-col gap-3 rounded-2xl border border-border bg-background p-6">
      <p className="text-center text-sm font-medium text-foreground">
        تاریخ انتخاب‌شده: {formatJalaliDate(date)}
      </p>
      <JalaliDateWheel value={date} onChange={setDate} referenceDate={PINNED_DATE} />
    </div>
  );
}

export const OtpStates: StoryObj<OtpStoryArgs> = {
  args: {
    value: '123',
    length: 6,
    error: false,
    disabled: false,
    forceActive: true,
  },
  argTypes: {
    value: { control: 'text', description: 'مقدار اولیه کد OTP' },
    length: { control: { type: 'range', min: 4, max: 8, step: 1 } },
    error: { control: 'boolean' },
    disabled: { control: 'boolean' },
    forceActive: { control: 'boolean' },
  },
  render: (args) => <OtpDemo key={`${args.value}|${args.length}`} {...args} />,
};

export const SwitchSeparatorSkeleton: StoryObj<SwitchStoryArgs> = {
  args: {
    checked: false,
    disabled: false,
    label: 'قوانین و شرایط را قبول می‌کنم',
    showSkeleton: true,
  },
  argTypes: {
    checked: { control: 'boolean' },
    disabled: { control: 'boolean' },
    label: { control: 'text' },
    showSkeleton: { control: 'boolean' },
  },
  render: (args) => <SwitchAndSkeletonDemo key={String(args.checked)} {...args} />,
};

interface StepListStoryArgs {
  activeStepIndex: 0 | 1 | 2 | 3;
  allDone: boolean;
}

export const StepListStates: StoryObj<StepListStoryArgs> = {
  args: {
    activeStepIndex: 1,
    allDone: false,
  },
  argTypes: {
    activeStepIndex: {
      control: { type: 'inline-radio' },
      options: [0, 1, 2, 3],
      description: 'شماره مرحله فعال',
    },
    allDone: { control: 'boolean', description: 'تکمیل تمام مراحل' },
  },
  render: (args) => (
    <div className="mx-auto max-w-sm rounded-2xl border border-border bg-background p-6">
      <StepList items={buildDemoSteps(args.activeStepIndex, args.allDone)} />
    </div>
  ),
};

export const JalaliWheel: StoryObj<WheelStoryArgs> = {
  args: {
    year: 1380,
    month: 1,
    day: 1,
  },
  argTypes: {
    year: { control: { type: 'number', min: 1300, max: 1405, step: 1 } },
    month: { control: { type: 'range', min: 1, max: 12, step: 1 } },
    day: { control: { type: 'range', min: 1, max: 31, step: 1 } },
  },
  render: (args) => <WheelDemo key={`${args.year}-${args.month}-${args.day}`} {...args} />,
};
