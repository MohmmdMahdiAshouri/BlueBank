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
import { useAppRouter } from '@/lib/navigation';
import {
  pickSupportedVideoMimeType,
  VIDEO_MAX_BYTES,
  VIDEO_MAX_DURATION_SECONDS,
} from '@/lib/video-capture-config';
import { useSubmitEnrollment, useUploadVideo } from '../api/hooks';
import { EnrollmentError } from '../api/types';
import type { VideoFixturePhase } from '../dev/fixtures';
import { ENROLLMENT_ERROR_MESSAGES, getEnrollmentErrorMessage } from '../messages';
import { getEnrollmentBackRoute, getEnrollmentStepRoute } from '../steps';
import { useEnrollmentDraftStore } from '../store/enrollment-draft-store';
import { EnrollmentStepFrame } from './enrollment-layout';
import { useEnrollmentFixture } from './use-enrollment-fixture';
import { useEnrollmentPublicId } from './use-enrollment-public-id';

export function VideoScreen() {
  const router = useAppRouter();
  const fixture = useEnrollmentFixture();
  const publicId = useEnrollmentPublicId();
  const fullName = useEnrollmentDraftStore((state) => state.fullName);
  const markSubmitted = useEnrollmentDraftStore((state) => state.markSubmitted);
  const uploadMutation = useUploadVideo();
  const submitMutation = useSubmitEnrollment();

  const [phase, setPhase] = useState<VideoFixturePhase>(() => fixture?.videoPhase ?? 'opening');
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(
    () => fixture?.recordingSeconds ?? 0,
  );
  const [uploadError, setUploadError] = useState<string | undefined>(() =>
    fixture?.errorCode
      ? getEnrollmentErrorMessage(new EnrollmentError(fixture.errorCode))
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
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
  }, []);

  const acquireCamera = useCallback(
    async (isCancelled: () => boolean = () => false) => {
      stopStream();

      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        if (!isCancelled()) {
          setPhase('permission-denied');
        }
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user' },
          audio: true,
        });

        if (isCancelled()) {
          for (const track of stream.getTracks()) {
            track.stop();
          }
          return;
        }

        if (stream.getAudioTracks().length === 0) {
          for (const track of stream.getTracks()) {
            track.stop();
          }
          setPhase('no-microphone');
          return;
        }

        streamRef.current = stream;
        if (liveVideoRef.current) {
          liveVideoRef.current.srcObject = stream;
        }
        setPhase('ready');
      } catch (error) {
        if (isCancelled()) {
          return;
        }

        const name = error instanceof DOMException ? error.name : '';
        if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setPhase('no-microphone');
          return;
        }

        setPhase('permission-denied');
      }
    },
    [stopStream],
  );

  const openCamera = useCallback(() => {
    setUploadError(undefined);
    setPhase('opening');
    void acquireCamera();
  }, [acquireCamera]);

  useEffect(() => {
    if (fixture) {
      return;
    }

    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) {
        void acquireCamera(() => cancelled);
      }
    });

    return () => {
      cancelled = true;
      stopTimer();
      stopStream();
    };
  }, [acquireCamera, fixture, stopStream, stopTimer]);

  useEffect(() => {
    if (liveVideoRef.current && streamRef.current && (phase === 'ready' || phase === 'recording')) {
      liveVideoRef.current.srcObject = streamRef.current;
    }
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
    const stream = streamRef.current;
    if (!stream || typeof MediaRecorder === 'undefined') {
      return;
    }

    chunksRef.current = [];
    setElapsedSeconds(0);
    setUploadError(undefined);

    const mimeType = pickSupportedVideoMimeType();
    recordedMimeRef.current = mimeType || 'video/webm';

    const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);

    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) {
        chunksRef.current.push(event.data);
      }
    };

    recorder.onstop = () => {
      const blob = new Blob(chunksRef.current, { type: recordedMimeRef.current });
      if (recordedUrl) {
        URL.revokeObjectURL(recordedUrl);
      }

      const nextUrl = URL.createObjectURL(blob);
      setRecordedBlob(blob);
      setRecordedUrl(nextUrl);
      setPhase('review');
    };

    recorderRef.current = recorder;
    recorder.start(250);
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
    if (recordedUrl) {
      URL.revokeObjectURL(recordedUrl);
    }
    setRecordedBlob(null);
    setRecordedUrl(null);
    setElapsedSeconds(0);
    setUploadError(undefined);

    if (fixture) {
      setPhase('ready');
      return;
    }

    void openCamera();
  }

  async function handleSend() {
    if (!recordedBlob) {
      setUploadError(ENROLLMENT_ERROR_MESSAGES.Unknown);
      setPhase('failed');
      return;
    }

    if (recordedBlob.size > VIDEO_MAX_BYTES) {
      setUploadError(ENROLLMENT_ERROR_MESSAGES.VideoTooLarge);
      setPhase('failed');
      return;
    }

    setUploadError(undefined);
    setPhase('sending');

    try {
      await uploadMutation.mutateAsync({
        blob: recordedBlob,
        mimeType: recordedMimeRef.current,
        durationSeconds: elapsedSeconds,
      });
      const submitted = await submitMutation.mutateAsync();
      markSubmitted(submitted.status, submitted.enrollmentId);
      router.push(getEnrollmentStepRoute(publicId, 'COMPLETED'));
    } catch (error) {
      setUploadError(getEnrollmentErrorMessage(error));
      setPhase('failed');
    }
  }

  if (phase === 'permission-denied' || phase === 'no-microphone') {
    const message =
      phase === 'no-microphone'
        ? 'دوربین باز شد، اما میکروفونی در دسترس نیست و ضبط ویدیو به صدا هم نیاز دارد. دسترسی میکروفون را از تنظیمات مرورگر یا دستگاه فعال کنید و دوباره تلاش کنید.'
        : 'دسترسی دوربین رد شده است. از تنظیمات مرورگر اجازه دسترسی به دوربین را فعال کرده و صفحه را دوباره باز کنید.';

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
          <div className="flex justify-center">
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
              onClick={() => setPhase('confirm')}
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
            src={recordedUrl ?? undefined}
            controls
            playsInline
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
          if (!open && phase === 'confirm') {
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
