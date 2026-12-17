import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../../common/exceptions/app.exception';
import { EnrollmentStateMachineService } from './enrollment-state-machine.service';
import { toEnrollmentState } from '../schemas/enrollment-state.schema';
import { Enrollment } from '../entities/enrollment.entity';
import { ENROLLMENT_STEPS, EnrollmentStatus, EnrollmentStep } from '../entities/enrollment.enums';
import { Occupation } from '../entities/occupation.entity';

const NOW = new Date('2026-12-10T12:00:00.000Z');
const BEFORE_NOW = new Date('2026-12-10T11:59:59.999Z');
const AFTER_NOW = new Date('2026-12-10T12:00:00.001Z');

function createEnrollment(overrides: Partial<Enrollment> = {}): Enrollment {
  const enrollment = new Enrollment();
  enrollment.id = '1';
  enrollment.publicId = '0195a3d4-7c1b-7000-8000-000000000001';
  enrollment.phoneNumber = '09123456789';
  enrollment.expiresAt = AFTER_NOW;
  enrollment.status = EnrollmentStatus.INITIAL;
  enrollment.currentStep = EnrollmentStep.NATIONAL_CODE;
  enrollment.version = 1;
  enrollment.createdAt = new Date('2026-12-09T12:00:00.000Z');
  enrollment.updatedAt = null;
  enrollment.createdBy = null;
  enrollment.updatedBy = null;
  Object.assign(enrollment, overrides);
  return enrollment;
}

