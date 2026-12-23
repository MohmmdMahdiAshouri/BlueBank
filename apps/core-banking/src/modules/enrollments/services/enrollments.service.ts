import { randomInt, randomUUID } from 'node:crypto';
import type { Multipart } from '@fastify/multipart';
import { UniqueConstraintViolationException } from '@mikro-orm/core';
import { EntityManager } from '@mikro-orm/postgresql';
import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { v7 as uuidv7 } from 'uuid';
import { hashPassword } from '../../../common/crypto/argon2id.crypto';
import { AppException } from '../../../common/exceptions/app.exception';
import { RedisService } from '../../../common/redis/redis.service';
import { AppConfigService } from '../../../config/app-config.service';
import { StorageService } from '../../../common/storage/services/storage.service';
import { EnrollmentStateMachineService } from './enrollment-state-machine.service';
import {
  type EnrollmentStateResponseDto,
  toEnrollmentState,
} from '../schemas/enrollment-state.schema';
import { Enrollment } from '../entities/enrollment.entity';
import { EnrollmentStatus, EnrollmentStep } from '../entities/enrollment.enums';
import { Occupation } from '../entities/occupation.entity';
import type { EnrollmentOccupationItemDto } from '../schemas/enrollment-occupation.schema';
import {
  buildEnrollmentChallengeCooldownKey,
  buildEnrollmentChallengeHourlyKey,
  buildEnrollmentChallengeKey,
  buildEnrollmentVerifyHourlyKey,
  buildEnrollmentVerifyInflightKey,
  buildEnrollmentVerifyMissingKey,
  DUMMY_ENROLLMENT_OTP_HASH,
  ENROLLMENT_CHALLENGE_COOLDOWN_KEY_PREFIX,
  ENROLLMENT_CHALLENGE_HOURLY_KEY_PREFIX,
  ENROLLMENT_CHALLENGE_KEY_PREFIX,
  ENROLLMENT_VERIFY_HOURLY_KEY_PREFIX,
  ENROLLMENT_VERIFY_INFLIGHT_KEY_PREFIX,
  ENROLLMENT_VERIFY_MISSING_KEY_PREFIX,
  hashEnrollmentOtp,
  verifyEnrollmentOtp,
} from '../crypto/enrollment-challenge.crypto';

import {
  acquireChallengeQuota,
  consumeEnrollmentChallenge,
  ENROLLMENT_CHALLENGE_COOLDOWN_TTL_SECONDS,
  ENROLLMENT_CHALLENGE_HOURLY_LIMIT,
  ENROLLMENT_CHALLENGE_HOURLY_TTL_SECONDS,
  ENROLLMENT_CHALLENGE_TTL_SECONDS,
  ENROLLMENT_VERIFY_HOURLY_LIMIT,
  ENROLLMENT_VERIFY_HOURLY_TTL_SECONDS,
  ENROLLMENT_VERIFY_INFLIGHT_TTL_SECONDS,
  ENROLLMENT_VERIFY_MISSING_LIMIT,
  ENROLLMENT_VERIFY_MISSING_TTL_SECONDS,
  finalizeVerifyFailure,
  prepareVerifyAttempt,
  restoreEnrollmentChallenge,
} from '../enrollments.redis-scripts';
import {
  createVideoTooLargeException,
  type PreparedVideoStream,
  prepareVideoStream,
} from '../utils/video-stream.util';

export interface MultipartVideoUploadRequest {
  isMultipart: () => boolean;
  parts: () => AsyncIterableIterator<Multipart>;
}

const OTP_MIN = 100_000;
const OTP_MAX = 1_000_000;

export {
  ENROLLMENT_CHALLENGE_COOLDOWN_KEY_PREFIX,
  ENROLLMENT_CHALLENGE_COOLDOWN_TTL_SECONDS,
  ENROLLMENT_CHALLENGE_HOURLY_KEY_PREFIX,
  ENROLLMENT_CHALLENGE_HOURLY_LIMIT,
  ENROLLMENT_CHALLENGE_HOURLY_TTL_SECONDS,
  ENROLLMENT_CHALLENGE_KEY_PREFIX,
  ENROLLMENT_CHALLENGE_TTL_SECONDS,
  ENROLLMENT_VERIFY_HOURLY_KEY_PREFIX,
  ENROLLMENT_VERIFY_HOURLY_LIMIT,
  ENROLLMENT_VERIFY_HOURLY_TTL_SECONDS,
  ENROLLMENT_VERIFY_INFLIGHT_KEY_PREFIX,
  ENROLLMENT_VERIFY_INFLIGHT_TTL_SECONDS,
  ENROLLMENT_VERIFY_MISSING_KEY_PREFIX,
  ENROLLMENT_VERIFY_MISSING_LIMIT,
  ENROLLMENT_VERIFY_MISSING_TTL_SECONDS,
};

