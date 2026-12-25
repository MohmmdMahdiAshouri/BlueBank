import { notFound } from 'next/navigation';
import { ComponentsShowcase } from '@/components/dev/components-showcase';
import { isFixturesEnabled } from '@/env';

export default function DevComponentsPage() {
  if (!isFixturesEnabled) {
    notFound();
  }

  return <ComponentsShowcase />;
}
