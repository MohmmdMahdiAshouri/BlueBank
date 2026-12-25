'use client';

import NextLink from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import type { ComponentProps } from 'react';

export function AppLink(props: ComponentProps<typeof NextLink>) {
  return <NextLink {...props} />;
}

export function useAppRouter() {
  return useRouter();
}

export function useAppPathname(): string {
  return usePathname();
}

export function useAppSearchParams(): URLSearchParams {
  return useSearchParams();
}
