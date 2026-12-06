import { randomInt } from 'node:crypto';
import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { AppException } from '../common/exceptions/app.exception';
import { RedisService } from '../common/redis/redis.service';
import { AppConfigService } from '../config/app-config.service';
import {
  buildEnrollmentChallengeCooldownKey,
  buildEnrollmentChallengeKey,
  DUMMY_ENROLLMENT_OTP_HASH,
  ENROLLMENT_CHALLENGE_COOLDOWN_KEY_PREFIX,
  ENROLLMENT_CHALLENGE_KEY_PREFIX,
  hashEnrollmentOtp,
  verifyEnrollmentOtp,
} from './enrollment-challenge.crypto';

const OTP_MIN = 100_000;
const OTP_MAX = 1_000_000;

export const ENROLLMENT_CHALLENGE_TTL_SECONDS = 120;
export const ENROLLMENT_CHALLENGE_COOLDOWN_TTL_SECONDS = 60;
export { ENROLLMENT_CHALLENGE_COOLDOWN_KEY_PREFIX, ENROLLMENT_CHALLENGE_KEY_PREFIX };

@Injectable()
export class EnrollmentsService {
  private readonly logger = new Logger(EnrollmentsService.name);

  constructor(
    private readonly redisService: RedisService,
    private readonly appConfigService: AppConfigService,
  ) {}

  async createChallenge(phoneNumber: string): Promise<void> {
    const secret = this.appConfigService.get('ENROLLMENT_CHALLENGE_SECRET');
    const cooldownKey = buildEnrollmentChallengeCooldownKey(phoneNumber, secret);

    const acquired = await this.redisService.setNx(
      cooldownKey,
      '1',
      ENROLLMENT_CHALLENGE_COOLDOWN_TTL_SECONDS,
    );

    if (!acquired) {
      throw new AppException(
        'CHALLENGE_COOLDOWN_ACTIVE',
        HttpStatus.TOO_MANY_REQUESTS,
        'کد تایید اخیراً برای این شماره ارسال شده است؛ لطفاً کمی بعد دوباره تلاش کنید',
      );
    }

    const key = buildEnrollmentChallengeKey(phoneNumber, secret);
    const otp = randomInt(OTP_MIN, OTP_MAX).toString();

    try {
      const otpHash = await hashEnrollmentOtp(otp, key, secret);
      await this.redisService.setString(key, otpHash, ENROLLMENT_CHALLENGE_TTL_SECONDS);
    } catch (error) {
      try {
        await this.redisService.del(cooldownKey);
      } catch (cleanupError) {
        this.logger.warn(
          `Failed to release enrollment cooldown lock after challenge creation error: ${cleanupError instanceof Error ? cleanupError.message : String(cleanupError)}`,
        );
      }
      throw error;
    }

    if (this.appConfigService.get('NODE_ENV') === 'development') {
      this.logger.debug(`Enrollment OTP for ${phoneNumber}: ${otp}`);
    }
  }

  async verifyChallenge(phoneNumber: string, otp: string): Promise<void> {
    const secret = this.appConfigService.get('ENROLLMENT_CHALLENGE_SECRET');
    const key = buildEnrollmentChallengeKey(phoneNumber, secret);
    const storedHash = await this.redisService.getString(key);

    const isOtpValid = await verifyEnrollmentOtp(
      otp,
      storedHash ?? DUMMY_ENROLLMENT_OTP_HASH,
      key,
      secret,
    );

    if (storedHash !== null && isOtpValid) {
      const consumed = await this.redisService.unlinkIfEquals(key, storedHash);
      if (consumed) {
        return;
      }
    }

    throw new AppException(
      'INVALID_OR_EXPIRED_OTP',
      HttpStatus.UNPROCESSABLE_ENTITY,
      'کد وارد شده صحیح نیست یا منقضی شده است',
    );
  }
}
