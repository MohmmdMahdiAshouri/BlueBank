import { randomInt } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { RedisService } from '../common/redis/redis.service';

const OTP_MIN = 100_000;
const OTP_MAX = 1_000_000;

export const ENROLLMENT_CHALLENGE_TTL_SECONDS = 120;
export const ENROLLMENT_CHALLENGE_KEY_PREFIX = 'enrollments:challenge:';

@Injectable()
export class EnrollmentsService {
  constructor(private readonly redisService: RedisService) {}

  async createChallenge(phoneNumber: string): Promise<void> {
    const otp = randomInt(OTP_MIN, OTP_MAX).toString();
    const key = `${ENROLLMENT_CHALLENGE_KEY_PREFIX}${phoneNumber}`;

    await this.redisService.setString(key, otp, ENROLLMENT_CHALLENGE_TTL_SECONDS);
  }
}
