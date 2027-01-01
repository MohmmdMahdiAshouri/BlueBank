import type { Meta, StoryObj } from '@storybook/nextjs';
import type { CSSProperties } from 'react';
import { BrandText } from '@/components/brand/brand-text';
import { BrandWordmark } from '@/components/brand/brand-wordmark';
import { Icons } from '@/components/ui/icons';
import { brand } from '@/config/brand';

const COLOR_TOKENS = [
  { name: '--background', className: 'bg-background' },
  { name: '--foreground', className: 'bg-foreground' },
  { name: '--muted', className: 'bg-muted' },
  { name: '--muted-foreground', className: 'bg-muted-foreground' },
  { name: '--card', className: 'bg-card' },
  { name: '--border', className: 'bg-border' },
  { name: '--destructive', className: 'bg-destructive' },
  { name: '--ring', className: 'bg-ring' },
  { name: '--primary', className: 'bg-primary' },
  { name: '--accent', className: 'bg-accent' },
  { name: '--accent-foreground', className: 'bg-accent-foreground' },
  { name: '--color-brand-50', className: 'bg-brand-50' },
  { name: '--color-brand-100', className: 'bg-brand-100' },
  { name: '--color-brand-300', className: 'bg-brand-300' },
  { name: '--color-brand-400', className: 'bg-brand-400' },
  { name: '--color-brand-500', className: 'bg-brand-500' },
  { name: '--color-brand-600', className: 'bg-brand-600' },
  { name: '--color-brand-700', className: 'bg-brand-700' },
  { name: '--color-brand-fill', className: 'bg-brand-fill' },
  { name: '--color-brand-fill-hover', className: 'bg-brand-fill-hover' },
  { name: '--color-disabled', className: 'bg-disabled' },
  { name: '--color-credit', className: 'bg-credit' },
  { name: '--color-credit-surface', className: 'bg-credit-surface' },
  { name: '--color-launch', className: 'bg-launch' },
] as const;

const LIGHT_PREVIEW_VARS: CSSProperties = {
  '--background': '#ffffff',
  '--foreground': '#253035',
  '--card': '#ffffff',
  '--card-foreground': '#253035',
  '--muted': '#f2f5f6',
  '--muted-foreground': '#718e9c',
  '--accent': '#edf6ff',
  '--accent-foreground': '#0050a9',
  '--primary': '#0065cc',
  '--destructive': '#fe3259',
  '--border': '#e4eaec',
  '--ring': '#2f7fe2',
  '--color-brand-50': '#edf6ff',
  '--color-brand-100': '#d8ebff',
  '--color-brand-400': '#5ba0fa',
  '--color-brand-500': '#2f7fe2',
  '--color-brand-600': '#0065cc',
  '--color-brand-700': '#0050a9',
  '--color-brand-fill': '#2f7fe2',
  '--color-brand-fill-hover': '#0065cc',
  '--color-disabled': '#bfccd3',
  '--color-credit': '#00ab84',
  '--color-credit-surface': '#c9ede8',
} as CSSProperties;

const ICON_ENTRIES = Object.entries(Icons) as Array<
  [keyof typeof Icons, (typeof Icons)[keyof typeof Icons]]
>;

