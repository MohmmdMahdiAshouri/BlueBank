import { AppShell } from '@/components/layout/app-shell';
import { BrandWordmark } from '@/components/brand/brand-wordmark';
import { Button } from '@/components/ui/button';
import { brand } from '@/config/brand';
import { AppLink } from '@/lib/navigation';

export default function HomePage() {
  return (
    <AppShell className="items-center justify-center gap-6 px-6 text-center">
      <BrandWordmark className="text-5xl" />
      <div className="flex flex-col gap-2">
        <h1 className="text-base font-bold leading-6 text-foreground">{brand.appName}</h1>
        <p className="text-sm leading-5 text-muted-foreground">{brand.tagline}</p>
      </div>
      <Button asChild variant="solid" size="lg" block>
        <AppLink href="/dev/components">مشاهده کامپوننت‌ها</AppLink>
      </Button>
    </AppShell>
  );
}
