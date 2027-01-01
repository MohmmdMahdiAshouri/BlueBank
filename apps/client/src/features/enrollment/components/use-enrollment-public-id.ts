'use client';

import { useAppPathname } from '@/lib/navigation';
import { parseEnrollmentRoute } from '../steps';
import { useEnrollmentFixture } from './use-enrollment-fixture';

export function useEnrollmentPublicId(): string {
  const pathname = useAppPathname();
  const fixture = useEnrollmentFixture();
  const parsed = parseEnrollmentRoute(pathname);

  return parsed?.publicId ?? fixture?.draft?.enrollmentId ?? '';
}
