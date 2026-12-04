import { randomInt } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { RedisService } from '../common/redis/redis.service';
import { AppConfigService } from '../config/app-config.service';
import {
  buildEnrollmentChallengeKey,
  ENROLLMENT_CHALLENGE_KEY_PREFIX,
  hashEnrollmentOtp,
} from './enrollment-challenge.crypto';

const OTP_MIN = 100_000;
const OTP_MAX = 1_000_000;

export const ENROLLMENT_CHALLENGE_TTL_SECONDS = 120;
export { ENROLLMENT_CHALLENGE_KEY_PREFIX };

@Injectable()
export class EnrollmentsService {
  constructor(
    private readonly redisService: RedisService,
    private readonly appConfigService: AppConfigService,
  ) {}

  async createChallenge(phoneNumber: string): Promise<void> {
    const secret = this.appConfigService.get('ENROLLMENT_CHALLENGE_SECRET');
    const otp = randomInt(OTP_MIN, OTP_MAX).toString();
    const key = buildEnrollmentChallengeKey(phoneNumber, secret);
    const otpHash = await hashEnrollmentOtp(otp, key, secret);

    await this.redisService.setString(key, otpHash, ENROLLMENT_CHALLENGE_TTL_SECONDS);
  }
}
