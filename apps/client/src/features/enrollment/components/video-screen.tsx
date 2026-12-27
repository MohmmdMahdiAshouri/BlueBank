'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { BrandText } from '@/components/brand/brand-text';
import { AppHeader } from '@/components/layout/app-header';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Icons } from '@/components/ui/icons';
import { NextButton } from '@/components/ui/next-button';
import { PrimaryButton } from '@/components/ui/primary-button';
import { brand } from '@/config/brand';
import { ApiError } from '@/lib/api';
import { useAppRouter } from '@/lib/navigation';
import {
  getSupportedVideoMimeTypes,
  getVideoFileExtension,
  VIDEO_MAX_BYTES,
  VIDEO_MAX_DURATION_SECONDS,
} from '@/lib/video-capture-config';
import { useUploadEnrollmentVideo } from '../api/hooks';
import type { VideoFixturePhase } from '../dev/fixtures';
import { ENROLLMENT_API_ERROR_MESSAGES, getEnrollmentApiErrorMessage } from '../messages';
import { getEnrollmentBackRoute, getEnrollmentStepRoute } from '../steps';
import { useEnrollmentDraftStore } from '../store/enrollment-draft-store';
import { isCentrallyHandledEnrollmentError } from './enrollment-error-handler';
import { EnrollmentStepFrame } from './enrollment-layout';
import { useEnrollmentFixture } from './use-enrollment-fixture';
import { useEnrollmentPublicId } from './use-enrollment-public-id';

const CAMERA_UNAVAILABLE_MESSAGES = {
  noMicrophone:
    'دوربین باز شد، اما میکروفونی در دسترس نیست و ضبط ویدیو به صدا هم نیاز دارد. دسترسی میکروفون را از تنظیمات مرورگر یا دستگاه فعال کنید و دوباره تلاش کنید.',
  noCamera: 'دوربینی روی این دستگاه پیدا نشد. لطفاً اتصال دوربین را بررسی کرده و دوباره تلاش کنید.',
  deviceBusy:
    'دوربین یا میکروفون در برنامه دیگری در حال استفاده است. آن برنامه را ببندید و دوباره تلاش کنید.',
  permissionDenied:
    'دسترسی دوربین رد شده است. از تنظیمات مرورگر اجازه دسترسی به دوربین را فعال کرده و صفحه را دوباره باز کنید.',
} as const;

const RECORDING_ERRORS = {
  unsupported: 'مرورگر شما از ضبط ویدیو پشتیبانی نمی‌کند. لطفاً از مرورگر به‌روزتری استفاده کنید.',
  streamEnded: 'اتصال دوربین قطع شد. لطفاً دوباره دوربین را باز کنید.',
  startFailed: 'شروع ضبط ویدیو با خطا مواجه شد. لطفاً دوباره تلاش کنید.',
  emptyRecording: 'ویدیویی ضبط نشد. لطفاً چند ثانیه صحبت کنید و دوباره تلاش کنید.',
} as const;

function hasLiveMediaTracks(stream: MediaStream): boolean {
  const videoLive = stream.getVideoTracks().some((track) => track.readyState === 'live');
  const audioLive = stream.getAudioTracks().some((track) => track.readyState === 'live');
  return videoLive && audioLive;
}

function createMediaRecorderWithFallback(stream: MediaStream): {
  recorder: MediaRecorder;
  mimeType: string;
} {
  const candidates = [...getSupportedVideoMimeTypes(), ''];

  for (const mimeType of candidates) {
    try {
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      recorder.start(250);
      return { recorder, mimeType: recorder.mimeType || mimeType || 'video/webm' };
    } catch {
      continue;
    }
  }

  throw new Error('Failed to start MediaRecorder with any supported MIME type');
}

function stopMediaTracks(stream: MediaStream): void {
  for (const track of stream.getTracks()) {
    track.stop();
  }
}

