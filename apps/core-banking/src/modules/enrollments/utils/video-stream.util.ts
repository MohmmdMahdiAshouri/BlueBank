import { PassThrough, type Readable } from 'node:stream';
import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../../common/exceptions/app.exception';

export const MAX_VIDEO_FILE_SIZE_BYTES = 20 * 1024 * 1024;
export const MAX_VIDEO_HEADER_SNIFF_BYTES = 4096;

const MP4_FTYP_OFFSET = 4;
const MP4_MIN_HEADER_BYTES = 8;
const EBML_MIN_HEADER_BYTES = 4;
const EBML_DOCTYPE_ELEMENT_ID = 0x4282;

export interface DetectedVideoFormat {
  ext: 'mp4' | 'webm';
  contentType: 'video/mp4' | 'video/webm';
}

export type VideoMagicDetectionResult =
  | {
      status: 'valid';
      ext: DetectedVideoFormat['ext'];
      contentType: DetectedVideoFormat['contentType'];
    }
  | { status: 'incomplete' }
  | { status: 'invalid' };

export interface PreparedVideoStream {
  format: DetectedVideoFormat;
  stream: PassThrough;
  abort: (error: Error) => void;
  cleanup: () => void;
}

type EbmlVintResult =
  | { status: 'ok'; value: number; length: number }
  | { status: 'incomplete' }
  | { status: 'invalid' };

type EbmlElementIdResult =
  { status: 'ok'; id: number; length: number } | { status: 'incomplete' } | { status: 'invalid' };

export function createVideoTooLargeException(): AppException {
  return new AppException(
    'VIDEO_TOO_LARGE',
    HttpStatus.PAYLOAD_TOO_LARGE,
    'حجم فایل ویدیو نباید بیشتر از ۲۰ مگابایت باشد',
  );
}

export function createVideoTypeNotAllowedException(): AppException {
  return new AppException(
    'VIDEO_TYPE_NOT_ALLOWED',
    HttpStatus.UNSUPPORTED_MEDIA_TYPE,
    'فرمت فایل ویدیو مجاز نیست؛ تنها ویدیوهای معتبر MP4 یا WebM پذیرفته می‌شوند',
  );
}

function readEbmlElementId(buffer: Buffer, offset: number): EbmlElementIdResult {
  if (offset >= buffer.length) {
    return { status: 'incomplete' };
  }

  const firstByte = buffer[offset];
  if (firstByte === 0) {
    return { status: 'invalid' };
  }

  let mask = 0x80;
  let length = 1;
  while (length <= 4 && (firstByte & mask) === 0) {
    mask >>= 1;
    length += 1;
  }

  if (length > 4) {
    return { status: 'invalid' };
  }

  if (offset + length > buffer.length) {
    return { status: 'incomplete' };
  }

  let id = 0;
  for (let i = 0; i < length; i += 1) {
    id = id * 256 + buffer[offset + i];
  }

  return { status: 'ok', id, length };
}

function readEbmlDataSize(buffer: Buffer, offset: number): EbmlVintResult {
  if (offset >= buffer.length) {
    return { status: 'incomplete' };
  }

  const firstByte = buffer[offset];
  if (firstByte === 0) {
    return { status: 'invalid' };
  }

  let mask = 0x80;
  let length = 1;
  while (length <= 8 && (firstByte & mask) === 0) {
    mask >>= 1;
    length += 1;
  }

  if (length > 8) {
    return { status: 'invalid' };
  }

  if (offset + length > buffer.length) {
    return { status: 'incomplete' };
  }

  let value = firstByte & ~mask;
  let isAllOnes = value === mask - 1;
  for (let i = 1; i < length; i += 1) {
    const byte = buffer[offset + i];
    if (byte !== 0xff) {
      isAllOnes = false;
    }
    value = value * 256 + byte;
  }

  if (isAllOnes || !Number.isSafeInteger(value)) {
    return { status: 'invalid' };
  }

  return { status: 'ok', value, length };
}

function inspectEbmlWebmHeader(buffer: Buffer): VideoMagicDetectionResult {
  const headerSizeResult = readEbmlDataSize(buffer, EBML_MIN_HEADER_BYTES);
  if (headerSizeResult.status !== 'ok') {
    return { status: headerSizeResult.status };
  }

  const headerPayloadStart = EBML_MIN_HEADER_BYTES + headerSizeResult.length;
  const headerPayloadEnd = headerPayloadStart + headerSizeResult.value;
  if (headerSizeResult.value === 0 || headerPayloadEnd > MAX_VIDEO_HEADER_SNIFF_BYTES) {
    return { status: 'invalid' };
  }

  let cursor = headerPayloadStart;
  while (cursor < headerPayloadEnd) {
    const elementIdResult = readEbmlElementId(buffer, cursor);
    if (elementIdResult.status !== 'ok') {
      return { status: elementIdResult.status };
    }

    const elementSizeResult = readEbmlDataSize(buffer, cursor + elementIdResult.length);
    if (elementSizeResult.status !== 'ok') {
      return { status: elementSizeResult.status };
    }

    const dataStart = cursor + elementIdResult.length + elementSizeResult.length;
    const dataEnd = dataStart + elementSizeResult.value;
    if (dataEnd > headerPayloadEnd) {
      return { status: 'invalid' };
    }

    if (elementIdResult.id === EBML_DOCTYPE_ELEMENT_ID) {
      if (dataEnd > buffer.length) {
        return { status: 'incomplete' };
      }

      let trimmedEnd = dataEnd;
      while (trimmedEnd > dataStart && buffer[trimmedEnd - 1] === 0x00) {
        trimmedEnd -= 1;
      }

      const docType = buffer.subarray(dataStart, trimmedEnd).toString('ascii');
      if (docType === 'webm') {
        return { status: 'valid', ext: 'webm', contentType: 'video/webm' };
      }

      return { status: 'invalid' };
    }

    cursor = dataEnd;
  }

  return { status: 'invalid' };
}