@Injectable()
export class EnrollmentsService {
  private readonly logger = new Logger(EnrollmentsService.name);

  constructor(
    private readonly redisService: RedisService,
    private readonly appConfigService: AppConfigService,
    private readonly em: EntityManager,
    private readonly stateMachine: EnrollmentStateMachineService,
    private readonly storageService: StorageService,
  ) {}

  async createChallenge(phoneNumber: string): Promise<void> {
    const secret = this.appConfigService.get('ENROLLMENT_CHALLENGE_SECRET');
    const cooldownKey = buildEnrollmentChallengeCooldownKey(phoneNumber, secret);
    const hourlyKey = buildEnrollmentChallengeHourlyKey(phoneNumber, secret);
    const verifyHourlyKey = buildEnrollmentVerifyHourlyKey(phoneNumber, secret);
    const verifyMissingKey = buildEnrollmentVerifyMissingKey(phoneNumber, secret);
    const attemptMember = randomUUID();

    const quotaResult = await acquireChallengeQuota(
      this.redisService,
      { cooldownKey, hourlyKey, verifyHourlyKey, verifyMissingKey },
      attemptMember,
    );

    if (quotaResult === 'COOLDOWN') {
      throw new AppException(
        'CHALLENGE_COOLDOWN_ACTIVE',
        HttpStatus.TOO_MANY_REQUESTS,
        'کد تایید اخیراً برای این شماره ارسال شده است؛ لطفاً کمی بعد دوباره تلاش کنید',
      );
    }

    if (quotaResult === 'VERIFY_LOCKED') {
      throw new AppException(
        'OTP_VERIFY_ATTEMPTS_EXCEEDED',
        HttpStatus.TOO_MANY_REQUESTS,
        'به دلیل تعداد بالای تلاش‌های ناموفق تایید کد، امکان ارسال مجدد کد تا یک ساعت وجود ندارد',
      );
    }

    if (quotaResult === 'HOURLY_LIMIT') {
      throw new AppException(
        'CHALLENGE_HOURLY_LIMIT_EXCEEDED',
        HttpStatus.TOO_MANY_REQUESTS,
        'تعداد درخواست‌های کد تایید برای این شماره به سقف مجاز ساعتی رسیده است؛ لطفاً یک ساعت دیگر تلاش کنید',
      );
    }

    const key = buildEnrollmentChallengeKey(phoneNumber, secret);
    const otp = randomInt(OTP_MIN, OTP_MAX).toString();

    try {
      const otpHash = await hashEnrollmentOtp(otp, key, secret);
      await this.redisService.setString(key, otpHash, ENROLLMENT_CHALLENGE_TTL_SECONDS);
    } catch (error) {
      try {
        await Promise.all([
          this.redisService.del(cooldownKey),
          this.redisService.zrem(hourlyKey, attemptMember),
        ]);
      } catch (cleanupError) {
        this.logger.warn(
          `Failed to release enrollment quota reservation after challenge creation error: ${cleanupError instanceof Error ? cleanupError.message : String(cleanupError)}`,
        );
      }
      throw error;
    }

    if (this.appConfigService.get('NODE_ENV') === 'development') {
      this.logger.debug(`Enrollment OTP for ${phoneNumber}: ${otp}`);
    }
  }

