import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  canAccessEnrollmentStep,
  FIXTURE_PUBLIC_ID,
  getEnrollmentBackRoute,
  getEnrollmentStepRoute,
  isPreVerificationRoute,
  parseEnrollmentRoute,
} from './steps.ts';

describe('enrollment steps routing and guard', () => {
  it('builds and parses /enroll/[publicId]/[slug] routes', () => {
    // Arrange
    const route = getEnrollmentStepRoute(FIXTURE_PUBLIC_ID, 'OCCUPATION');

    // Act
    const parsed = parseEnrollmentRoute(route);
    const invalid = parseEnrollmentRoute('/enroll/phone');
    const unknownSlug = parseEnrollmentRoute(`/enroll/${FIXTURE_PUBLIC_ID}/unknown`);

    // Assert
    assert.equal(route, `/enroll/${FIXTURE_PUBLIC_ID}/job`);
    assert.deepEqual(parsed, { publicId: FIXTURE_PUBLIC_ID, step: 'OCCUPATION' });
    assert.equal(invalid, null);
    assert.equal(unknownSlug, null);
  });

  it('recognizes pre-verification routes accurately', () => {
    // Arrange
    const preRoutes = ['/enroll/overview', '/enroll/phone', '/enroll/otp'];
    const otherRoutes = ['/', `/enroll/${FIXTURE_PUBLIC_ID}/national-id`];

    // Act / Assert
    for (const route of preRoutes) {
      assert.equal(isPreVerificationRoute(route), true);
    }
    for (const route of otherRoutes) {
      assert.equal(isPreVerificationRoute(route), false);
    }
  });

  it('allows current and earlier steps and redirects future steps to server currentStep', () => {
    // Arrange
    const state = {
      publicId: FIXTURE_PUBLIC_ID,
      status: 'IN_PROGRESS' as const,
      currentStep: 'BIRTH_DATE' as const,
    };

    // Act
    const earlier = canAccessEnrollmentStep('NATIONAL_CODE', state);
    const current = canAccessEnrollmentStep('BIRTH_DATE', state);
    const future = canAccessEnrollmentStep('USERNAME', state);

    // Assert
    assert.deepEqual(earlier, { allowed: true });
    assert.deepEqual(current, { allowed: true });
    assert.deepEqual(future, {
      allowed: false,
      redirectTo: `/enroll/${FIXTURE_PUBLIC_ID}/birth-date`,
    });
  });

  it('restricts locked enrollments to the status route only', () => {
    // Arrange
    const lockedStatuses = ['PENDING_REVIEW', 'APPROVED', 'REJECTED'] as const;

    // Act / Assert
    for (const status of lockedStatuses) {
      const state = { publicId: FIXTURE_PUBLIC_ID, status, currentStep: 'COMPLETED' as const };
      assert.deepEqual(canAccessEnrollmentStep('COMPLETED', state), { allowed: true });
      assert.deepEqual(canAccessEnrollmentStep('NATIONAL_CODE', state), {
        allowed: false,
        redirectTo: `/enroll/${FIXTURE_PUBLIC_ID}/status`,
      });
    }
  });

  it('returns the expected back route for each step boundary', () => {
    // Arrange / Act / Assert
    assert.equal(getEnrollmentBackRoute(FIXTURE_PUBLIC_ID, 'NATIONAL_CODE'), '/enroll/otp');
    assert.equal(
      getEnrollmentBackRoute(FIXTURE_PUBLIC_ID, 'FULL_NAME'),
      `/enroll/${FIXTURE_PUBLIC_ID}/national-id`,
    );
    assert.equal(
      getEnrollmentBackRoute(FIXTURE_PUBLIC_ID, 'OCCUPATION'),
      `/enroll/${FIXTURE_PUBLIC_ID}/password`,
    );
    assert.equal(getEnrollmentBackRoute(FIXTURE_PUBLIC_ID, 'COMPLETED'), '/');
  });
});
