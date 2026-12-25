import type { EnrollmentService } from './enrollment-service';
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

export class HttpEnrollmentService implements EnrollmentService {
  async start(phone: string): Promise<StartEnrollmentResult> {
    void phone;
    // TODO: POST `${env.NEXT_PUBLIC_API_URL}/...` with `{ phone }`, map HTTP errors to EnrollmentError.
    throw new Error('HttpEnrollmentService.start is not implemented');
  }

  async verify(input: VerifyOtpInput): Promise<VerifyOtpResult> {
    void input;
    // TODO: POST OTP verification endpoint, store session token safely, map InvalidCode/RateLimited/Locked.
    throw new Error('HttpEnrollmentService.verify is not implemented');
  }

  async checkUsername(username: string): Promise<CheckUsernameResult> {
    void username;
    // TODO: GET/POST username availability endpoint and return `{ username, available }`.
    throw new Error('HttpEnrollmentService.checkUsername is not implemented');
  }

  async saveIdentity(input: SaveIdentityInput): Promise<SaveIdentityResult> {
    void input;
    // TODO: Send nationalId, fullName, birthDate, and optional referralCode; map NationalIdTaken/ReferralUnknown.
    throw new Error('HttpEnrollmentService.saveIdentity is not implemented');
  }

  async saveCredentials(input: SaveCredentialsInput): Promise<SaveCredentialsResult> {
    void input;
    // TODO: Send username and password over HTTPS; map UsernameTaken if conflict occurs.
    throw new Error('HttpEnrollmentService.saveCredentials is not implemented');
  }

  async saveJob(input: SaveJobInput): Promise<SaveJobResult> {
    void input;
    // TODO: Persist the selected jobId/jobTitle on the active enrollment draft.
    throw new Error('HttpEnrollmentService.saveJob is not implemented');
  }

  async uploadVideo(
    input: UploadVideoInput,
    onProgress?: (percent: number) => void,
  ): Promise<UploadVideoResult> {
    void input;
    void onProgress;
    // TODO: Upload recorded Blob (multipart/form-data or presigned URL) and report progress via onProgress(0..100).
    throw new Error('HttpEnrollmentService.uploadVideo is not implemented');
  }

  async submit(): Promise<SubmitEnrollmentResult> {
    // TODO: Finalize and submit the enrollment application for KYC review.
    throw new Error('HttpEnrollmentService.submit is not implemented');
  }

  async getStatus(enrollmentId?: string): Promise<EnrollmentStatusResult> {
    void enrollmentId;
    // TODO: Fetch enrollment review status (`pending` | `approved` | `rejected`) and maskedPhone/username.
    throw new Error('HttpEnrollmentService.getStatus is not implemented');
  }

  async restart(): Promise<void> {
    // TODO: Reset/abandon the rejected enrollment on the backend so the user can start over.
    throw new Error('HttpEnrollmentService.restart is not implemented');
  }
}