  async verifyChallenge(phoneNumber: string, otp: string): Promise<EnrollmentStateResponseDto> {
    const secret = this.appConfigService.get('ENROLLMENT_CHALLENGE_SECRET');
    const key = buildEnrollmentChallengeKey(phoneNumber, secret);
    const verifyHourlyKey = buildEnrollmentVerifyHourlyKey(phoneNumber, secret);
    const verifyMissingKey = buildEnrollmentVerifyMissingKey(phoneNumber, secret);
    const verifyInflightKey = buildEnrollmentVerifyInflightKey(phoneNumber, secret);
    const attemptMember = randomUUID();

    const [prepareStatus, storedHash] = await prepareVerifyAttempt(
      this.redisService,
      { challengeKey: key, verifyHourlyKey, verifyMissingKey, verifyInflightKey },
      attemptMember,
    );

    if (prepareStatus === 'LOCKED' || prepareStatus === 'MISSING_LOCKED') {
      throw new AppException(
        'OTP_VERIFY_ATTEMPTS_EXCEEDED',
        HttpStatus.TOO_MANY_REQUESTS,
        'تعداد تلاش‌های ناموفق برای تایید کد بیش از حد مجاز بوده است؛ لطفاً کمی بعد دوباره تلاش کنید',
      );
    }

    const candidateHash = prepareStatus === 'OK' ? storedHash : DUMMY_ENROLLMENT_OTP_HASH;
    let isOtpValid: boolean;

    try {
      isOtpValid = await verifyEnrollmentOtp(otp, candidateHash, key, secret);
    } catch (error) {
      const targetKey = prepareStatus === 'OK' ? verifyInflightKey : verifyMissingKey;
      try {
        await this.redisService.zrem(targetKey, attemptMember);
      } catch (cleanupError) {
        this.logger.warn(
          `Failed to release verify attempt reservation after OTP check error: ${cleanupError instanceof Error ? cleanupError.message : String(cleanupError)}`,
        );
      }
      throw error;
    }

    if (prepareStatus !== 'OK') {
      throw new AppException(
        'INVALID_OR_EXPIRED_OTP',
        HttpStatus.UNPROCESSABLE_ENTITY,
        'کد وارد شده صحیح نیست یا منقضی شده است',
      );
    }

    if (!isOtpValid) {
      await finalizeVerifyFailure(
        this.redisService,
        { challengeKey: key, verifyHourlyKey, verifyInflightKey },
        storedHash,
        attemptMember,
      );

      throw new AppException(
        'INVALID_OR_EXPIRED_OTP',
        HttpStatus.UNPROCESSABLE_ENTITY,
        'کد وارد شده صحیح نیست یا منقضی شده است',
      );
    }

    const remainingTtlMs = Number(
      await consumeEnrollmentChallenge(
        this.redisService,
        { challengeKey: key, verifyHourlyKey, verifyMissingKey, verifyInflightKey },
        storedHash,
        attemptMember,
      ),
    );

    if (remainingTtlMs <= 0) {
      throw new AppException(
        'INVALID_OR_EXPIRED_OTP',
        HttpStatus.UNPROCESSABLE_ENTITY,
        'کد وارد شده صحیح نیست یا منقضی شده است',
      );
    }

    try {
      const now = new Date();
      const existing = await this.em.findOne(Enrollment, {
        phoneNumber,
        status: { $ne: EnrollmentStatus.EXPIRED },
      });

      if (existing && !this.stateMachine.expireIfDue(existing, now)) {
        return toEnrollmentState(existing);
      }

      if (existing) {
        await this.em.flush();
      }

      const created = this.em.create(Enrollment, { phoneNumber });
      await this.em.flush();

      return toEnrollmentState(created);
    } catch (error) {
      if (
        error instanceof UniqueConstraintViolationException &&
        this.extractUniqueConstraintName(error) === 'enrollments_phone_number_active_unique'
      ) {
        throw new AppException(
          'ENROLLMENT_ALREADY_ACTIVE',
          HttpStatus.CONFLICT,
          'یک پرونده ثبت‌نام فعال برای این شماره موبایل وجود دارد؛ لطفاً دوباره تلاش کنید',
        );
      }

      await this.safeRestoreChallenge(key, storedHash, remainingTtlMs);
      throw error;
    }
  }

  async getEnrollmentState(publicId: string): Promise<EnrollmentStateResponseDto> {
    const enrollment = await this.findEnrollmentByPublicIdOrFail(publicId);
    const now = new Date();

    if (this.stateMachine.expireIfDue(enrollment, now)) {
      await this.em.flush();
    }

    return toEnrollmentState(enrollment);
  }

  async setNationalCode(
    publicId: string,
    nationalCode: string,
  ): Promise<EnrollmentStateResponseDto> {
    return this.applyUniqueStep(
      publicId,
      EnrollmentStep.NATIONAL_CODE,
      'nationalCode',
      nationalCode,
    );
  }

