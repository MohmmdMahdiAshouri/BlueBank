'use client';

import { cva } from 'class-variance-authority';
import { Icons } from './icons';

export interface PasswordRuleItem {
  id: 'length' | 'letter' | 'digit';
  label: string;
  met: boolean;
}

export function evaluatePasswordRules(value: string): PasswordRuleItem[] {
  return [
    {
      id: 'length',
      label: 'بین ۸ تا ۶۴ کاراکتر',
      met: value.length >= 8 && value.length <= 64,
    },
    {
      id: 'letter',
      label: 'شامل حداقل یک حرف انگلیسی',
      met: /[A-Za-z]/.test(value),
    },
    {
      id: 'digit',
      label: 'شامل حداقل یک عدد',
      met: /\d/.test(value),
    },
  ];
}

export function isPasswordStrong(value: string): boolean {
  return evaluatePasswordRules(value).every((rule) => rule.met);
}

const ruleRowVariants = cva('flex items-center gap-2 text-xs leading-4 transition-colors', {
  variants: {
    met: {
      true: 'text-credit',
      false: 'text-muted-foreground',
    },
  },
  defaultVariants: {
    met: false,
  },
});

export interface PasswordRulesProps {
  value: string;
}

export function PasswordRules({ value }: PasswordRulesProps) {
  const rules = evaluatePasswordRules(value);

  return (
    <ul className="flex flex-col gap-2" aria-label="قوانین رمز عبور">
      {rules.map((rule) => (
        <li key={rule.id} className={ruleRowVariants({ met: rule.met })}>
          <Icons.ruleMet className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span>{rule.label}</span>
        </li>
      ))}
    </ul>
  );
}
