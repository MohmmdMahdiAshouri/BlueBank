export const VIDEO_MAX_DURATION_SECONDS = 20;
export const VIDEO_MAX_BYTES = 10 * 1024 * 1024;

export const VIDEO_PREFERRED_MIME_TYPES = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
  'video/mp4',
] as const;

export function pickSupportedVideoMimeType(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return 'video/webm';
  }

  for (const mimeType of VIDEO_PREFERRED_MIME_TYPES) {
    if (MediaRecorder.isTypeSupported(mimeType)) {
      return mimeType;
    }
  }

  return '';
}

export function getVideoFileExtension(mimeType: string): 'webm' | 'mp4' {
  if (mimeType.includes('mp4')) {
    return 'mp4';
  }

  return 'webm';
}
