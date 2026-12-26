'use client';

import { BrandText } from '@/components/brand/brand-text';
import { BrandWordmark } from '@/components/brand/brand-wordmark';
import { AppHeader } from '@/components/layout/app-header';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Icons } from '@/components/ui/icons';
import { PrimaryButton } from '@/components/ui/primary-button';
import { brand } from '@/config/brand';
import { maskPhoneNumber } from '@/lib/digits';
import { useAppRouter } from '@/lib/navigation';
import { useEnrollmentStatus, useRestartEnrollment } from '../api/hooks';
import { EnrollmentError } from '../api/types';
import { getEnrollmentErrorMessage } from '../messages';
import { useEnrollmentDraftStore } from '../store/enrollment-draft-store';
import { EnrollmentStepFrame } from './enrollment-layout';
import { useEnrollmentFixture } from './use-enrollment-fixture';

export function StatusScreen() {
  const router = useAppRouter();
  const fixture = useEnrollmentFixture();
  const draft = useEnrollmentDraftStore();
  const restartMutation = useRestartEnrollment();

  const shouldFetch = !fixture;
  const statusQuery = useEnrollmentStatus(draft.enrollmentId ?? undefined, shouldFetch);

  const phase =
    fixture?.statusPhase ??
    (statusQuery.isLoading
      ? 'loading'
      : statusQuery.isError
        ? 'error'
        : (statusQuery.data?.status ?? draft.applicationStatus ?? 'pending'));

  const maskedPhone =
    statusQuery.data?.maskedPhone ?? maskPhoneNumber(fixture?.draft?.phone ?? draft.phone);
  const username = statusQuery.data?.username ?? fixture?.draft?.username ?? draft.username;
  const rejectionReason =
    statusQuery.data?.rejectionReason ??
    fixture?.draft?.rejectionReason ??
    draft.rejectionReason ??
    'چهره در ویدیو به‌وضوح دیده نمی‌شود.';

  const errorMessage = fixture?.errorCode
    ? getEnrollmentErrorMessage(new EnrollmentError(fixture.errorCode))
    : getEnrollmentErrorMessage(statusQuery.error);

  async function handleRestart() {
    await restartMutation.mutateAsync();
    draft.reset();
    router.push('/enroll/overview');
  }

  return (
    <EnrollmentStepFrame
      header={<AppHeader center={<BrandWordmark />} />}
      contentClassName="flex flex-col items-center justify-center text-center"
      footer={
        phase === 'approved' ? (
          <PrimaryButton onClick={() => router.push('/')}>
            ورود به <BrandText>{brand.shortName}</BrandText>
          </PrimaryButton>
        ) : phase === 'rejected' ? (
          <PrimaryButton disabled={restartMutation.isPending} onClick={() => void handleRestart()}>
            شروع دوباره
          </PrimaryButton>
        ) : undefined
      }
    >
      {phase === 'loading' ? (
        <p className="text-sm text-muted-foreground">در حال بررسی وضعیت...</p>
      ) : phase === 'approved' ? (
        <div className="flex flex-col items-center gap-2.5">
          <div
            aria-hidden="true"
            className="mb-2 flex size-16 items-center justify-center rounded-full bg-brand-50 text-brand-500"
          >
            <Icons.statusApproved className="size-7" strokeWidth={1.75} />
          </div>
          <h2 className="text-base font-bold leading-6 text-foreground">حساب شما باز شد</h2>
          <p className="text-xs leading-5 text-muted-foreground">
            حالا می‌توانید با نام کاربری{' '}
            <span className="latin-digits font-semibold text-foreground">{username}</span> و رمزی که
            انتخاب کرده‌اید وارد شوید.
          </p>
        </div>
      ) : phase === 'rejected' ? (
        <div className="flex flex-col items-center gap-2.5">
          <div
            aria-hidden="true"
            className="mb-2 flex size-16 items-center justify-center rounded-full bg-destructive/10 text-destructive"
          >
            <Icons.statusRejected className="size-7" strokeWidth={1.75} />
          </div>
          <h2 className="text-base font-bold leading-6 text-foreground">درخواست شما تایید نشد</h2>
          <p className="text-xs leading-5 text-muted-foreground">{rejectionReason}</p>
          <p className="text-xs leading-5 text-muted-foreground">
            می‌توانید دوباره از ابتدا درخواست بدهید. نام کاربری‌ای که انتخاب کرده بودید آزاد شده
            است.
          </p>
        </div>
      ) : phase === 'pending' ? (
        <div className="flex flex-col items-center gap-2.5">
          <div
            aria-hidden="true"
            className="mb-2 flex size-16 items-center justify-center rounded-full bg-muted text-muted-foreground"
          >
            <Icons.statusPending className="size-7" strokeWidth={1.75} />
          </div>
          <h2 className="text-base font-bold leading-6 text-foreground">
            در حال بررسی اطلاعات شما
          </h2>
          <p className="text-xs leading-5 text-muted-foreground">
            ویدیو و اطلاعات شما دریافت شد و در حال بررسی است. نتیجه را با پیامک به شمارهٔ{' '}
            <bdi>{maskedPhone}</bdi> اطلاع می‌دهیم.
          </p>
          <p className="text-xs leading-5 text-muted-foreground">
            تا تایید نهایی هنوز حسابی ندارید، بنابراین ورود با نام کاربری ممکن نیست. نام کاربری{' '}
            <span className="latin-digits font-semibold text-foreground">{username}</span> برای شما
            نگه داشته شده است.
          </p>
        </div>
      ) : (
        <ConfirmDialog
          open
          tone="danger"
          icon={<Icons.statusRejected className="size-6" strokeWidth={1.75} />}
          title="خطا در دریافت وضعیت"
          description={errorMessage}
          confirmLabel="تلاش دوباره"
          cancelLabel="بازگشت به صفحه اصلی"
          onConfirm={() => void statusQuery.refetch()}
          onCancel={() => router.push('/')}
        />
      )}
    </EnrollmentStepFrame>
  );
}
