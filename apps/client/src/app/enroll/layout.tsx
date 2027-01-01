import { Suspense, type ReactNode } from 'react';
import { EnrollmentErrorHandler } from '@/features/enrollment/components/enrollment-error-handler';
import { EnrollmentLayout } from '@/features/enrollment/components/enrollment-layout';
import { EnrollmentRouteGuard } from '@/features/enrollment/components/enrollment-route-guard';

export default function EnrollLayout({ children }: { children: ReactNode }) {
  return (
    <EnrollmentLayout>
      <Suspense fallback={null}>
        <EnrollmentErrorHandler />
        <EnrollmentRouteGuard>{children}</EnrollmentRouteGuard>
      </Suspense>
    </EnrollmentLayout>
  );
}
