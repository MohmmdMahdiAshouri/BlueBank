import type { Meta, StoryObj } from '@storybook/nextjs';
import { useState } from 'react';
import { Field } from '@/components/ui/field';
import { Icons } from '@/components/ui/icons';
import { PasswordField } from '@/components/ui/password-field';
import { PasswordRules } from '@/components/ui/password-rules';

interface FieldStoryArgs {
  label: string;
  variant: 'default' | 'search';
  placeholder: string;
  hint: string;
  error: string;
  disabled: boolean;
  phoneValue: string;
  passwordValue: string;
  passwordRevealed: boolean;
  showRules: boolean;
}

const meta: Meta<FieldStoryArgs> = {
  title: 'UI/Field & Password',
  args: {
    label: 'شماره تلفن همراه',
    variant: 'default',
    placeholder: 'مانند: 0912 345 6789',
    hint: 'مثلاً: 09123456789',
    error: '',
    disabled: false,
    phoneValue: '09123456789',
    passwordValue: 'Neo123',
    passwordRevealed: false,
    showRules: true,
  },
  argTypes: {
    label: { control: 'text', description: 'برچسب فیلد اصلی' },
    variant: {
      control: { type: 'inline-radio' },
      options: ['default', 'search'],
      description: 'نوع ظاهری فیلد',
    },
    placeholder: { control: 'text' },
    hint: { control: 'text' },
    error: { control: 'text', description: 'متن خطا (در صورت پر بودن، حالت خطا فعال می‌شود)' },
    disabled: { control: 'boolean' },
    phoneValue: { control: 'text' },
    passwordValue: { control: 'text' },
    passwordRevealed: { control: 'boolean' },
    showRules: { control: 'boolean' },
  },
};

export default meta;

function FieldStatesDemo(args: FieldStoryArgs) {
  const [phone, setPhone] = useState(args.phoneValue);
  const [password, setPassword] = useState(args.passwordValue);

  return (
    <div className="mx-auto grid max-w-3xl gap-4 rounded-2xl border border-border bg-background p-6 md:grid-cols-2">
      <Field
        label={args.label}
        variant={args.variant}
        icon={
          args.variant === 'search' ? (
            <Icons.search className="size-5" strokeWidth={1.75} />
          ) : (
            <Icons.phone className="size-5" strokeWidth={1.75} />
          )
        }
        hint={args.hint || undefined}
        error={args.error || undefined}
      >
        {(props) => (
          <input
            {...props}
            disabled={args.disabled}
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            placeholder={args.placeholder}
            dir={phone && args.variant === 'default' ? 'ltr' : 'rtl'}
            className={`${props.className} ${args.variant === 'default' ? 'text-end' : ''}`}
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
            disabled={args.disabled}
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
        {(props) => <input {...props} disabled={args.disabled} placeholder="جستجوی شغل" />}
      </Field>

      <div className="flex flex-col gap-3">
        <PasswordField
          key={String(args.passwordRevealed)}
          label="رمز عبور"
          disabled={args.disabled}
          defaultRevealed={args.passwordRevealed}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        {args.showRules ? <PasswordRules value={password} /> : null}
      </div>
    </div>
  );
}

export const AllStates: StoryObj<FieldStoryArgs> = {
  render: (args) => (
    <FieldStatesDemo
      key={`${args.phoneValue}|${args.passwordValue}|${String(args.passwordRevealed)}`}
      {...args}
    />
  ),
};
