import { maskPhoneNumber } from '@/lib/digits';
import { VIDEO_MAX_BYTES } from '@/lib/video-capture-config';
import type { EnrollmentService } from './enrollment-service';
import {
  EnrollmentError,
  type ApplicationStatus,
  type CheckUsernameResult,
  type EnrollmentScenario,
  type EnrollmentStatusResult,
  type SaveCredentialsInput,
  type SaveCredentialsResult,
  type SaveIdentityInput,
  type SaveIdentityResult,
  type SaveJobInput,
  type SaveJobResult,
  type StartEnrollmentResult,
  type SubmitEnrollmentResult,
  type UploadVideoInput,
  type UploadVideoResult,
  type VerifyOtpInput,
  type VerifyOtpResult,
} from './types';

export const MOCK_TEST_DATA = {
  phone: '09123456789',
  otp: '123456',
  nationalId: '1234567891',
  fullName: 'زهرا محمدی',
  birthDate: '1380/01/01',
  validReferral: 'BLU7Q2',
  unknownReferral: 'NOPE99',
  takenUsername: 'zahra_m',
  defaultEnrollmentId: 'enr_mock_001',
  rejectionReason: 'چهره در ویدیو به‌وضوح دیده نمی‌شود.',
} as const;

const TAKEN_USERNAMES = new Set<string>([MOCK_TEST_DATA.takenUsername, 'admin', 'support']);
const TAKEN_NATIONAL_IDS = new Set<string>(['0012345679']);

export interface MockEnrollmentServiceOptions {
  latencyMs?: number;
  uploadStepMs?: number;
  initialScenario?: EnrollmentScenario;
}