describe('EnrollmentStateMachineService & toEnrollmentState', () => {
  const stateMachine = new EnrollmentStateMachineService();

  describe('expireIfDue', () => {
    const cases: Array<{
      status: EnrollmentStatus;
      expiresAt: Date;
      label: string;
      expectedExpired: boolean;
      expectedStatus: EnrollmentStatus;
    }> = [
      {
        status: EnrollmentStatus.INITIAL,
        expiresAt: AFTER_NOW,
        label: 'just before expiresAt',
        expectedExpired: false,
        expectedStatus: EnrollmentStatus.INITIAL,
      },
      {
        status: EnrollmentStatus.INITIAL,
        expiresAt: NOW,
        label: 'at expiresAt',
        expectedExpired: true,
        expectedStatus: EnrollmentStatus.EXPIRED,
      },
      {
        status: EnrollmentStatus.INITIAL,
        expiresAt: BEFORE_NOW,
        label: 'after expiresAt',
        expectedExpired: true,
        expectedStatus: EnrollmentStatus.EXPIRED,
      },
      {
        status: EnrollmentStatus.IN_PROGRESS,
        expiresAt: AFTER_NOW,
        label: 'just before expiresAt',
        expectedExpired: false,
        expectedStatus: EnrollmentStatus.IN_PROGRESS,
      },
      {
        status: EnrollmentStatus.IN_PROGRESS,
        expiresAt: NOW,
        label: 'at expiresAt',
        expectedExpired: true,
        expectedStatus: EnrollmentStatus.EXPIRED,
      },
      {
        status: EnrollmentStatus.IN_PROGRESS,
        expiresAt: BEFORE_NOW,
        label: 'after expiresAt',
        expectedExpired: true,
        expectedStatus: EnrollmentStatus.EXPIRED,
      },
      {
        status: EnrollmentStatus.PENDING_REVIEW,
        expiresAt: AFTER_NOW,
        label: 'just before expiresAt',
        expectedExpired: false,
        expectedStatus: EnrollmentStatus.PENDING_REVIEW,
      },
      {
        status: EnrollmentStatus.PENDING_REVIEW,
        expiresAt: NOW,
        label: 'at expiresAt',
        expectedExpired: false,
        expectedStatus: EnrollmentStatus.PENDING_REVIEW,
      },
      {
        status: EnrollmentStatus.PENDING_REVIEW,
        expiresAt: BEFORE_NOW,
        label: 'after expiresAt',
        expectedExpired: false,
        expectedStatus: EnrollmentStatus.PENDING_REVIEW,
      },
      {
        status: EnrollmentStatus.EXPIRED,
        expiresAt: BEFORE_NOW,
        label: 'after expiresAt',
        expectedExpired: false,
        expectedStatus: EnrollmentStatus.EXPIRED,
      },
      {
        status: EnrollmentStatus.REJECTED,
        expiresAt: BEFORE_NOW,
        label: 'after expiresAt',
        expectedExpired: false,
        expectedStatus: EnrollmentStatus.REJECTED,
      },
      {
        status: EnrollmentStatus.APPROVED,
        expiresAt: BEFORE_NOW,
        label: 'after expiresAt',
        expectedExpired: false,
        expectedStatus: EnrollmentStatus.APPROVED,
      },
    ];

    for (const scenario of cases) {
      it(`${scenario.status} (${scenario.label}) returns ${String(scenario.expectedExpired)}`, () => {
        // Arrange
        const enrollment = createEnrollment({
          status: scenario.status,
          expiresAt: scenario.expiresAt,
        });

        // Act
        const result = stateMachine.expireIfDue(enrollment, NOW);

        // Assert
        assert.equal(result, scenario.expectedExpired);
        assert.equal(enrollment.status, scenario.expectedStatus);
      });
    }
  });

  describe('executeStep guards (apply never runs when rejected)', () => {
    const guardCases: Array<{
      name: string;
      enrollment: () => Enrollment;
      step: EnrollmentStep;
      expectedStatus: number;
      expectedCode: string;
      expectedDetails?: Record<string, unknown>;
    }> = [
      {
        name: 'rejects EXPIRED enrollment with 410 ENROLLMENT_EXPIRED',
        enrollment: () =>
          createEnrollment({
            status: EnrollmentStatus.EXPIRED,
            expiresAt: AFTER_NOW,
          }),
        step: EnrollmentStep.NATIONAL_CODE,
        expectedStatus: HttpStatus.GONE,
        expectedCode: 'ENROLLMENT_EXPIRED',
      },
      {
        name: 'rejects INITIAL at expiresAt with 410 ENROLLMENT_EXPIRED',
        enrollment: () =>
          createEnrollment({
            status: EnrollmentStatus.INITIAL,
            expiresAt: NOW,
          }),
        step: EnrollmentStep.NATIONAL_CODE,
        expectedStatus: HttpStatus.GONE,
        expectedCode: 'ENROLLMENT_EXPIRED',
      },
      {
        name: 'rejects IN_PROGRESS past expiresAt with 410 ENROLLMENT_EXPIRED',
        enrollment: () =>
          createEnrollment({
            status: EnrollmentStatus.IN_PROGRESS,
            currentStep: EnrollmentStep.FULL_NAME,
            expiresAt: BEFORE_NOW,
          }),
        step: EnrollmentStep.FULL_NAME,
        expectedStatus: HttpStatus.GONE,
        expectedCode: 'ENROLLMENT_EXPIRED',
      },
      {
        name: 'rejects PENDING_REVIEW even past expiresAt with 409 ENROLLMENT_LOCKED',
        enrollment: () =>
          createEnrollment({
            status: EnrollmentStatus.PENDING_REVIEW,
            currentStep: EnrollmentStep.COMPLETED,
            expiresAt: BEFORE_NOW,
          }),
        step: EnrollmentStep.VIDEO_VERIFICATION,
        expectedStatus: HttpStatus.CONFLICT,
        expectedCode: 'ENROLLMENT_LOCKED',
      },
      {
        name: 'rejects APPROVED even past expiresAt with 409 ENROLLMENT_LOCKED',
        enrollment: () =>
          createEnrollment({
            status: EnrollmentStatus.APPROVED,
            currentStep: EnrollmentStep.COMPLETED,
            expiresAt: BEFORE_NOW,
          }),
        step: EnrollmentStep.OCCUPATION,
        expectedStatus: HttpStatus.CONFLICT,
        expectedCode: 'ENROLLMENT_LOCKED',
      },
      {
        name: 'rejects REJECTED even past expiresAt with 409 ENROLLMENT_LOCKED',
        enrollment: () =>
          createEnrollment({
            status: EnrollmentStatus.REJECTED,
            currentStep: EnrollmentStep.COMPLETED,
            expiresAt: BEFORE_NOW,
          }),
        step: EnrollmentStep.OCCUPATION,
        expectedStatus: HttpStatus.CONFLICT,
        expectedCode: 'ENROLLMENT_LOCKED',
      },
      {
        name: 'rejects COMPLETED marker step with 409 ENROLLMENT_STEP_NOT_ALLOWED',
        enrollment: () =>
          createEnrollment({
            status: EnrollmentStatus.IN_PROGRESS,
            currentStep: EnrollmentStep.VIDEO_VERIFICATION,
          }),
        step: EnrollmentStep.COMPLETED,
        expectedStatus: HttpStatus.CONFLICT,
        expectedCode: 'ENROLLMENT_STEP_NOT_ALLOWED',
        expectedDetails: { currentStep: EnrollmentStep.VIDEO_VERIFICATION },
      },
      {
        name: 'rejects step after currentStep with 409 ENROLLMENT_STEP_NOT_ALLOWED and details',
        enrollment: () =>
          createEnrollment({
            status: EnrollmentStatus.INITIAL,
            currentStep: EnrollmentStep.NATIONAL_CODE,
          }),
        step: EnrollmentStep.FULL_NAME,
        expectedStatus: HttpStatus.CONFLICT,
        expectedCode: 'ENROLLMENT_STEP_NOT_ALLOWED',
        expectedDetails: { currentStep: EnrollmentStep.NATIONAL_CODE },
      },
    ];

    for (const scenario of guardCases) {
      it(scenario.name, () => {
        // Arrange
        const enrollment = scenario.enrollment();
        const initialStatus = enrollment.status;
        const initialStep = enrollment.currentStep;
        const applyMock = mock.fn(() => undefined);
        let caughtError: unknown;

        // Act
        try {
          stateMachine.executeStep(enrollment, scenario.step, NOW, applyMock);
          assert.fail('Expected executeStep to throw AppException');
        } catch (error) {
          caughtError = error;
        }

        // Assert
        assert.equal(applyMock.mock.callCount(), 0);
        assert.equal(enrollment.status, initialStatus);
        assert.equal(enrollment.currentStep, initialStep);
        assert.ok(caughtError instanceof AppException);
        assert.equal(caughtError.getStatus(), scenario.expectedStatus);
        assert.equal(caughtError.code, scenario.expectedCode);
        assert.deepEqual(caughtError.details, scenario.expectedDetails);
      });
    }
  });

  describe('executeStep transitions', () => {
    const stepAdvanceCases = ENROLLMENT_STEPS.slice(0, -1).map((step, index) => ({
      step,
      initialStatus: index === 0 ? EnrollmentStatus.INITIAL : EnrollmentStatus.IN_PROGRESS,
      expectedStatus:
        ENROLLMENT_STEPS[index + 1] === EnrollmentStep.COMPLETED
          ? EnrollmentStatus.PENDING_REVIEW
          : EnrollmentStatus.IN_PROGRESS,
      expectedNextStep: ENROLLMENT_STEPS[index + 1],
    }));

    for (const scenario of stepAdvanceCases) {
      it(`advances ${scenario.initialStatus}/${scenario.step} -> ${scenario.expectedStatus}/${scenario.expectedNextStep}`, () => {
        // Arrange
        const enrollment = createEnrollment({
          status: scenario.initialStatus,
          currentStep: scenario.step,
        });
        const events: string[] = [];

        // Act
        stateMachine.executeStep(enrollment, scenario.step, NOW, () => {
          events.push(`applied:${enrollment.status}:${enrollment.currentStep}`);
        });

        // Assert
        assert.deepEqual(events, [`applied:${scenario.initialStatus}:${scenario.step}`]);
        assert.equal(enrollment.status, scenario.expectedStatus);
        assert.equal(enrollment.currentStep, scenario.expectedNextStep);
      });
    }

    it('keeps currentStep unchanged when editing an earlier step', () => {
      // Arrange
      const enrollment = createEnrollment({
        status: EnrollmentStatus.IN_PROGRESS,
        currentStep: EnrollmentStep.USERNAME,
      });
      const applyMock = mock.fn(() => {
        enrollment.firstName = 'علی';
      });

      // Act
      stateMachine.executeStep(enrollment, EnrollmentStep.FULL_NAME, NOW, applyMock);

      // Assert
      assert.equal(applyMock.mock.callCount(), 1);
      assert.equal(enrollment.firstName, 'علی');
      assert.equal(enrollment.status, EnrollmentStatus.IN_PROGRESS);
      assert.equal(enrollment.currentStep, EnrollmentStep.USERNAME);
    });

    it('throws plain Error on illegal transition in transition table', () => {
      // Arrange
      const illegalCases: Array<[EnrollmentStatus, EnrollmentStatus]> = [
        [EnrollmentStatus.INITIAL, EnrollmentStatus.PENDING_REVIEW],
        [EnrollmentStatus.IN_PROGRESS, EnrollmentStatus.INITIAL],
        [EnrollmentStatus.PENDING_REVIEW, EnrollmentStatus.EXPIRED],
        [EnrollmentStatus.EXPIRED, EnrollmentStatus.INITIAL],
      ];
      const transitionTo = (
        stateMachine as unknown as {
          transitionTo: (enrollment: Enrollment, nextStatus: EnrollmentStatus) => void;
        }
      ).transitionTo.bind(stateMachine);
      const caughtErrors: unknown[] = [];

      // Act
      for (const [from, to] of illegalCases) {
        const enrollment = createEnrollment({ status: from });
        try {
          transitionTo(enrollment, to);
          assert.fail(`Expected transition ${from} -> ${to} to throw`);
        } catch (error) {
          caughtErrors.push(error);
        }
      }

      // Assert
      for (const error of caughtErrors) {
        assert.ok(error instanceof Error);
        assert.equal(error instanceof AppException, false);
        assert.match(error.message, /Illegal enrollment status transition/);
      }
    });
  });

  describe('toEnrollmentState', () => {
    it('returns only publicId, status, currentStep, and ISO expiresAt without leaking hidden fields', () => {
      // Arrange
      const enrollment = createEnrollment({
        id: '42',
        version: 3,
        phoneNumber: '09123456789',
        nationalCode: '1234567890',
        firstName: 'Ali',
        lastName: 'Rezaei',
        birthDate: '1995-05-10',
        referralCode: 'REF123',
        username: 'ali_rezaei',
        passwordHash: '$argon2id$secret',
        occupation: Object.assign(new Occupation(), {
          id: '9',
          code: 'ENGINEER',
          title: 'مهندس',
          category: 'مشاغل آزاد، تخصصی و فنی',
        }),
        videoKey: 'videos/secret.mp4',
      });

      // Act
      const dto = toEnrollmentState(enrollment);

      // Assert
      assert.deepEqual(dto, {
        publicId: '0195a3d4-7c1b-7000-8000-000000000001',
        status: EnrollmentStatus.INITIAL,
        currentStep: EnrollmentStep.NATIONAL_CODE,
        expiresAt: AFTER_NOW.toISOString(),
      });
      assert.deepEqual(Object.keys(dto).sort(), ['currentStep', 'expiresAt', 'publicId', 'status']);
      assert.equal('id' in dto, false);
      assert.equal('version' in dto, false);
      assert.equal('phoneNumber' in dto, false);
      assert.equal('passwordHash' in dto, false);
      assert.equal('videoKey' in dto, false);
    });
  });
});
