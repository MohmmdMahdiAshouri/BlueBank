import type { Meta, StoryObj } from '@storybook/nextjs';
import { Button } from '@/components/ui/button';
import { NextButton } from '@/components/ui/next-button';
import { PrimaryButton } from '@/components/ui/primary-button';

interface ButtonStoryArgs {
  children: string;
  variant: 'solid' | 'soft' | 'outline' | 'quiet' | 'danger';
  size: 'lg' | 'md' | 'sm' | 'fab';
  block: boolean;
  disabled: boolean;
}

const meta: Meta<ButtonStoryArgs> = {
  title: 'UI/Button',
  args: {
    children: 'شروع می‌کنم',
    variant: 'solid',
    size: 'md',
    block: false,
    disabled: false,
  },
  argTypes: {
    children: { control: 'text', description: 'متن دکمه' },
    variant: {
      control: 'select',
      options: ['solid', 'soft', 'outline', 'quiet', 'danger'],
    },
    size: {
      control: 'select',
      options: ['lg', 'md', 'sm', 'fab'],
    },
    block: { control: 'boolean' },
    disabled: { control: 'boolean' },
  },
};

export default meta;
type Story = StoryObj<ButtonStoryArgs>;

export const Playground: Story = {
  render: (args) => (
    <div className="mx-auto flex max-w-sm justify-center rounded-2xl border border-border bg-background p-6">
      <Button {...args} />
    </div>
  ),
};

interface VariantsMatrixArgs extends ButtonStoryArgs {
  nextMark: 'arrow' | 'check' | 'send';
}

export const VariantsAndSizes: StoryObj<VariantsMatrixArgs> = {
  args: {
    nextMark: 'arrow',
  },
  argTypes: {
    nextMark: {
      control: { type: 'inline-radio' },
      options: ['arrow', 'check', 'send'],
      description: 'آیکون دکمه دایره‌ای ادامه',
    },
  },
  render: (args) => (
    <div className="mx-auto flex max-w-2xl flex-col gap-5 rounded-2xl border border-border bg-background p-6">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="solid" size="lg" disabled={args.disabled}>
          Solid lg
        </Button>
        <Button variant="solid" size="md" disabled={args.disabled}>
          Solid md
        </Button>
        <Button variant="solid" size="sm" disabled={args.disabled}>
          Solid sm
        </Button>
        <Button variant="solid" size="md" disabled>
          Disabled
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="soft" size="md" disabled={args.disabled}>
          Soft
        </Button>
        <Button variant="outline" size="md" disabled={args.disabled}>
          Outline
        </Button>
        <Button variant="quiet" size="sm" disabled={args.disabled}>
          Quiet
        </Button>
        <Button variant="danger" size="md" disabled={args.disabled}>
          Danger
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <div className="w-64">
          <PrimaryButton disabled={args.disabled}>{args.children}</PrimaryButton>
        </div>
        <NextButton mark={args.nextMark} label="ادامه" disabled={args.disabled} />
        <NextButton mark="check" label="تایید" disabled={args.disabled} />
        <NextButton mark="send" label="ارسال" disabled={args.disabled} />
        <NextButton disabled label="غیرفعال" />
      </div>
    </div>
  ),
};