function isEbmlMagic(buffer: Buffer): boolean {
  return (
    buffer.length >= EBML_MIN_HEADER_BYTES &&
    buffer[0] === 0x1a &&
    buffer[1] === 0x45 &&
    buffer[2] === 0xdf &&
    buffer[3] === 0xa3
  );
}

function isMp4FtypMagic(buffer: Buffer): boolean {
  return (
    buffer.length >= MP4_MIN_HEADER_BYTES &&
    buffer[MP4_FTYP_OFFSET] === 0x66 &&
    buffer[MP4_FTYP_OFFSET + 1] === 0x74 &&
    buffer[MP4_FTYP_OFFSET + 2] === 0x79 &&
    buffer[MP4_FTYP_OFFSET + 3] === 0x70
  );
}

export function detectVideoFormat(buffer: Buffer): VideoMagicDetectionResult {
  if (buffer.length < EBML_MIN_HEADER_BYTES) {
    return { status: 'incomplete' };
  }

  if (isEbmlMagic(buffer)) {
    return inspectEbmlWebmHeader(buffer);
  }

  if (buffer.length < MP4_MIN_HEADER_BYTES) {
    return { status: 'incomplete' };
  }

  if (isMp4FtypMagic(buffer)) {
    return { status: 'valid', ext: 'mp4', contentType: 'video/mp4' };
  }

  return { status: 'invalid' };
}

export function detectVideoHeader(buffer: Buffer): DetectedVideoFormat | null {
  const result = detectVideoFormat(buffer);
  if (result.status !== 'valid') {
    return null;
  }

  return { ext: result.ext, contentType: result.contentType };
}

export function prepareVideoStream(
  fileStream: Readable & { truncated?: boolean },
): Promise<PreparedVideoStream> {
  if (fileStream.truncated) {
    fileStream.destroy();
    return Promise.reject(createVideoTooLargeException());
  }

  const outputStream = new PassThrough();
  outputStream.on('error', () => undefined);

  return new Promise<PreparedVideoStream>((resolve, reject) => {
    const headerChunks: Buffer[] = [];
    let headerBytes = 0;
    let sniffSettled = false;

    const detachSniffListeners = () => {
      fileStream.off('readable', onReadable);
      fileStream.off('end', onEnd);
    };

    const detachRuntimeListeners = () => {
      fileStream.off('limit', onLimit);
      fileStream.off('error', onError);
      fileStream.off('close', onClose);
    };

    const abort = (error: Error) => {
      detachSniffListeners();
      detachRuntimeListeners();
      fileStream.unpipe(outputStream);
      fileStream.destroy();
      if (!outputStream.destroyed) {
        outputStream.destroy(error);
      }
    };

    const failBeforeReady = (error: Error) => {
      if (sniffSettled) {
        return;
      }
      sniffSettled = true;
      detachSniffListeners();
      detachRuntimeListeners();
      fileStream.destroy();
      outputStream.destroy();
      reject(error);
    };

    const onLimit = () => {
      const limitError = createVideoTooLargeException();
      if (!sniffSettled) {
        failBeforeReady(limitError);
        return;
      }
      abort(limitError);
    };

    const onError = (error: Error) => {
      if (!sniffSettled) {
        failBeforeReady(error);
        return;
      }
      abort(error);
    };

    const onClose = () => {
      if (fileStream.readableEnded) {
        return;
      }
      const prematureCloseError = new AppException(
        'VIDEO_REQUIRED',
        HttpStatus.BAD_REQUEST,
        'ارسال فایل ویدیو ناتمام ماند',
      );
      if (!sniffSettled) {
        failBeforeReady(prematureCloseError);
        return;
      }
      abort(prematureCloseError);
    };

    const onEnd = () => {
      if (!sniffSettled) {
        failBeforeReady(createVideoTypeNotAllowedException());
      }
    };

    const onReadable = () => {
      while (!sniffSettled) {
        const chunk = fileStream.read() as Buffer | string | null;
        if (chunk === null) {
          return;
        }

        const bufferChunk = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        headerChunks.push(bufferChunk);
        headerBytes += bufferChunk.length;

        const headerBuffer =
          headerChunks.length === 1 ? headerChunks[0] : Buffer.concat(headerChunks);
        const detection = detectVideoFormat(headerBuffer);

        if (detection.status === 'incomplete') {
          if (headerBytes >= MAX_VIDEO_HEADER_SNIFF_BYTES) {
            failBeforeReady(createVideoTypeNotAllowedException());
            return;
          }
          continue;
        }

        if (detection.status === 'invalid') {
          failBeforeReady(createVideoTypeNotAllowedException());
          return;
        }

        sniffSettled = true;
        detachSniffListeners();
        outputStream.write(headerBuffer);

        if (fileStream.readableEnded) {
          outputStream.end();
        } else {
          fileStream.pipe(outputStream);
        }

        resolve({
          format: { ext: detection.ext, contentType: detection.contentType },
          stream: outputStream,
          abort,
          cleanup: detachRuntimeListeners,
        });
        return;
      }
    };

    fileStream.on('limit', onLimit);
    fileStream.on('error', onError);
    fileStream.on('close', onClose);
    fileStream.on('readable', onReadable);
    fileStream.on('end', onEnd);
  });
}
