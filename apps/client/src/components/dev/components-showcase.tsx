'use client';

import { useState, type CSSProperties, type ReactNode } from 'react';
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
import { Field } from '@/components/ui/field';
import { Icons } from '@/components/ui/icons';
import { JalaliDateWheel } from '@/components/ui/jalali-date-wheel';
import { NextButton } from '@/components/ui/next-button';
import { OtpInput } from '@/components/ui/otp-input';
import { PasswordField } from '@/components/ui/password-field';
import { PasswordRules } from '@/components/ui/password-rules';
import { PrimaryButton } from '@/components/ui/primary-button';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { StepList, type StepListItem } from '@/components/ui/step-list';
import { Switch } from '@/components/ui/switch';
import { brand } from '@/config/brand';
import { formatJalaliDate, type JalaliDate } from '@/lib/jalali';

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

const PINNED_REFERENCE_DATE = new Date('2026-04-01T12:00:00Z');

const DEMO_STEPS: StepListItem[] = [
  {
    id: 'account',
    title: 'ساخت حساب کاربری',
    description: 'در این مرحله اطلاعات خودتان را وارد می‌کنید و رمز عبور انتخاب می‌کنید.',
    status: 'active',
  },
  { id: 'kyc', title: 'شناسایی هویت شما', status: 'pending' },
  {
    id: 'review',
    title: (
      <>
        بررسی اطلاعات شما توسط <BrandText>{brand.shortName}</BrandText>
      </>
    ),
    status: 'pending',
  },
  {
    id: 'card',
    title: (
      <>
        سفارش رایگان <BrandText>{brand.cardName}</BrandText>
      </>
    ),
    status: 'done',
  },
];

const ICON_ENTRIES = Object.entries(Icons) as Array<
  [keyof typeof Icons, (typeof Icons)[keyof typeof Icons]]
>;

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4 rounded-2xl border border-border bg-background p-5">
      <h2 className="text-base font-bold leading-6 text-foreground">{title}</h2>
      {children}
    </section>
  );
}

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