export function VideoScreen() {
  const router = useAppRouter();
  const fixture = useEnrollmentFixture();
  const publicId = useEnrollmentPublicId();
  const fullName = useEnrollmentDraftStore((state) => state.fullName);
  const uploadMutation = useUploadEnrollmentVideo(publicId);

  const [phase, setPhase] = useState<VideoFixturePhase>(() => fixture?.videoPhase ?? 'opening');
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(
    () => fixture?.recordingSeconds ?? 0,
  );
  const [captureError, setCaptureError] = useState<string | undefined>(undefined);
  const [uploadError, setUploadError] = useState<string | undefined>(() =>
    fixture?.apiErrorCode
      ? getEnrollmentApiErrorMessage(new ApiError(fixture.apiErrorCode))
      : undefined,
  );
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null);

  const liveVideoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<number | null>(null);
  const recordedMimeRef = useRef<string>('video/webm');
  const acquireRequestIdRef = useRef(0);
  const unmountedRef = useRef(false);
  const confirmAcceptedRef = useRef(false);
  const displayName = fixture?.draft?.fullName ?? fullName;
  const displayedProgress =
    fixture?.videoPhase === 'sending' ? (fixture.uploadProgress ?? 0) : uploadMutation.progress;

  const stopTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      stopMediaTracks(streamRef.current);
      streamRef.current = null;
    }
  }, []);

  const stopActiveRecorder = useCallback(() => {
    const recorder = recorderRef.current;
    recorderRef.current = null;
    if (!recorder) {
      return;
    }

    recorder.ondataavailable = null;
    recorder.onstop = null;
    recorder.onerror = null;

    if (recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        // Ignore errors when stopping an already-tearing-down recorder.
      }
    }
  }, []);

  const acquireCamera = useCallback(async () => {
    const requestId = acquireRequestIdRef.current + 1;
    acquireRequestIdRef.current = requestId;
    const isStale = () => unmountedRef.current || acquireRequestIdRef.current !== requestId;

    stopActiveRecorder();
    stopStream();

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      if (!isStale()) {
        setCaptureError(CAMERA_UNAVAILABLE_MESSAGES.permissionDenied);
        setPhase('permission-denied');
      }
      return;
    }

    let stream: MediaStream;
    try {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user' },
          audio: true,
        });
      } catch (constraintError) {
        if (
          !(constraintError instanceof DOMException) ||
          constraintError.name !== 'OverconstrainedError'
        ) {
          throw constraintError;
        }
        stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: true,
        });
      }
    } catch (error) {
      if (isStale()) {
        return;
      }

      const name = error instanceof DOMException ? error.name : '';
      if (name === 'NotReadableError' || name === 'TrackStartError') {
        setCaptureError(CAMERA_UNAVAILABLE_MESSAGES.deviceBusy);
        setPhase('permission-denied');
        return;
      }

      if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setCaptureError(CAMERA_UNAVAILABLE_MESSAGES.noMicrophone);
        setPhase('no-microphone');
        return;
      }

      setCaptureError(CAMERA_UNAVAILABLE_MESSAGES.permissionDenied);
      setPhase('permission-denied');
      return;
    }

    if (isStale()) {
      stopMediaTracks(stream);
      return;
    }

    if (stream.getVideoTracks().length === 0) {
      stopMediaTracks(stream);
      setCaptureError(CAMERA_UNAVAILABLE_MESSAGES.noCamera);
      setPhase('permission-denied');
      return;
    }

    if (stream.getAudioTracks().length === 0) {
      stopMediaTracks(stream);
      setCaptureError(CAMERA_UNAVAILABLE_MESSAGES.noMicrophone);
      setPhase('no-microphone');
      return;
    }

    streamRef.current = stream;
    if (liveVideoRef.current) {
      liveVideoRef.current.srcObject = stream;
      void liveVideoRef.current.play().catch(() => undefined);
    }
    setCaptureError(undefined);
    setPhase('ready');
  }, [stopActiveRecorder, stopStream]);

  const openCamera = useCallback(() => {
    setUploadError(undefined);
    setCaptureError(undefined);
    setPhase('opening');
    void acquireCamera();
  }, [acquireCamera]);

  useEffect(() => {
    unmountedRef.current = false;

    if (fixture) {
      return () => {
        unmountedRef.current = true;
      };
    }

    queueMicrotask(() => {
      if (!unmountedRef.current) {
        void acquireCamera();
      }
    });

    return () => {
      unmountedRef.current = true;
      stopTimer();
      stopActiveRecorder();
      stopStream();
    };
  }, [acquireCamera, fixture, stopActiveRecorder, stopStream, stopTimer]);

  useEffect(() => {
    const videoEl = liveVideoRef.current;
    if (!videoEl || !streamRef.current || (phase !== 'ready' && phase !== 'recording')) {
      return;
    }

    if (videoEl.srcObject !== streamRef.current) {
      videoEl.srcObject = streamRef.current;
    }
    void videoEl.play().catch(() => undefined);
  }, [phase]);

  useEffect(() => {
    return () => {
      if (recordedUrl) {
        URL.revokeObjectURL(recordedUrl);
      }
    };
  }, [recordedUrl]);

  function stopRecording() {
    stopTimer();
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    }
  }

  function startRecording() {
    if (typeof MediaRecorder === 'undefined') {
      setCaptureError(RECORDING_ERRORS.unsupported);
      return;
    }

    const stream = streamRef.current;
    if (!stream || !hasLiveMediaTracks(stream)) {
      setCaptureError(RECORDING_ERRORS.streamEnded);
      return;
    }

    chunksRef.current = [];
    setElapsedSeconds(0);
    setUploadError(undefined);
    setCaptureError(undefined);

    let recorder: MediaRecorder;
    let selectedMimeType: string;
    try {
      const started = createMediaRecorderWithFallback(stream);
      recorder = started.recorder;
      selectedMimeType = started.mimeType;
    } catch {
      setCaptureError(RECORDING_ERRORS.startFailed);
      return;
    }

    recordedMimeRef.current = selectedMimeType;

    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) {
        chunksRef.current.push(event.data);
      }
    };

    recorder.onerror = () => {
      stopTimer();
      recorderRef.current = null;
      if (unmountedRef.current) {
        return;
      }

      setCaptureError(RECORDING_ERRORS.startFailed);
      setPhase('ready');
    };

    recorder.onstop = () => {
      stopTimer();
      recorderRef.current = null;
      if (unmountedRef.current) {
        return;
      }

      const resolvedMimeType = recorder.mimeType || recordedMimeRef.current || 'video/webm';
      const blob = new Blob(chunksRef.current, { type: resolvedMimeType });
      if (blob.size === 0) {
        setCaptureError(RECORDING_ERRORS.emptyRecording);
        setPhase('ready');
        return;
      }

      recordedMimeRef.current = blob.type || resolvedMimeType;
      stopStream();
      const nextUrl = URL.createObjectURL(blob);
      setRecordedBlob(blob);
      setRecordedUrl(nextUrl);
      setPhase('review');
    };

    recorderRef.current = recorder;
    setPhase('recording');

    let seconds = 0;
    timerRef.current = window.setInterval(() => {
      seconds += 1;
      setElapsedSeconds(seconds);
      if (seconds >= VIDEO_MAX_DURATION_SECONDS) {
        stopRecording();
      }
    }, 1000);
  }

  function handleRetake() {
    confirmAcceptedRef.current = false;
    uploadMutation.abort();
    uploadMutation.resetProgress();
    setRecordedBlob(null);
    setRecordedUrl(null);
    setElapsedSeconds(0);
    setUploadError(undefined);
    setCaptureError(undefined);

    if (fixture) {
      setPhase('ready');
      return;
    }

    void openCamera();
  }

  async function handleSend() {
    confirmAcceptedRef.current = true;

    if (!recordedBlob) {
      setUploadError(ENROLLMENT_API_ERROR_MESSAGES.VIDEO_REQUIRED);
      setPhase('failed');
      return;
    }

    if (recordedBlob.size > VIDEO_MAX_BYTES) {
      setUploadError(ENROLLMENT_API_ERROR_MESSAGES.VIDEO_TOO_LARGE);
      setPhase('failed');
      return;
    }

    setUploadError(undefined);
    setPhase('sending');

    try {
      const ext = getVideoFileExtension(recordedBlob.type || recordedMimeRef.current);
      const state = await uploadMutation.mutateAsync({
        file: recordedBlob,
        filename: `selfie.${ext}`,
      });
      router.push(getEnrollmentStepRoute(state.publicId, 'COMPLETED'));
    } catch (error) {
      if (isCentrallyHandledEnrollmentError(error)) {
        return;
      }

      setUploadError(getEnrollmentApiErrorMessage(error));
      setPhase('failed');
    }
  }

  if (phase === 'permission-denied' || phase === 'no-microphone') {
    const message =
      captureError ??
      (phase === 'no-microphone'
        ? CAMERA_UNAVAILABLE_MESSAGES.noMicrophone
        : CAMERA_UNAVAILABLE_MESSAGES.permissionDenied);

    return (
      <EnrollmentStepFrame
        header={
          <AppHeader
            title="شناسایی هویت"
            back={getEnrollmentBackRoute(publicId, 'VIDEO_VERIFICATION')}
          />
        }
        contentClassName="flex flex-col items-center justify-center text-center"
        footer={<PrimaryButton onClick={() => void openCamera()}>تلاش دوباره</PrimaryButton>}
      >
        <div
          aria-hidden="true"
          className="mb-5 flex size-16 items-center justify-center rounded-full bg-muted text-muted-foreground"
        >
          <Icons.video className="size-7" strokeWidth={1.75} />
        </div>
        <p className="max-w-xs text-sm leading-6 text-muted-foreground">{message}</p>
      </EnrollmentStepFrame>
    );
  }

  const isReviewOrLater =
    phase === 'review' || phase === 'confirm' || phase === 'sending' || phase === 'failed';

  return (
    <EnrollmentStepFrame
      header={
        <AppHeader
          title="شناسایی هویت"
          back={getEnrollmentBackRoute(publicId, 'VIDEO_VERIFICATION')}
        />
      }
      contentClassName="flex flex-none flex-col justify-start pb-0"
      footerClassName="flex min-h-0 flex-1 items-center justify-center pt-0 pb-[calc(2rem+var(--spacing-safe-bottom))]"
      footer={
        phase === 'opening' ? (
          <div className="flex justify-center">
            <button
              type="button"
              disabled
              aria-label="در حال آماده‌سازی دوربین"
              className="size-14 cursor-not-allowed rounded-full bg-destructive/40"
            />
          </div>
        ) : phase === 'ready' ? (
          <div className="flex flex-col items-center gap-3">
            {captureError ? (
              <p role="alert" className="text-center text-xs leading-4 text-destructive">
                {captureError}
              </p>
            ) : null}
            <button
              type="button"
              onClick={startRecording}
              aria-label="شروع ضبط ویدیو"
              className="size-14 rounded-full bg-destructive transition-opacity outline-none hover:opacity-90 focus-visible:ring-[3px] focus-visible:ring-ring/50"
            />
          </div>
        ) : phase === 'recording' ? (
          <div className="flex flex-col items-center gap-4">
            <p className="text-xs leading-4 text-muted-foreground">
              در حال ضبط – {elapsedSeconds} ثانیه
            </p>
            <button
              type="button"
              onClick={stopRecording}
              aria-label="پایان ضبط ویدیو"
              className="flex size-12 items-center justify-center rounded-xl bg-destructive transition-opacity outline-none hover:opacity-90 focus-visible:ring-[3px] focus-visible:ring-ring/50"
            />
          </div>
        ) : phase === 'sending' ? (
          <div className="flex flex-col items-center gap-3">
            <p className="text-xs leading-4 text-muted-foreground">
              در حال ارسال ویدیو... {displayedProgress}%
            </p>
            <div className="h-1.5 w-48 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-brand-fill transition-all"
                style={{ width: `${Math.max(displayedProgress, 4)}%` }}
              />
            </div>
            <Button
              variant="quiet"
              size="sm"
              onClick={() => {
                uploadMutation.abort();
                setPhase('review');
              }}
            >
              لغو ارسال
            </Button>
          </div>
        ) : phase === 'failed' ? (
          <div className="flex flex-col items-center gap-4">
            {uploadError ? (
              <p role="alert" className="text-center text-xs leading-4 text-destructive">
                {uploadError}
              </p>
            ) : null}
            <div className="flex items-center justify-center gap-3">
              <Button variant="solid" size="sm" onClick={() => void handleSend()}>
                ارسال دوباره
              </Button>
              <Button variant="quiet" size="sm" onClick={handleRetake}>
                ضبط دوباره
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-center gap-10">
            <NextButton
              type="button"
              mark="send"
              label="ارسال ویدیو"
              onClick={() => {
                confirmAcceptedRef.current = false;
                setPhase('confirm');
              }}
            />
            <button
              type="button"
              onClick={handleRetake}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-destructive transition-opacity outline-none hover:opacity-80 focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              <Icons.retake className="size-4" strokeWidth={2} aria-hidden="true" />
              <span>تلاش دوباره</span>
            </button>
          </div>
        )
      }
    >
      <div
        data-camera-preview
        className="relative flex aspect-[350/446] w-full flex-none flex-col items-center justify-center overflow-hidden rounded-2xl bg-muted"
      >
        {phase === 'opening' ? (
          <p className="text-sm text-muted-foreground">در حال باز کردن دوربین...</p>
        ) : isReviewOrLater ? (
          <video
            key={recordedUrl ?? 'recorded-empty'}
            src={recordedUrl ?? undefined}
            controls
            playsInline
            preload="auto"
            className="h-full w-full bg-black object-cover"
          />
        ) : (
          <>
            <video
              ref={liveVideoRef}
              autoPlay
              playsInline
              muted
              className="h-full w-full scale-x-[-1] object-cover"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-10 top-10 aspect-square rounded-full border border-on-fill/80"
            />
            <div className="pointer-events-none absolute inset-x-4 bottom-4 rounded-xl bg-background/95 px-4 py-3 text-center text-xs font-medium leading-5 text-foreground">
              من {displayName || 'کاربر'} با پذیرش قوانین در <BrandText>{brand.appName}</BrandText>{' '}
              حساب باز می‌کنم
            </div>
          </>
        )}
      </div>

      <ConfirmDialog
        open={phase === 'confirm'}
        onOpenChange={(open) => {
          if (!open && !confirmAcceptedRef.current && phase === 'confirm') {
            setPhase('review');
          }
        }}
        icon={<Icons.video className="size-6" strokeWidth={1.75} />}
        title="بررسی ویدیو"
        description="در صورت درست بودن موارد زیر، ویدیو خود را ارسال کنید"
        confirmLabel="تایید و ارسال"
        cancelLabel="دوباره بررسی می‌کنم"
        onConfirm={() => void handleSend()}
        onCancel={() => setPhase('review')}
      >
        <ul className="flex flex-col gap-1.5 text-xs leading-5 text-muted-foreground">
          <li className="flex items-center gap-2">
            <span className="size-1 rounded-full bg-muted-foreground" aria-hidden="true" />
            <span>صدا واضح و رسا است</span>
          </li>
          <li className="flex items-center gap-2">
            <span className="size-1 rounded-full bg-muted-foreground" aria-hidden="true" />
            <span>چهره مقابل دوربین است</span>
          </li>
          <li className="flex items-center gap-2">
            <span className="size-1 rounded-full bg-muted-foreground" aria-hidden="true" />
            <span>نور مناسب است</span>
          </li>
        </ul>
      </ConfirmDialog>
    </EnrollmentStepFrame>
  );
}
