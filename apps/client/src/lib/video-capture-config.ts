export const VIDEO_MAX_DURATION_SECONDS = 20;
export const VIDEO_MAX_BYTES = 20 * 1024 * 1024;

export const VIDEO_PREFERRED_MIME_TYPES = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
  'video/mp4',
] as const;

export function getSupportedVideoMimeTypes(): string[] {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return ['video/webm'];
  }

  return VIDEO_PREFERRED_MIME_TYPES.filter((mimeType) => {
    try {
      return MediaRecorder.isTypeSupported(mimeType);
    } catch {
      return false;
    }
  });
}

export function pickSupportedVideoMimeType(): string {
  return getSupportedVideoMimeTypes()[0] ?? '';
}

export function getVideoFileExtension(mimeType: string): 'webm' | 'mp4' {
  if (mimeType.includes('mp4')) {
    return 'mp4';
  }

  return 'webm';
}