  async setFullName(
    publicId: string,
    firstName: string,
    lastName: string,
  ): Promise<EnrollmentStateResponseDto> {
    return this.applyTextStep(publicId, EnrollmentStep.FULL_NAME, (enrollment) => {
      enrollment.firstName = firstName;
      enrollment.lastName = lastName;
    });
  }

  async setBirthDate(publicId: string, birthDate: string): Promise<EnrollmentStateResponseDto> {
    return this.applyTextStep(publicId, EnrollmentStep.BIRTH_DATE, (enrollment) => {
      enrollment.birthDate = birthDate;
    });
  }

  async setReferralCode(
    publicId: string,
    referralCode: string | null,
  ): Promise<EnrollmentStateResponseDto> {
    return this.applyTextStep(publicId, EnrollmentStep.REFERRAL_CODE, (enrollment) => {
      enrollment.referralCode = referralCode;
    });
  }

  async setUsername(publicId: string, username: string): Promise<EnrollmentStateResponseDto> {
    return this.applyUniqueStep(publicId, EnrollmentStep.USERNAME, 'username', username);
  }

  async setPassword(publicId: string, password: string): Promise<EnrollmentStateResponseDto> {
    const enrollment = await this.findEnrollmentByPublicIdOrFail(publicId);
    const now = new Date();
    await this.assertCanExecuteStepOrExpire(enrollment, EnrollmentStep.PASSWORD, now);

    const pepper = this.appConfigService.get('AUTH_PASSWORD_PEPPER');
    const passwordHash = await hashPassword(password, pepper);

    this.stateMachine.executeStep(enrollment, EnrollmentStep.PASSWORD, now, () => {
      enrollment.passwordHash = passwordHash;
    });
    await this.em.flush();

    return toEnrollmentState(enrollment);
  }

  async listOccupations(): Promise<EnrollmentOccupationItemDto[]> {
    const occupations = await this.em.find(
      Occupation,
      { isActive: true },
      { orderBy: { sortOrder: 'ASC', id: 'ASC' } },
    );

    return occupations.map((item) => ({
      code: item.code,
      title: item.title,
      category: item.category,
    }));
  }

  async setOccupation(
    publicId: string,
    occupationCode: string,
  ): Promise<EnrollmentStateResponseDto> {
    const enrollment = await this.findEnrollmentByPublicIdOrFail(publicId);
    const now = new Date();
    await this.assertCanExecuteStepOrExpire(enrollment, EnrollmentStep.OCCUPATION, now);

    const occupation = await this.em.findOne(Occupation, {
      code: occupationCode,
      isActive: true,
    });
    if (!occupation) {
      throw new AppException(
        'INVALID_OCCUPATION',
        HttpStatus.UNPROCESSABLE_ENTITY,
        'شغل انتخاب‌شده در فهرست مشاغل مجاز وجود ندارد',
      );
    }

    this.stateMachine.executeStep(enrollment, EnrollmentStep.OCCUPATION, now, () => {
      enrollment.occupation = occupation;
    });
    await this.em.flush();

    return toEnrollmentState(enrollment);
  }

