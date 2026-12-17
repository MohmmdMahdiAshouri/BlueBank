import type { Readable } from 'node:stream';
import { DeleteObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { Upload } from '@aws-sdk/lib-storage';
import { Injectable } from '@nestjs/common';
import { AppConfigService } from '../../../config/app-config.service';
import { InjectS3Client } from '../storage.constants';

const MULTIPART_PART_SIZE_BYTES = 5 * 1024 * 1024;
const MULTIPART_QUEUE_SIZE = 2;

@Injectable()
export class StorageService {
  private readonly bucket: string;

  constructor(
    @InjectS3Client() private readonly s3Client: S3Client,
    appConfigService: AppConfigService,
  ) {
    this.bucket = appConfigService.get('S3_BUCKET');
  }

  async upload(key: string, stream: Readable, contentType: string): Promise<void> {
    const uploader = new Upload({
      client: this.s3Client,
      params: {
        Bucket: this.bucket,
        Key: key,
        Body: stream,
        ContentType: contentType,
      },
      partSize: MULTIPART_PART_SIZE_BYTES,
      queueSize: MULTIPART_QUEUE_SIZE,
      leavePartsOnError: false,
    });

    await uploader.done();
  }

  async delete(key: string): Promise<void> {
    await this.s3Client.send(
      new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: key,
      }),
    );
  }
}
