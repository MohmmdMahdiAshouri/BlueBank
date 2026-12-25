import { env } from '@/env';
import type { EnrollmentService } from './enrollment-service';
import { HttpEnrollmentService } from './http-enrollment-service';
import { MockEnrollmentService } from './mock-enrollment-service';
import type { EnrollmentScenario } from './types';

const mockInstance = new MockEnrollmentService();
const httpInstance = new HttpEnrollmentService();

export const enrollmentService: EnrollmentService =
  env.NEXT_PUBLIC_ENROLLMENT_SERVICE === 'http' ? httpInstance : mockInstance;

export function setMockEnrollmentScenario(scenario: EnrollmentScenario): void {
  if (env.NEXT_PUBLIC_ENROLLMENT_SERVICE !== 'http') {
    mockInstance.setScenario(scenario);
  }
}

export { MOCK_TEST_DATA } from './mock-enrollment-service';
export type { EnrollmentService } from './enrollment-service';
export * from './types';
