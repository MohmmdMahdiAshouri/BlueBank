import { Suspense } from 'react';
import { WelcomeScreen } from '@/features/enrollment/components/welcome-screen';

export default function HomePage() {
  return (
    <Suspense fallback={null}>
      <WelcomeScreen />
    </Suspense>
  );
}
