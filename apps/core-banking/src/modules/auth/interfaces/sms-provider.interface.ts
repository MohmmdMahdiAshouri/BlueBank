export type SmsOtpPurpose = 'RECOVERY_USERNAME' | 'RECOVERY_PASSWORD';

export interface SmsProvider {
  sendOtp(phoneNumber: string, code: string, purpose: SmsOtpPurpose): Promise<void>;
  sendUsernameReminder(phoneNumber: string, username: string): Promise<void>;
}
