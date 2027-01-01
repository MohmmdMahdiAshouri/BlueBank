import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../../common/exceptions/app.exception';
import { detectVideoHeader, prepareVideoStream } from './video-stream.util';

function buildValidMp4Header(): Buffer {
  // 24-byte ftyp box ('isom')
  return Buffer.from([
    0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0x00, 0x00, 0x02, 0x00,
    0x69, 0x73, 0x6f, 0x6d, 0x69, 0x73, 0x6f, 0x32,
  ]);
}

function buildEbmlBuffer(docType: string): Buffer {
  const docTypeBytes = Buffer.from(docType, 'ascii');
  const childElements = Buffer.concat([
    // EBMLVersion (0x4286) = 1
    Buffer.from([0x42, 0x86, 0x81, 0x01]),
    // EBMLReadVersion (0x42F7) = 1
    Buffer.from([0x42, 0xf7, 0x81, 0x01]),
    // DocType (0x4282)
    Buffer.from([0x42, 0x82, 0x80 | docTypeBytes.length]),
    docTypeBytes,
    // DocTypeVersion (0x4287) = 2
    Buffer.from([0x42, 0x87, 0x81, 0x02]),
  ]);

  return Buffer.concat([
    Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x80 | childElements.length]),
    childElements,
  ]);
}

describe('video magic-byte detection and stream sniffing', () => {
  it('accepts valid MP4 magic bytes (ftyp at offset 4) and ignores file extensions/Content-Type', () => {
    // Arrange
    const mp4Buffer = Buffer.concat([buildValidMp4Header(), Buffer.from('mdat-payload')]);

    // Act
    const detected = detectVideoHeader(mp4Buffer);

    // Assert
    assert.deepEqual(detected, { ext: 'mp4', contentType: 'video/mp4' });
  });

  it('accepts valid WebM EBML header (1A 45 DF A3) with DocType webm', () => {
    // Arrange
    const webmBuffer = Buffer.concat([buildEbmlBuffer('webm'), Buffer.from('segment-data')]);

    // Act
    const detected = detectVideoHeader(webmBuffer);

    // Assert
    assert.deepEqual(detected, { ext: 'webm', contentType: 'video/webm' });
  });

  it('rejects non-webm Matroska files even if "webm" appears later in payload', () => {
    // Arrange
    const matroskaBuffer = Buffer.concat([
      buildEbmlBuffer('matroska'),
      Buffer.from('segment-track-name-webm'),
    ]);

    // Act
    const detected = detectVideoHeader(matroskaBuffer);

    // Assert
    assert.equal(detected, null);
  });

  it('rejects PNG bytes even when named .mp4', () => {
    // Arrange
    const pngBuffer = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44,
      0x52,
    ]);

    // Act
    const detected = detectVideoHeader(pngBuffer);

    // Assert
    assert.equal(detected, null);
  });

  it('rejects files shorter than the required header', async () => {
    // Arrange
    const shortMp4Candidate = Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79]);
    const shortEbmlCandidate = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x82]);
    let streamError: unknown;

    // Act
    const mp4Sync = detectVideoHeader(shortMp4Candidate);
    const ebmlSync = detectVideoHeader(shortEbmlCandidate);
    try {
      await prepareVideoStream(Readable.from([shortEbmlCandidate]));
      assert.fail('Expected short stream to reject with VIDEO_TYPE_NOT_ALLOWED');
    } catch (error) {
      streamError = error;
    }

    // Assert
    assert.equal(mp4Sync, null);
    assert.equal(ebmlSync, null);
    assert.ok(streamError instanceof AppException);
    assert.equal(streamError.getStatus(), HttpStatus.UNSUPPORTED_MEDIA_TYPE);
    assert.equal(streamError.code, 'VIDEO_TYPE_NOT_ALLOWED');
  });

  it('streams chunked headers and body without dropping or duplicating bytes', async () => {
    // Arrange
    const webmHeader = buildEbmlBuffer('webm');
    const body = Buffer.from('remaining-video-frames-payload');
    const full = Buffer.concat([webmHeader, body]);
    const stream = Readable.from([
      full.subarray(0, 3),
      full.subarray(3, 10),
      full.subarray(10, 22),
      full.subarray(22),
    ]);

    // Act
    const prepared = await prepareVideoStream(stream);
    const collectedChunks: Buffer[] = [];
    for await (const chunk of prepared.stream) {
      collectedChunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    prepared.cleanup();

    // Assert
    assert.deepEqual(prepared.format, { ext: 'webm', contentType: 'video/webm' });
    assert.deepEqual(Buffer.concat(collectedChunks), full);
  });

  it('rejects spoofed 8-byte MP4 headers and invalid major brands', () => {
    // Arrange
    const garbageFtyp = Buffer.from('AAAAftyp', 'ascii');
    const invalidBrand = Buffer.from([
      0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x46, 0x41, 0x4b, 0x45, 0x00, 0x00, 0x02,
      0x00,
    ]);
    const invalidBoxSize = Buffer.from([
      0x41, 0x41, 0x41, 0x41, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0x00, 0x00, 0x02,
      0x00,
    ]);

    // Act
    const results = [garbageFtyp, invalidBrand, invalidBoxSize].map((buf) =>
      detectVideoHeader(buf),
    );

    // Assert
    assert.deepEqual(results, [null, null, null]);
  });

  it('rejects immediately on already-errored or prematurely destroyed streams without hanging', async () => {
    // Arrange
    const erroredStream = Readable.from([buildValidMp4Header()]);
    erroredStream.on('error', () => undefined);
    const boom = new Error('Part terminated early due to unexpected end of multipart data');
    erroredStream.destroy(boom);

    const destroyedStream = Readable.from([buildValidMp4Header()]);
    destroyedStream.destroy();

    let erroredCaught: unknown;
    let destroyedCaught: unknown;

    // Act
    try {
      await prepareVideoStream(erroredStream, 500);
      assert.fail('Expected errored stream to reject');
    } catch (error) {
      erroredCaught = error;
    }

    try {
      await prepareVideoStream(destroyedStream, 500);
      assert.fail('Expected destroyed stream to reject');
    } catch (error) {
      destroyedCaught = error;
    }

    // Assert
    assert.equal(erroredCaught, boom);
    assert.ok(destroyedCaught instanceof AppException);
    assert.equal(destroyedCaught.code, 'VIDEO_REQUIRED');
  });
});