function TokenColumn({ label, dark }: { label: string; dark: boolean }) {
  return (
    <div
      data-theme-preview={dark ? 'dark' : 'light'}
      style={dark ? undefined : LIGHT_PREVIEW_VARS}
      className={`${dark ? 'dark' : ''} rounded-2xl border border-border bg-background p-4 text-foreground`}
    >
      <p className="mb-3 text-sm font-semibold">{label}</p>
      <div className="grid grid-cols-2 gap-2">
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

export function ComponentsShowcase() {
  const [phone, setPhone] = useState('09123456789');
  const [otp, setOtp] = useState('123');
  const [password, setPassword] = useState('Neo123');
  const [accepted, setAccepted] = useState(false);
  const [birthDate, setBirthDate] = useState<JalaliDate>({ year: 1380, month: 1, day: 1 });
  const [dialogOpen, setDialogOpen] = useState(false);

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-8">
      <header className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border bg-background p-5">
        <div className="flex flex-col gap-1">
          <BrandWordmark />
          <h1 className="text-base font-bold text-foreground">
            نمایشگر سیستم طراحی و کامپوننت‌ها (<BrandText>{brand.appName}</BrandText>)
          </h1>
          <p className="text-xs text-muted-foreground">
            این صفحه فقط در محیط توسعه یا با{' '}
            <span className="latin-digits">NEXT_PUBLIC_FIXTURES=1</span> در دسترس است.
          </p>
        </div>
        <ThemeToggle />
      </header>

      <Section title="۱. توکن‌های رنگ (روشن و تاریک کنار هم)">
        <div className="grid gap-4 md:grid-cols-2">
          <TokenColumn label="تم روشن (Light)" dark={false} />
          <TokenColumn label="تم تاریک (Dark)" dark />
        </div>
      </Section>

      <Section title="۲. مقیاس تایپوگرافی و ارقام">
        <div className="flex flex-col gap-3">
          <p className="text-base font-bold leading-6">تیتر صفحه (۱۶ / ۷۰۰ / ۲۴): بازکردن حساب</p>
          <p className="text-[var(--text-app-bar)] font-semibold leading-[1.5]">
            تیتر هدر (۱۵.۲ / ۶۰۰ / ۲۲.۸): ساخت حساب کاربری
          </p>
          <p className="text-sm font-medium leading-5">
            عنوان مرحله (۱۴ / ۵۰۰ / ۲۰): شماره تلفن همراه خود را وارد کنید
          </p>
          <p className="text-sm font-semibold leading-5">برچسب دکمه (۱۴ / ۶۰۰ / ۲۰): شروع می‌کنم</p>
          <p className="text-sm font-normal leading-5">
            متن ورودی و راهنما (۱۴ / ۴۰۰ / ۲۰): ارقام فارسی پیش‌فرض 09123456789
          </p>
          <p className="text-[var(--text-link)] font-medium leading-[1.5] text-brand-600">
            لینک (۱۲.۸ / ۵۰۰ / ۱۹.۲): قوانین و شرایط
          </p>
          <p className="text-xs font-normal leading-4 text-muted-foreground">
            توضیح و کپشن (۱۲ / ۴۰۰ / ۱۶): تکمیل مراحل زیر، فقط چند دقیقه زمان دارد
          </p>
          <p className="latin-digits text-sm font-semibold text-foreground" dir="ltr">
            latin-digits: zahra_m · 09123456789 · NEO2026
          </p>
        </div>
      </Section>

      <Section title="۳. دکمه‌ها (Button / PrimaryButton / NextButton)">
        <div className="grid gap-3 md:grid-cols-2">
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="solid" size="lg">
              Solid lg
            </Button>
            <Button variant="solid" size="md">
              Solid md
            </Button>
            <Button variant="solid" size="sm">
              Solid sm
            </Button>
            <Button variant="solid" size="md" disabled>
              Disabled
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="soft" size="md">
              Soft
            </Button>
            <Button variant="outline" size="md">
              Outline
            </Button>
            <Button variant="quiet" size="sm">
              Quiet
            </Button>
            <Button variant="danger" size="md">
              Danger
            </Button>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <div className="w-64">
            <PrimaryButton>شروع می‌کنم</PrimaryButton>
          </div>
          <NextButton label="مرحله بعد" />
          <NextButton mark="check" label="تایید" />
          <NextButton mark="send" label="ارسال" />
          <NextButton disabled label="غیرفعال" />
        </div>
      </Section>

      <Section title="۴. فیلدها، رمز عبور و قوانین">
        <div className="grid gap-4 md:grid-cols-2">
          <Field
            label="شماره تلفن همراه"
            icon={<Icons.phone className="size-5" strokeWidth={1.75} />}
            hint="مثلاً: 09123456789"
          >
            {(props) => (
              <input
                {...props}
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                placeholder="مانند: 0912 345 6789"
                dir="ltr"
                className={`${props.className} text-end`}
              />
            )}
          </Field>

          <Field
            label="کد ملی"
            icon={<Icons.nationalId className="size-5" />}
            error="کد ملی معتبر نیست."
          >
            {(props) => (
              <input
                {...props}
                defaultValue="1234567890"
                dir="ltr"
                className={`${props.className} text-end`}
              />
            )}
          </Field>

          <Field
            label="جستجوی شغل"
            variant="search"
            icon={<Icons.search className="size-5" strokeWidth={1.75} />}
          >
            {(props) => <input {...props} placeholder="جستجوی شغل" />}
          </Field>

          <div className="flex flex-col gap-3">
            <PasswordField
              label="رمز عبور"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
            <PasswordRules value={password} />
          </div>
        </div>
      </Section>

      <Section title="۵. کد تایید (OTP)">
        <div className="grid gap-4 md:grid-cols-3">
          <div>
            <p className="mb-2 text-xs text-muted-foreground">فعال / خالی</p>
            <OtpInput value="" onChange={() => undefined} forceActive />
          </div>
          <div>
            <p className="mb-2 text-xs text-muted-foreground">در حال ورود</p>
            <OtpInput value={otp} onChange={setOtp} />
          </div>
          <div>
            <p className="mb-2 text-xs text-muted-foreground">خطا</p>
            <OtpInput value="123456" onChange={() => undefined} error />
          </div>
        </div>
      </Section>

      <Section title="۶. سوییچ، جداکننده و اسکلتون">
        <div className="flex flex-wrap items-center gap-6">
          <label className="flex items-center gap-3 text-xs">
            <Switch checked={accepted} onCheckedChange={setAccepted} />
            <span>قوانین و شرایط را قبول می‌کنم ({accepted ? 'فعال' : 'غیرفعال'})</span>
          </label>
          <Switch checked={false} disabled aria-label="غیرفعال" />
          <Switch checked disabled aria-label="فعال غیرقابل تغییر" />
        </div>
        <Separator />
        <div className="flex flex-col gap-2">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-14 w-full" />
        </div>
      </Section>

      <Section title="۷. هدر، شیت پشتیبانی، دیالوگ تایید و لیست مراحل">
        <div className="rounded-xl border border-border">
          <AppHeader title="ساخت حساب کاربری" back={() => undefined} />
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
          <ConfirmDialog
            open={dialogOpen}
            onOpenChange={setDialogOpen}
            icon={<Icons.video className="size-6" strokeWidth={1.75} />}
            title="بررسی ویدیو"
            description="در صورت درست بودن موارد زیر، ویدیو خود را ارسال کنید"
            confirmLabel="تایید و ارسال"
            cancelLabel="دوباره بررسی می‌کنم"
            onConfirm={() => setDialogOpen(false)}
          >
            <ul className="flex flex-col gap-1 text-xs text-muted-foreground">
              <li>صدا واضح و رسا است</li>
              <li>چهره مقابل دوربین است</li>
              <li>نور مناسب است</li>
            </ul>
          </ConfirmDialog>

          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <SupportButton />
            <span>دکمه پشتیبانی</span>
          </div>
        </div>

        <Separator />

        <div className="max-w-sm">
          <StepList items={DEMO_STEPS} />
        </div>
      </Section>

      <Section title="۸. چرخ انتخاب تاریخ جلالی">
        <div className="mx-auto flex w-full max-w-sm flex-col gap-3">
          <p className="text-center text-sm font-medium text-foreground">
            تاریخ انتخاب‌شده: {formatJalaliDate(birthDate)}
          </p>
          <JalaliDateWheel
            value={birthDate}
            onChange={setBirthDate}
            referenceDate={PINNED_REFERENCE_DATE}
          />
        </div>
      </Section>

      <Section title="۹. رجیستری آیکون‌ها">
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-5 md:grid-cols-6">
          {ICON_ENTRIES.map(([name, Icon]) => (
            <div
              key={name}
              className="flex flex-col items-center gap-1.5 rounded-xl border border-border p-3 text-center"
            >
              <Icon className="size-5 text-brand-600" strokeWidth={1.75} />
              <span className="latin-digits text-xs text-muted-foreground">{name}</span>
            </div>
          ))}
        </div>
      </Section>
    </main>
  );
}
