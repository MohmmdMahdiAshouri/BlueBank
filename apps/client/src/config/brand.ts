import { env } from '@/env';

export interface BrandConfig {
  readonly appName: string;
  readonly shortName: string;
  readonly wordmark: string;
  readonly cardName: string;
  readonly supportName: string;
  readonly tagline: string;
  readonly supportPhone: string;
}

export const brand: BrandConfig = {
  appName: env.NEXT_PUBLIC_BRAND_APP_NAME,
  shortName: env.NEXT_PUBLIC_BRAND_SHORT_NAME,
  wordmark: env.NEXT_PUBLIC_BRAND_WORDMARK,
  cardName: env.NEXT_PUBLIC_BRAND_CARD_NAME,
  supportName: env.NEXT_PUBLIC_BRAND_SUPPORT_NAME,
  tagline: env.NEXT_PUBLIC_BRAND_TAGLINE,
  supportPhone: env.NEXT_PUBLIC_BRAND_SUPPORT_PHONE,
};
