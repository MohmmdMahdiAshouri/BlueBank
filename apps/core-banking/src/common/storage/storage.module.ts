import { Module, OnApplicationShutdown } from '@nestjs/common';
import { S3Client } from '@aws-sdk/client-s3';
import { AppConfigService } from '../../config/app-config.service';
import { StorageService } from './services/storage.service';
import { InjectS3Client, S3_CLIENT } from './storage.constants';

@Module({
  providers: [
    {
      provide: S3_CLIENT,
      inject: [AppConfigService],
      useFactory: (appConfigService: AppConfigService): S3Client => {
        const endpoint = appConfigService.get('S3_ENDPOINT');

        return new S3Client({
          region: appConfigService.get('S3_REGION'),
          ...(endpoint !== undefined ? { endpoint } : {}),
          forcePathStyle: appConfigService.get('S3_FORCE_PATH_STYLE'),
          credentials: {
            accessKeyId: appConfigService.get('S3_ACCESS_KEY_ID'),
            secretAccessKey: appConfigService.get('S3_SECRET_ACCESS_KEY'),
          },
        });
      },
    },
    StorageService,
  ],
  exports: [S3_CLIENT, StorageService],
})
export class StorageModule implements OnApplicationShutdown {
  constructor(@InjectS3Client() private readonly s3Client: S3Client) {}

  onApplicationShutdown(): void {
    this.s3Client.destroy();
  }
}
