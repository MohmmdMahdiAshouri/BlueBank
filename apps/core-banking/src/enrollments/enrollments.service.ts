import { randomInt } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { EnrollmentOtpResponse } from './enrollments.schema';

export type { EnrollmentOtpResponse };

const OTP_MIN = 100_000;
const OTP_MAX = 1_000_000;

@Injectable()
export class EnrollmentsService {
  generateOtp(phoneNumber: string): EnrollmentOtpResponse {
    const otp = randomInt(OTP_MIN, OTP_MAX).toString();
    return {
      phoneNumber,
      otp,
    };
  }
}