function delay(ms: number): Promise<void> {
  if (ms <= 0) {
    return Promise.resolve();
  }

  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function maybeThrowCommonScenario(scenario: EnrollmentScenario): void {
  if (scenario === 'rate-limited') {
    throw new EnrollmentError('RateLimited', { retryAfterSeconds: 60 });
  }

  if (scenario === 'locked') {
    throw new EnrollmentError('Locked', { retryAfterSeconds: 300 });
  }

  if (scenario === 'network') {
    throw new EnrollmentError('Network');
  }

  if (scenario === 'timeout') {
    throw new EnrollmentError('Timeout');
  }

  if (scenario === 'unknown') {
    throw new EnrollmentError('Unknown');
  }
}

export class MockEnrollmentService implements EnrollmentService {
  private latencyMs: number;
  private uploadStepMs: number;
  private scenario: EnrollmentScenario;
  private phone: string = MOCK_TEST_DATA.phone;
  private username: string = MOCK_TEST_DATA.takenUsername;
  private enrollmentId: string = MOCK_TEST_DATA.defaultEnrollmentId;
  private status: ApplicationStatus = 'pending';

  constructor(options: MockEnrollmentServiceOptions = {}) {
    this.latencyMs = options.latencyMs ?? 300;
    this.uploadStepMs = options.uploadStepMs ?? 120;
    this.scenario = options.initialScenario ?? 'default';
  }

  setScenario(scenario: EnrollmentScenario): void {
    this.scenario = scenario;
  }

  getScenario(): EnrollmentScenario {
    return this.scenario;
  }

  async start(phone: string): Promise<StartEnrollmentResult> {
    await delay(this.latencyMs);
    maybeThrowCommonScenario(this.scenario);

    this.phone = phone;
    return {
      challengeId: 'chl_mock_001',
      phone,
      expiresInSeconds: 120,
    };
  }

  async verify(input: VerifyOtpInput): Promise<VerifyOtpResult> {
    await delay(this.latencyMs);
    maybeThrowCommonScenario(this.scenario);

    if (this.scenario === 'invalid-code' || input.code !== MOCK_TEST_DATA.otp) {
      throw new EnrollmentError('InvalidCode');
    }

    this.phone = input.phone;
    this.enrollmentId = MOCK_TEST_DATA.defaultEnrollmentId;
    return {
      verified: true,
      enrollmentId: this.enrollmentId,
    };
  }

  async checkUsername(username: string): Promise<CheckUsernameResult> {
    await delay(Math.min(this.latencyMs, 200));
    maybeThrowCommonScenario(this.scenario);

    const normalized = username.trim().toLowerCase();
    if (this.scenario === 'username-taken' || TAKEN_USERNAMES.has(normalized)) {
      return { username, available: false };
    }

    return { username, available: true };
  }

  async saveIdentity(input: SaveIdentityInput): Promise<SaveIdentityResult> {
    await delay(this.latencyMs);
    maybeThrowCommonScenario(this.scenario);

    if (this.scenario === 'national-id-taken' || TAKEN_NATIONAL_IDS.has(input.nationalId)) {
      throw new EnrollmentError('NationalIdTaken');
    }

    const referral = input.referralCode?.trim().toUpperCase();
    if (
      this.scenario === 'referral-unknown' ||
      (referral && referral === MOCK_TEST_DATA.unknownReferral)
    ) {
      throw new EnrollmentError('ReferralUnknown');
    }

    return { saved: true };
  }

  async saveCredentials(input: SaveCredentialsInput): Promise<SaveCredentialsResult> {
    await delay(this.latencyMs);
    maybeThrowCommonScenario(this.scenario);

    const normalized = input.username.trim().toLowerCase();
    if (this.scenario === 'username-taken' || TAKEN_USERNAMES.has(normalized)) {
      throw new EnrollmentError('UsernameTaken');
    }

    this.username = input.username.trim();
    return { saved: true };
  }

  async saveJob(input: SaveJobInput): Promise<SaveJobResult> {
    await delay(this.latencyMs);
    maybeThrowCommonScenario(this.scenario);

    if (!input.jobId) {
      throw new EnrollmentError('Unknown');
    }

    return { saved: true };
  }

  async uploadVideo(
    input: UploadVideoInput,
    onProgress?: (percent: number) => void,
  ): Promise<UploadVideoResult> {
    onProgress?.(0);

    if (this.scenario === 'video-too-large' || input.blob.size > VIDEO_MAX_BYTES) {
      await delay(this.uploadStepMs);
      throw new EnrollmentError('VideoTooLarge');
    }

    for (const step of [25, 50, 75]) {
      await delay(this.uploadStepMs);
      onProgress?.(step);
    }

    maybeThrowCommonScenario(this.scenario);

    await delay(this.uploadStepMs);
    onProgress?.(100);

    return {
      videoId: 'vid_mock_001',
      uploadedBytes: input.blob.size,
    };
  }

  async submit(): Promise<SubmitEnrollmentResult> {
    await delay(this.latencyMs);
    maybeThrowCommonScenario(this.scenario);

    this.status = 'pending';
    return {
      enrollmentId: this.enrollmentId,
      status: this.status,
    };
  }

  async getStatus(enrollmentId?: string): Promise<EnrollmentStatusResult> {
    await delay(this.latencyMs);

    if (this.scenario === 'status-error') {
      throw new EnrollmentError('Network');
    }

    maybeThrowCommonScenario(this.scenario);

    const resolvedStatus: ApplicationStatus =
      this.scenario === 'status-approved'
        ? 'approved'
        : this.scenario === 'status-rejected'
          ? 'rejected'
          : this.scenario === 'status-pending'
            ? 'pending'
            : this.status;

    return {
      enrollmentId: enrollmentId ?? this.enrollmentId,
      status: resolvedStatus,
      maskedPhone: maskPhoneNumber(this.phone),
      username: this.username,
      rejectionReason: resolvedStatus === 'rejected' ? MOCK_TEST_DATA.rejectionReason : undefined,
    };
  }

  async restart(): Promise<void> {
    await delay(Math.min(this.latencyMs, 150));
    this.status = 'pending';
    this.scenario = 'default';
  }
}
