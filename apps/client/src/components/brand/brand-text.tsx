'use client';

import type { ReactNode } from 'react';

export function BrandText({ children }: { children: ReactNode }) {
  return <span data-brand-text>{children}</span>;
}
