import { afterEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough, Readable } from 'node:stream';
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
} from '@aws-sdk/client-s3';
import type { AppConfigService } from '../../../config/app-config.service';
import type { Env } from '../../../config/env.config';
import { StorageService } from './storage.service';

function createMockAppConfigService(
  bucket = 'bluebank-test-bucket',
): Pick<AppConfigService, 'get'> {
  return {
    get: (<K extends keyof Env>(key: K): Env[K] => {
      if (key === 'S3_BUCKET') {
        return bucket as Env[K];
      }
      return undefined as Env[K];
    }) as AppConfigService['get'],
  };
}

function createMockS3Client(): S3Client {
  return new S3Client({
    region: 'us-east-1',
    endpoint: 'http://127.0.0.1:9000',
    forcePathStyle: true,
    credentials: {
      accessKeyId: 'test-access-key',
      secretAccessKey: 'test-secret-key',
    },
  });
}

describe('StorageService unit tests', () => {
  const clients: S3Client[] = [];

  afterEach(() => {
    while (clients.length > 0) {
      clients.pop()?.destroy();
    }
  });

  it('streams a small unknown-length readable via Upload using PutObjectCommand with bucket and contentType', async () => {
    // Arrange
    const s3Client = createMockS3Client();
    clients.push(s3Client);
    const sentCommands: unknown[] = [];
    const sendMock = mock.method(s3Client, 'send', async (command: unknown) => {
      sentCommands.push(command);
      return { ETag: '"etag-put-1"' };
    });
    const service = new StorageService(
      s3Client,
      createMockAppConfigService('enrollments-bucket') as AppConfigService,
    );
    const payload = Buffer.from('00000018ftypmp42small-stream-data');
    const stream = Readable.from([payload.subarray(0, 10), payload.subarray(10)]);

    // Act
    await service.upload('enrollments/abc/video.mp4', stream, 'video/mp4');

    // Assert
    assert.equal(sendMock.mock.callCount(), 1);
    assert.ok(sentCommands[0] instanceof PutObjectCommand);
    assert.equal(sentCommands[0].input.Bucket, 'enrollments-bucket');
    assert.equal(sentCommands[0].input.Key, 'enrollments/abc/video.mp4');
    assert.equal(sentCommands[0].input.ContentType, 'video/mp4');
    assert.deepEqual(sentCommands[0].input.Body, payload);
  });

  it('uploads multi-part streams (> 5 MB) through CreateMultipartUpload, UploadPart, and CompleteMultipartUpload', async () => {
    // Arrange
    const s3Client = createMockS3Client();
    clients.push(s3Client);
    const sentCommands: unknown[] = [];
    let partIndex = 0;
    mock.method(s3Client, 'send', async (command: unknown) => {
      sentCommands.push(command);
      if (command instanceof CreateMultipartUploadCommand) {
        return { UploadId: 'upload-id-123' };
      }
      if (command instanceof UploadPartCommand) {
        partIndex += 1;
        return { ETag: `"etag-part-${partIndex}"` };
      }
      if (command instanceof CompleteMultipartUploadCommand) {
        return { ETag: '"etag-complete"' };
      }
      return {};
    });
    const service = new StorageService(s3Client, createMockAppConfigService() as AppConfigService);
    // 6 MB forces multipart upload (> 5 MB partSize)
    const sixMbStream = Readable.from([
      Buffer.alloc(3 * 1024 * 1024),
      Buffer.alloc(3 * 1024 * 1024),
    ]);

    // Act
    await service.upload('enrollments/abc/large.webm', sixMbStream, 'video/webm');

    // Assert
    assert.ok(sentCommands[0] instanceof CreateMultipartUploadCommand);
    const uploadPartCommands = sentCommands.filter((cmd) => cmd instanceof UploadPartCommand);
    assert.equal(uploadPartCommands.length, 2);
    assert.ok(sentCommands[sentCommands.length - 1] instanceof CompleteMultipartUploadCommand);
    const completeCmd = sentCommands[sentCommands.length - 1] as CompleteMultipartUploadCommand;
    assert.equal(completeCmd.input.Bucket, 'bluebank-test-bucket');
    assert.equal(completeCmd.input.Key, 'enrollments/abc/large.webm');
    assert.equal(completeCmd.input.UploadId, 'upload-id-123');
    assert.equal(completeCmd.input.MultipartUpload?.Parts?.length, 2);
  });

  it('aborts S3 multipart upload when stream errors mid-transfer and propagates the failure', async () => {
    // Arrange
    const s3Client = createMockS3Client();
    clients.push(s3Client);
    const sentCommands: unknown[] = [];
    mock.method(s3Client, 'send', async (command: unknown) => {
      sentCommands.push(command);
      if (command instanceof CreateMultipartUploadCommand) {
        return { UploadId: 'upload-id-abort' };
      }
      if (command instanceof UploadPartCommand) {
        return { ETag: '"etag-part-1"' };
      }
      return {};
    });
    const service = new StorageService(s3Client, createMockAppConfigService() as AppConfigService);
    const stream = new PassThrough();
    const streamFailure = new Error('STREAM_LIMIT_ABORT');
    let caughtError: unknown;

    // Act
    const uploadPromise = service.upload('enrollments/abc/aborted.mp4', stream, 'video/mp4');
    // Push > 5 MB so part 1 initiates multipart upload, then destroy stream with error
    stream.write(Buffer.alloc(5 * 1024 * 1024 + 1024));
    await new Promise((resolve) => setTimeout(resolve, 25));
    stream.destroy(streamFailure);

    try {
      await uploadPromise;
      assert.fail('Expected upload to reject when stream errors');
    } catch (error) {
      caughtError = error;
    }

    // Assert
    assert.equal(caughtError, streamFailure);
    assert.ok(sentCommands.some((cmd) => cmd instanceof CreateMultipartUploadCommand));
    const abortCmd = sentCommands.find(
      (cmd): cmd is AbortMultipartUploadCommand => cmd instanceof AbortMultipartUploadCommand,
    );
    assert.ok(abortCmd);
    assert.equal(abortCmd.input.Bucket, 'bluebank-test-bucket');
    assert.equal(abortCmd.input.Key, 'enrollments/abc/aborted.mp4');
    assert.equal(abortCmd.input.UploadId, 'upload-id-abort');
  });

  it('deletes object by key via DeleteObjectCommand', async () => {
    // Arrange
    const s3Client = createMockS3Client();
    clients.push(s3Client);
    const sentCommands: unknown[] = [];
    const sendMock = mock.method(s3Client, 'send', async (command: unknown) => {
      sentCommands.push(command);
      return {};
    });
    const service = new StorageService(
      s3Client,
      createMockAppConfigService('enrollments-bucket') as AppConfigService,
    );

    // Act
    await service.delete('enrollments/abc/video.mp4');

    // Assert
    assert.equal(sendMock.mock.callCount(), 1);
    assert.ok(sentCommands[0] instanceof DeleteObjectCommand);
    assert.equal(sentCommands[0].input.Bucket, 'enrollments-bucket');
    assert.equal(sentCommands[0].input.Key, 'enrollments/abc/video.mp4');
  });
});
