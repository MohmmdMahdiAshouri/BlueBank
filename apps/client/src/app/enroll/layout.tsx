import { Suspense, type ReactNode } from 'react';
import { EnrollmentLayout } from '@/features/enrollment/components/enrollment-layout';
import { EnrollmentRouteGuard } from '@/features/enrollment/components/enrollment-route-guard';

export default function EnrollLayout({ children }: { children: ReactNode }) {
  return (
    <EnrollmentLayout>
      <Suspense fallback={null}>
        <EnrollmentRouteGuard>{children}</EnrollmentRouteGuard>
      </Suspense>
    </EnrollmentLayout>
  );
}
