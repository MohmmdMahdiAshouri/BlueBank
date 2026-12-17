import { Injectable, Logger } from '@nestjs/common';
import { AppConfigService } from '../../../config/app-config.service';
import type { SmsOtpPurpose, SmsProvider } from '../interfaces/sms-provider.interface';

function maskPhoneNumber(phoneNumber: string): string {
  if (phoneNumber.length <= 4) {
    return '****';
  }

  return `${phoneNumber.slice(0, 4)}***${phoneNumber.slice(-2)}`;
}

@Injectable()
export class ConsoleSmsProvider implements SmsProvider {
  private readonly logger = new Logger(ConsoleSmsProvider.name);

  constructor(private readonly appConfigService: AppConfigService) {}

  async sendOtp(phoneNumber: string, code: string, purpose: SmsOtpPurpose): Promise<void> {
    await Promise.resolve();
    const isProduction = this.appConfigService.get('NODE_ENV') === 'production';

    if (isProduction) {
      this.logger.log(`Dispatched ${purpose} OTP SMS to ${maskPhoneNumber(phoneNumber)}`);
      return;
    }

    this.logger.debug(`[DEV SMS] purpose=${purpose} phone=${phoneNumber} otp=${code}`);
  }

  async sendUsernameReminder(phoneNumber: string, username: string): Promise<void> {
    await Promise.resolve();
    const isProduction = this.appConfigService.get('NODE_ENV') === 'production';

    if (isProduction) {
      this.logger.log(`Dispatched username reminder SMS to ${maskPhoneNumber(phoneNumber)}`);
      return;
    }

    this.logger.debug(
      `[DEV SMS] purpose=USERNAME_REMINDER phone=${phoneNumber} username=${username}`,
    );
  }
}
