'use client';

import { BrandText } from '@/components/brand/brand-text';
import { BrandWordmark } from '@/components/brand/brand-wordmark';
import { AppHeader } from '@/components/layout/app-header';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Icons } from '@/components/ui/icons';
import { PrimaryButton } from '@/components/ui/primary-button';
import { brand } from '@/config/brand';
import { ApiError } from '@/lib/api';
import { useAppRouter } from '@/lib/navigation';
import { useEnrollmentState } from '../api/hooks';
import { getEnrollmentApiErrorMessage } from '../messages';
import { EnrollmentStepFrame } from './enrollment-layout';
import { useEnrollmentFixture } from './use-enrollment-fixture';
import { useEnrollmentPublicId } from './use-enrollment-public-id';

const PENDING_REVIEW_POLL_MS = 30_000;

export function StatusScreen() {
  const router = useAppRouter();
  const fixture = useEnrollmentFixture();
  const publicId = useEnrollmentPublicId();

  const statusQuery = useEnrollmentState(publicId, {
    enabled: !fixture,
    refetchInterval: (query) =>
      query.state.data?.status === 'PENDING_REVIEW' ? PENDING_REVIEW_POLL_MS : false,
  });

  const phase =
    fixture?.statusPhase ??
    (statusQuery.isPending
      ? 'loading'
      : statusQuery.isError
        ? 'error'
        : (statusQuery.data?.status ?? 'PENDING_REVIEW'));

  const errorMessage = fixture?.apiErrorCode
    ? getEnrollmentApiErrorMessage(new ApiError(fixture.apiErrorCode))
    : getEnrollmentApiErrorMessage(statusQuery.error);

  return (
    <EnrollmentStepFrame
      header={<AppHeader center={<BrandWordmark />} />}
      contentClassName="flex flex-col items-center justify-center text-center"
      footer={
        phase === 'APPROVED' ? (
          <PrimaryButton onClick={() => router.push('/')}>
            ورود به <BrandText>{brand.shortName}</BrandText>
          </PrimaryButton>
        ) : undefined
      }
    >
      {phase === 'loading' ? (
        <p className="text-sm text-muted-foreground">در حال بررسی وضعیت...</p>
      ) : phase === 'APPROVED' ? (
        <div className="flex flex-col items-center gap-2.5">
          <div
            aria-hidden="true"
            className="mb-2 flex size-16 items-center justify-center rounded-full bg-brand-50 text-brand-500"
          >
            <Icons.statusApproved className="size-7" strokeWidth={1.75} />
          </div>
          <h2 className="text-base font-bold leading-6 text-foreground">حساب شما باز شد</h2>
          <p className="text-xs leading-5 text-muted-foreground">
            درخواست افتتاح حساب شما تایید شده است و هم‌اکنون می‌توانید وارد حساب خود شوید.
          </p>
        </div>
      ) : phase === 'REJECTED' ? (
        <div className="flex flex-col items-center gap-2.5">
          <div
            aria-hidden="true"
            className="mb-2 flex size-16 items-center justify-center rounded-full bg-destructive/10 text-destructive"
          >
            <Icons.statusRejected className="size-7" strokeWidth={1.75} />
          </div>
          <h2 className="text-base font-bold leading-6 text-foreground">درخواست شما تایید نشد</h2>
          <p className="text-xs leading-5 text-muted-foreground">
            برای بررسی بیشتر می‌توانید با پشتیبانی تماس بگیرید.
          </p>
        </div>
      ) : phase === 'PENDING_REVIEW' ? (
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
            ویدیو و اطلاعات شما دریافت شد و در حال بررسی است. وضعیت درخواست به‌صورت خودکار
            به‌روزرسانی می‌شود.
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
