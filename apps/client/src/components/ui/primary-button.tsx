'use client';

import { Button, type ButtonProps } from './button';

export type PrimaryButtonProps = Omit<ButtonProps, 'variant' | 'size' | 'block'>;

export function PrimaryButton({ type = 'button', ...props }: PrimaryButtonProps) {
  return <Button variant="solid" size="lg" block type={type} {...props} />;
}