  async uploadVideo(
    publicId: string,
    request: MultipartVideoUploadRequest,
    abortSignal?: AbortSignal,
  ): Promise<EnrollmentStateResponseDto> {
    const enrollment = await this.findEnrollmentByPublicIdOrFail(publicId);
    const nowBeforeUpload = new Date();
    await this.assertCanExecuteStepOrExpire(
      enrollment,
      EnrollmentStep.VIDEO_VERIFICATION,
      nowBeforeUpload,
    );

    if (!request.isMultipart()) {
      throw new AppException(
        'VIDEO_REQUIRED',
        HttpStatus.BAD_REQUEST,
        'ارسال فایل ویدیو در قالب multipart/form-data الزامی است',
      );
    }

    let uploadedKey: string | null = null;
    let activeUpload: PreparedVideoStream | null = null;
    const onAbort = () => {
      activeUpload?.abort(new Error('Client aborted video upload'));
    };
    abortSignal?.addEventListener('abort', onAbort, { once: true });

    try {
      for await (const part of request.parts()) {
        if (part.type !== 'file' || part.fieldname !== 'video') {
          if (part.type === 'file') {
            part.file.destroy();
          }
          throw new AppException(
            'VIDEO_REQUIRED',
            HttpStatus.BAD_REQUEST,
            'فایل ویدیو باید در فیلد video ارسال شود',
          );
        }

        if (abortSignal?.aborted) {
          part.file.destroy();
          throw new Error('Client aborted video upload');
        }

        activeUpload = await prepareVideoStream(part.file);
        const key = `enrollments/${enrollment.publicId}/${uuidv7()}.${activeUpload.format.ext}`;
        uploadedKey = key;

        await this.storageService.upload(key, activeUpload.stream, activeUpload.format.contentType);
        activeUpload.cleanup();
        activeUpload = null;
      }
    } catch (error) {
      if (uploadedKey !== null) {
        await this.safeDeleteUploadedObject(uploadedKey);
      }
      throw this.mapMultipartUploadError(error, uploadedKey !== null);
    } finally {
      abortSignal?.removeEventListener('abort', onAbort);
      activeUpload?.cleanup();
    }

    if (uploadedKey === null) {
      throw new AppException(
        'VIDEO_REQUIRED',
        HttpStatus.BAD_REQUEST,
        'ارسال فایل ویدیو الزامی است',
      );
    }

    const finalVideoKey = uploadedKey;
    const nowAfterUpload = new Date();

    try {
      if (abortSignal?.aborted) {
        throw new Error('Client aborted video upload');
      }

      this.stateMachine.executeStep(
        enrollment,
        EnrollmentStep.VIDEO_VERIFICATION,
        nowAfterUpload,
        () => {
          enrollment.videoKey = finalVideoKey;
        },
      );
      await this.em.flush();
    } catch (error) {
      await this.safeDeleteUploadedObject(finalVideoKey);

      if (
        error instanceof AppException &&
        error.code === 'ENROLLMENT_EXPIRED' &&
        this.stateMachine.expireIfDue(enrollment, nowAfterUpload)
      ) {
        await this.em.flush();
      }

      throw error;
    }

    return toEnrollmentState(enrollment);
  }

  private async safeDeleteUploadedObject(key: string): Promise<void> {
    try {
      await this.storageService.delete(key);
    } catch (cleanupError) {
      this.logger.warn(
        `Failed to delete uploaded enrollment video "${key}": ${cleanupError instanceof Error ? cleanupError.message : String(cleanupError)}`,
      );
    }
  }

  private mapMultipartUploadError(error: unknown, hasUploadedObject: boolean): unknown {
    if (error instanceof AppException) {
      return error;
    }

    const code =
      error && typeof error === 'object' ? (error as { code?: unknown }).code : undefined;

    if (code === 'FST_REQ_FILE_TOO_LARGE') {
      return createVideoTooLargeException();
    }

    if (code === 'FST_FIELDS_LIMIT' && !hasUploadedObject) {
      return new AppException(
        'VIDEO_REQUIRED',
        HttpStatus.BAD_REQUEST,
        'ارسال فایل ویدیو الزامی است',
      );
    }

    if (code === 'FST_FIELDS_LIMIT' || code === 'FST_FILES_LIMIT' || code === 'FST_PARTS_LIMIT') {
      return new AppException(
        'VIDEO_REQUIRED',
        HttpStatus.BAD_REQUEST,
        'درخواست باید تنها شامل یک فایل ویدیویی در فیلد video باشد',
      );
    }

    if (code === 'FST_INVALID_MULTIPART_CONTENT_TYPE') {
      return new AppException(
        'VIDEO_REQUIRED',
        HttpStatus.BAD_REQUEST,
        'ارسال فایل ویدیو در قالب multipart/form-data الزامی است',
      );
    }

    if (
      code === 'FST_MP_PREMATURE_CLOSE' ||
      (error instanceof Error &&
        (error.message.includes('Unexpected end of multipart data') ||
          error.message.includes('Part terminated early') ||
          error.message.includes('Boundary not found')))
    ) {
      return new AppException(
        'VIDEO_REQUIRED',
        HttpStatus.BAD_REQUEST,
        'ارسال فایل ویدیو ناتمام ماند یا ساختار درخواست نامعتبر است',
      );
    }

    return error;
  }

