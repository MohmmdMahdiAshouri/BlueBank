import type {
  CheckUsernameResult,
  EnrollmentStatusResult,
  SaveCredentialsInput,
  SaveCredentialsResult,
  SaveIdentityInput,
  SaveIdentityResult,
  SaveJobInput,
  SaveJobResult,
  StartEnrollmentResult,
  SubmitEnrollmentResult,
  UploadVideoInput,
  UploadVideoResult,
  VerifyOtpInput,
  VerifyOtpResult,
} from './types';

export interface EnrollmentService {
  start(phone: string): Promise<StartEnrollmentResult>;
  verify(input: VerifyOtpInput): Promise<VerifyOtpResult>;
  checkUsername(username: string): Promise<CheckUsernameResult>;
  saveIdentity(input: SaveIdentityInput): Promise<SaveIdentityResult>;
  saveCredentials(input: SaveCredentialsInput): Promise<SaveCredentialsResult>;
  saveJob(input: SaveJobInput): Promise<SaveJobResult>;
  uploadVideo(
    input: UploadVideoInput,
    onProgress?: (percent: number) => void,
  ): Promise<UploadVideoResult>;
  submit(): Promise<SubmitEnrollmentResult>;
  getStatus(enrollmentId?: string): Promise<EnrollmentStatusResult>;
  restart(): Promise<void>;
}