function TokenColumn({ label, dark, columns }: { label: string; dark: boolean; columns: 2 | 3 }) {
  return (
    <div
      data-theme-preview={dark ? 'dark' : 'light'}
      style={dark ? undefined : LIGHT_PREVIEW_VARS}
      className={`${dark ? 'dark' : ''} rounded-2xl border border-border bg-background p-4 text-foreground`}
    >
      <p className="mb-3 text-sm font-semibold">{label}</p>
      <div className={columns === 3 ? 'grid grid-cols-3 gap-2' : 'grid grid-cols-2 gap-2'}>
        {COLOR_TOKENS.map((token) => (
          <div
            key={token.name}
            className="flex items-center gap-2 rounded-xl border border-border p-2"
          >
            <span
              className={`size-7 shrink-0 rounded-md border border-border ${token.className}`}
            />
            <span
              dir="ltr"
              className="latin-digits truncate text-start text-xs text-muted-foreground"
            >
              {token.name}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

const meta: Meta = {
  title: 'Foundations/Design Tokens & Assets',
};

export default meta;

interface ColorTokensArgs {
  showLight: boolean;
  showDark: boolean;
  columns: 2 | 3;
}

export const ColorTokens: StoryObj<ColorTokensArgs> = {
  name: 'Color Tokens (Light & Dark)',
  args: {
    showLight: true,
    showDark: true,
    columns: 2,
  },
  argTypes: {
    showLight: { control: 'boolean', description: 'نمایش ستون تم روشن' },
    showDark: { control: 'boolean', description: 'نمایش ستون تم تاریک' },
    columns: {
      control: { type: 'inline-radio' },
      options: [2, 3],
      description: 'تعداد ستون‌های شبکه توکن‌ها',
    },
  },
  render: (args) => (
    <div
      className={`mx-auto grid max-w-5xl gap-4 ${args.showLight && args.showDark ? 'md:grid-cols-2' : ''}`}
    >
      {args.showLight ? (
        <TokenColumn label="تم روشن (Light)" dark={false} columns={args.columns} />
      ) : null}
      {args.showDark ? <TokenColumn label="تم تاریک (Dark)" dark columns={args.columns} /> : null}
    </div>
  ),
};

interface TypographyArgs {
  brandShortName: string;
  sampleHeading: string;
  sampleDigits: string;
  latinSample: string;
}

export const Typography: StoryObj<TypographyArgs> = {
  name: 'Typography & Digits',
  args: {
    brandShortName: brand.shortName,
    sampleHeading: 'ساخت حساب کاربری',
    sampleDigits: '09123456789',
    latinSample: 'zahra_m · 09123456789 · BLU7Q2',
  },
  argTypes: {
    brandShortName: { control: 'text', description: 'نام کوتاه برند در جمله' },
    sampleHeading: { control: 'text', description: 'متن نمونه تیتر هدر' },
    sampleDigits: { control: 'text', description: 'ارقام نمونه فارسی' },
    latinSample: { control: 'text', description: 'متن نمونه با کلاس latin-digits' },
  },
  render: (args) => (
    <div className="mx-auto flex max-w-3xl flex-col gap-3 rounded-2xl border border-border bg-background p-6">
      <BrandWordmark />
      <p className="text-base font-bold leading-6">
        تیتر صفحه (۱۶ / ۷۰۰ / ۲۴): بازکردن حساب در <BrandText>{args.brandShortName}</BrandText>
      </p>
      <p className="text-[var(--text-app-bar)] font-semibold leading-[1.5]">
        تیتر هدر (۱۵.۲ / ۶۰۰ / ۲۲.۸): {args.sampleHeading}
      </p>
      <p className="text-sm font-medium leading-5">
        عنوان مرحله (۱۴ / ۵۰۰ / ۲۰): شماره تلفن همراه خود را وارد کنید
      </p>
      <p className="text-sm font-semibold leading-5">برچسب دکمه (۱۴ / ۶۰۰ / ۲۰): شروع می‌کنم</p>
      <p className="text-sm leading-5">
        متن ورودی (۱۴ / ۴۰۰ / ۲۰): ارقام فارسی پیش‌فرض {args.sampleDigits}
      </p>
      <p className="text-[var(--text-link)] font-medium leading-[1.5] text-brand-600">
        لینک (۱۲.۸ / ۵۰۰ / ۱۹.۲): قوانین و شرایط
      </p>
      <p className="text-xs leading-4 text-muted-foreground">
        توضیح و کپشن (۱۲ / ۴۰۰ / ۱۶): تکمیل مراحل زیر، فقط چند دقیقه زمان دارد
      </p>
      <p className="latin-digits text-sm font-semibold text-foreground" dir="ltr">
        latin-digits: {args.latinSample}
      </p>
    </div>
  ),
};

interface IconRegistryArgs {
  search: string;
  iconSize: number;
  strokeWidth: number;
}

export const IconRegistry: StoryObj<IconRegistryArgs> = {
  name: 'Icons Registry',
  args: {
    search: '',
    iconSize: 20,
    strokeWidth: 1.75,
  },
  argTypes: {
    search: { control: 'text', description: 'فیلتر بر اساس نام آیکون' },
    iconSize: {
      control: { type: 'range', min: 16, max: 36, step: 2 },
      description: 'اندازه آیکون (پیکسل)',
    },
    strokeWidth: {
      control: { type: 'inline-radio' },
      options: [1.5, 1.75, 2, 2.25],
      description: 'ضخامت خط آیکون',
    },
  },
  render: (args) => {
    const query = args.search.trim().toLowerCase();
    const visibleIcons = query
      ? ICON_ENTRIES.filter(([name]) => name.toLowerCase().includes(query))
      : ICON_ENTRIES;

    return (
      <div className="mx-auto grid max-w-4xl grid-cols-3 gap-2 rounded-2xl border border-border bg-background p-5 sm:grid-cols-5 md:grid-cols-6">
        {visibleIcons.map(([name, Icon]) => (
          <div
            key={name}
            className="flex flex-col items-center gap-1.5 rounded-xl border border-border p-3 text-center"
          >
            <Icon
              className="text-brand-600"
              style={{ width: args.iconSize, height: args.iconSize }}
              strokeWidth={args.strokeWidth}
            />
            <span className="latin-digits text-xs text-muted-foreground">{name}</span>
          </div>
        ))}
      </div>
    );
  },
};
