'use client';

import { Button, type ButtonProps } from './button';
import { Icons } from './icons';

export interface NextButtonProps extends Omit<ButtonProps, 'variant' | 'size' | 'children'> {
  label?: string;
  mark?: 'arrow' | 'check' | 'send';
}

export function NextButton({
  label = 'ادامه',
  mark = 'arrow',
  type = 'submit',
  ...props
}: NextButtonProps) {
  const Icon = mark === 'check' ? Icons.check : mark === 'send' ? Icons.sendUp : Icons.next;

  return (
    <Button variant="solid" size="fab" type={type} aria-label={label} {...props}>
      <Icon className="size-6" strokeWidth={2} aria-hidden="true" />
    </Button>
  );
}