  private async findEnrollmentByPublicIdOrFail(publicId: string): Promise<Enrollment> {
    const enrollment = await this.em.findOne(Enrollment, { publicId });
    if (!enrollment) {
      throw new AppException(
        'ENROLLMENT_NOT_FOUND',
        HttpStatus.NOT_FOUND,
        'پرونده ثبت‌نام یافت نشد',
      );
    }

    return enrollment;
  }

  private async safeRestoreChallenge(
    challengeKey: string,
    storedHash: string,
    remainingTtlMs: number,
  ): Promise<void> {
    if (remainingTtlMs <= 0) {
      return;
    }

    try {
      await restoreEnrollmentChallenge(
        this.redisService,
        { challengeKey },
        storedHash,
        remainingTtlMs,
      );
    } catch (restoreError) {
      this.logger.warn(
        `Failed to restore consumed enrollment OTP challenge after database error: ${restoreError instanceof Error ? restoreError.message : String(restoreError)}`,
      );
    }
  }

  private async assertCanExecuteStepOrExpire(
    enrollment: Enrollment,
    step: EnrollmentStep,
    now: Date,
  ): Promise<void> {
    try {
      this.stateMachine.assertCanExecuteStep(enrollment, step, now);
    } catch (error) {
      if (
        error instanceof AppException &&
        error.code === 'ENROLLMENT_EXPIRED' &&
        this.stateMachine.expireIfDue(enrollment, now)
      ) {
        await this.em.flush();
      }
      throw error;
    }
  }

  private async applyTextStep(
    publicId: string,
    step: EnrollmentStep,
    apply: (enrollment: Enrollment) => void,
  ): Promise<EnrollmentStateResponseDto> {
    const enrollment = await this.findEnrollmentByPublicIdOrFail(publicId);
    const now = new Date();

    await this.assertCanExecuteStepOrExpire(enrollment, step, now);
    this.stateMachine.executeStep(enrollment, step, now, () => {
      apply(enrollment);
    });
    await this.em.flush();

    return toEnrollmentState(enrollment);
  }

  private async applyUniqueStep(
    publicId: string,
    step: EnrollmentStep.NATIONAL_CODE | EnrollmentStep.USERNAME,
    field: 'nationalCode' | 'username',
    value: string,
  ): Promise<EnrollmentStateResponseDto> {
    const enrollment = await this.findEnrollmentByPublicIdOrFail(publicId);
    const now = new Date();
    await this.assertCanExecuteStepOrExpire(enrollment, step, now);

    const conflicting = await this.em.findOne(Enrollment, {
      [field]: value,
      status: { $ne: EnrollmentStatus.EXPIRED },
      id: { $ne: enrollment.id },
    });

    if (conflicting) {
      if (!this.stateMachine.expireIfDue(conflicting, now)) {
        this.throwTakenException(field);
      }
      await this.em.flush();
    }

    this.stateMachine.executeStep(enrollment, step, now, () => {
      enrollment[field] = value;
    });

    try {
      await this.em.flush();
    } catch (error) {
      if (error instanceof UniqueConstraintViolationException) {
        this.mapUniqueConstraintError(error);
      }
      throw error;
    }

    return toEnrollmentState(enrollment);
  }

  private throwTakenException(field: 'nationalCode' | 'username'): never {
    if (field === 'nationalCode') {
      throw new AppException(
        'NATIONAL_CODE_TAKEN',
        HttpStatus.CONFLICT,
        'این کد ملی قبلاً در پرونده ثبت‌نام دیگری ثبت شده است',
      );
    }

    throw new AppException(
      'USERNAME_TAKEN',
      HttpStatus.CONFLICT,
      'این نام کاربری قبلاً انتخاب شده است',
    );
  }

  private extractUniqueConstraintName(
    error: UniqueConstraintViolationException,
  ): string | undefined {
    const pgError = error as UniqueConstraintViolationException & {
      constraint?: string;
      cause?: { constraint?: string };
    };
    return pgError.constraint ?? pgError.cause?.constraint;
  }

  private mapUniqueConstraintError(error: UniqueConstraintViolationException): never {
    const constraint = this.extractUniqueConstraintName(error);

    if (constraint === 'enrollments_national_code_active_unique') {
      this.throwTakenException('nationalCode');
    }

    if (constraint === 'enrollments_username_active_unique') {
      this.throwTakenException('username');
    }

    throw error;
  }
}
