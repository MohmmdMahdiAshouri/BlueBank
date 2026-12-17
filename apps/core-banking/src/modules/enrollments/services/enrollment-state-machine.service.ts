import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '../../../common/exceptions/app.exception';
import { Enrollment } from '../entities/enrollment.entity';
import {
  ENROLLMENT_STATUS_TRANSITIONS,
  ENROLLMENT_STEPS,
  EnrollmentStatus,
  EnrollmentStep,
  EXPIRABLE_STATUSES,
} from '../entities/enrollment.enums';

@Injectable()
export class EnrollmentStateMachineService {
  expireIfDue(enrollment: Enrollment, now: Date): boolean {
    if (!EXPIRABLE_STATUSES.includes(enrollment.status)) {
      return false;
    }

    if (enrollment.expiresAt.getTime() > now.getTime()) {
      return false;
    }

    this.transitionTo(enrollment, EnrollmentStatus.EXPIRED);
    return true;
  }

  approve(enrollment: Enrollment): void {
    if (enrollment.status !== EnrollmentStatus.PENDING_REVIEW) {
      throw new AppException(
        'ENROLLMENT_NOT_PENDING_REVIEW',
        HttpStatus.CONFLICT,
        'تنها پرونده‌های در انتظار بررسی قابل تایید نهایی هستند',
      );
    }

    this.transitionTo(enrollment, EnrollmentStatus.APPROVED);
  }

  executeStep(enrollment: Enrollment, step: EnrollmentStep, now: Date, apply: () => void): void {
    this.assertCanExecuteStep(enrollment, step, now);
    apply();
    this.resolveNextState(enrollment, step);
  }

  assertCanExecuteStep(enrollment: Enrollment, step: EnrollmentStep, now: Date): void {
    if (
      enrollment.status === EnrollmentStatus.EXPIRED ||
      (EXPIRABLE_STATUSES.includes(enrollment.status) &&
        enrollment.expiresAt.getTime() <= now.getTime())
    ) {
      throw new AppException(
        'ENROLLMENT_EXPIRED',
        HttpStatus.GONE,
        'مهلت تکمیل پرونده ثبت‌نام به پایان رسیده است',
      );
    }

    if (enrollment.status === EnrollmentStatus.PENDING_REVIEW) {
      throw new AppException(
        'ENROLLMENT_LOCKED',
        HttpStatus.CONFLICT,
        'پرونده ثبت‌نام در حال بررسی است و امکان ویرایش آن وجود ندارد',
      );
    }

    if (
      enrollment.status === EnrollmentStatus.APPROVED ||
      enrollment.status === EnrollmentStatus.REJECTED
    ) {
      throw new AppException(
        'ENROLLMENT_LOCKED',
        HttpStatus.CONFLICT,
        'پرونده ثبت‌نام نهایی شده است و امکان ویرایش آن وجود ندارد',
      );
    }

    const currentStepIndex = ENROLLMENT_STEPS.indexOf(enrollment.currentStep);
    const stepIndex = ENROLLMENT_STEPS.indexOf(step);

    if (step === EnrollmentStep.COMPLETED || stepIndex > currentStepIndex) {
      throw new AppException(
        'ENROLLMENT_STEP_NOT_ALLOWED',
        HttpStatus.CONFLICT,
        'اجرای این مرحله در وضعیت فعلی پرونده مجاز نیست',
        { currentStep: enrollment.currentStep },
      );
    }
  }

  private resolveNextState(enrollment: Enrollment, step: EnrollmentStep): void {
    if (enrollment.status === EnrollmentStatus.INITIAL) {
      this.transitionTo(enrollment, EnrollmentStatus.IN_PROGRESS);
    }

    const currentStepIndex = ENROLLMENT_STEPS.indexOf(enrollment.currentStep);
    const stepIndex = ENROLLMENT_STEPS.indexOf(step);

    if (stepIndex < currentStepIndex) {
      return;
    }

    const nextStep = ENROLLMENT_STEPS[currentStepIndex + 1] ?? EnrollmentStep.COMPLETED;
    enrollment.currentStep = nextStep;

    if (nextStep === EnrollmentStep.COMPLETED) {
      this.transitionTo(enrollment, EnrollmentStatus.PENDING_REVIEW);
    }
  }

  private transitionTo(enrollment: Enrollment, nextStatus: EnrollmentStatus): void {
    const allowedTransitions = ENROLLMENT_STATUS_TRANSITIONS[enrollment.status];

    if (!allowedTransitions.includes(nextStatus)) {
      throw new Error(
        `Illegal enrollment status transition: ${enrollment.status} -> ${nextStatus}`,
      );
    }

    enrollment.status = nextStatus;
  }
}
