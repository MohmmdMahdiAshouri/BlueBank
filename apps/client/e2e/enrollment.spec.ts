import { expect, test, type Page } from '@playwright/test';
import {
  FIXTURE_PUBLIC_ID,
  generateUniquePhone,
  generateUniqueUsername,
  generateValidNationalCode,
  readOtpFromBackendLog,
} from './enrollment-helpers.ts';

async function applyTheme(page: Page, theme: 'light' | 'dark') {
  await page.addInitScript((value) => {
    window.localStorage.setItem('theme', value);
  }, theme);
}

test.describe.configure({ mode: 'serial' });

test.beforeEach(async ({ page }, testInfo) => {
  const theme = testInfo.project.name === 'mobile-dark' ? 'dark' : 'light';
  await applyTheme(page, theme);
});

test.describe('Enrollment flow (real backend + page.route edge cases)', () => {
  test('completes full real-backend enrollment from E01 through E13 status without leaking OTP, phone, or password', async ({
    page,
  }, testInfo) => {
    // Arrange
    const seed = Date.now() + (testInfo.project.name === 'mobile-dark' ? 777 : 0);
    const phone = generateUniquePhone(seed);
    const nationalCode = generateValidNationalCode(seed);
    const username = generateUniqueUsername(seed);
    const password = `BlueBank${String(seed).slice(-4)}`;

    // Act — E01 Welcome -> E02 Overview
    await page.goto('/');
    await page.getByRole('link', { name: 'باز کردن حساب' }).click();
    await expect(page).toHaveURL(/\/enroll\/overview$/);

    const startButton = page.getByRole('button', { name: 'شروع می‌کنم' });
    await expect(startButton).toBeDisabled();
    await page.getByRole('switch', { name: 'پذیرش قوانین و شرایط' }).click();
    await expect(startButton).toBeEnabled();
    await startButton.click();

    // E03 Phone -> real POST /api/v1/enrollments/challenge
    await expect(page).toHaveURL(/\/enroll\/phone$/);
    await page.getByLabel('شماره تلفن همراه').fill(phone);
    await page.getByRole('button', { name: 'ارسال کد تایید' }).click();

    // E04 OTP -> read from backend dev debug log (ADR 0009 preserved)
    await expect(page).toHaveURL(/\/enroll\/otp$/);
    const otp = await readOtpFromBackendLog(phone);
    await page.getByLabel('کد تایید').fill(otp);

    // E05 National ID -> URL carries server UUID publicId
    await expect(page).toHaveURL(/\/enroll\/[0-9a-f-]{36}\/national-id$/i);
    const publicIdMatch = /\/enroll\/([0-9a-f-]{36})\/national-id/i.exec(page.url());
    expect(publicIdMatch?.[1]).toBeTruthy();
    const publicId = publicIdMatch![1]!;

    await page.getByLabel('کد ملی').fill(nationalCode);
    await page.getByRole('button', { name: 'ادامه' }).click();

    // E06 Full Name (split firstName / lastName)
    await expect(page).toHaveURL(new RegExp(`/enroll/${publicId}/full-name$`));
    await page.getByLabel('نام', { exact: true }).fill('زهرا');
    await page.getByLabel('نام خانوادگی', { exact: true }).fill('محمدی');
    await page.getByRole('button', { name: 'ادامه' }).click();

    // E07 Birth Date (default Jalali 1380/01/01 -> Gregorian 2001-03-21)
    await expect(page).toHaveURL(new RegExp(`/enroll/${publicId}/birth-date$`));
    await page.getByRole('button', { name: 'ادامه' }).click();

    // E08 Referral (skip -> null)
    await expect(page).toHaveURL(new RegExp(`/enroll/${publicId}/referral$`));
    await page.getByRole('button', { name: 'ادامه' }).click();

    // E09 Username
    await expect(page).toHaveURL(new RegExp(`/enroll/${publicId}/username$`));
    await page.getByRole('textbox', { name: 'نام کاربری' }).fill(username);
    await page.getByRole('button', { name: 'ثبت نام کاربری' }).click();

    // E10 Password
    await expect(page).toHaveURL(new RegExp(`/enroll/${publicId}/password$`));
    await page.getByLabel('رمز عبور', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'ثبت رمز عبور' }).click();

    // E11 Occupation (real seeded list from GET /api/v1/enrollments/occupations)
    await expect(page).toHaveURL(new RegExp(`/enroll/${publicId}/job$`));
    await page.getByRole('option', { name: 'برنامه‌نویس / متخصص فناوری اطلاعات (IT)' }).click();
    await page.getByRole('button', { name: 'تایید و ادامه' }).click();

    // E12 Video: real MediaRecorder capture -> review playback -> confirm dialog -> upload -> E13 status
    await expect(page).toHaveURL(new RegExp(`/enroll/${publicId}/video$`));
    await expect(page.locator('[data-camera-preview]')).toBeVisible();
    const startRecordButton = page.getByRole('button', { name: 'شروع ضبط ویدیو' });
    await expect(startRecordButton).toBeVisible();
    await startRecordButton.click();

    const stopRecordButton = page.getByRole('button', { name: 'پایان ضبط ویدیو' });
    await expect(stopRecordButton).toBeVisible();
    await page.waitForTimeout(1200);
    await stopRecordButton.click();

    const reviewVideo = page.locator('[data-camera-preview] video');
    await expect(reviewVideo).toBeVisible();
    await expect
      .poll(() =>
        reviewVideo.evaluate((el) => {
          const video = el as HTMLVideoElement;
          return Boolean(video.currentSrc.startsWith('blob:') && video.readyState >= 2);
        }),
      )
      .toBe(true);

    await page.getByRole('button', { name: 'ارسال ویدیو' }).click();
    await expect(page.getByText('بررسی ویدیو')).toBeVisible();
    await page.getByRole('button', { name: 'تایید و ارسال' }).click();

    // E13 Status renders real PENDING_REVIEW state without rejection reason, restart button, or phone
    await expect(page).toHaveURL(new RegExp(`/enroll/${publicId}/status$`), { timeout: 15_000 });
    await expect(page.getByText('در حال بررسی اطلاعات شما')).toBeVisible();
    await expect(page.getByRole('button', { name: 'شروع دوباره' })).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText(phone);

    // Assert security invariants: OTP, password, and post-verification phone never persisted
    const storedRaw = await page.evaluate(() => window.sessionStorage.getItem('enrollment-draft'));
    expect(storedRaw).not.toBeNull();
    expect(storedRaw).not.toContain(otp);
    expect(storedRaw).not.toContain(password);
    expect(storedRaw).not.toContain(phone);
  });

  test('keeps sending progress visible after confirming video upload without reverting to review', async ({
    page,
  }) => {
    // Arrange
    let uploaded = false;
    await page.route(`**/api/v1/enrollments/${FIXTURE_PUBLIC_ID}`, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          statusCode: 200,
          message: 'ok',
          data: {
            publicId: FIXTURE_PUBLIC_ID,
            status: uploaded ? 'PENDING_REVIEW' : 'IN_PROGRESS',
            currentStep: uploaded ? 'COMPLETED' : 'VIDEO_VERIFICATION',
            expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
          },
          error: null,
          path: `/api/v1/enrollments/${FIXTURE_PUBLIC_ID}`,
          timestamp: new Date().toISOString(),
        }),
      }),
    );
    await page.route(`**/api/v1/enrollments/${FIXTURE_PUBLIC_ID}/video`, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 600));
      uploaded = true;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          statusCode: 200,
          message: 'ok',
          data: {
            publicId: FIXTURE_PUBLIC_ID,
            status: 'PENDING_REVIEW',
            currentStep: 'COMPLETED',
            expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
          },
          error: null,
          path: `/api/v1/enrollments/${FIXTURE_PUBLIC_ID}/video`,
          timestamp: new Date().toISOString(),
        }),
      });
    });

    // Act
    await page.goto(`/enroll/${FIXTURE_PUBLIC_ID}/video`);
    await page.getByRole('button', { name: 'شروع ضبط ویدیو' }).click();
    await page.waitForTimeout(1000);
    await page.getByRole('button', { name: 'پایان ضبط ویدیو' }).click();
    await page.getByRole('button', { name: 'ارسال ویدیو' }).click();
    await page.getByRole('button', { name: 'تایید و ارسال' }).click();

    // Assert
    await expect(page.getByText('در حال ارسال ویدیو')).toBeVisible();
    await expect(page.getByRole('button', { name: 'ارسال ویدیو' })).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`/enroll/${FIXTURE_PUBLIC_ID}/status$`));
  });

  test('maps network failure, 500, and 429 on challenge via page.route to Persian copy', async ({
    page,
  }) => {
    // Arrange
    await page.goto('/enroll/overview');
    await page.getByRole('switch', { name: 'پذیرش قوانین و شرایط' }).click();
    await page.getByRole('button', { name: 'شروع می‌کنم' }).click();
    await expect(page).toHaveURL(/\/enroll\/phone$/);

    // Act & Assert — Network down
    await page.route('**/api/v1/enrollments/challenge', (route) => route.abort('failed'));
    await page.getByLabel('شماره تلفن همراه').fill('09123456789');
    await page.getByRole('button', { name: 'ارسال کد تایید' }).click();
    await expect(page.getByText('ارتباط با سرور برقرار نشد')).toBeVisible();

    // Act & Assert — 500 INTERNAL_ERROR (no raw English message leaked)
    await page.unroute('**/api/v1/enrollments/challenge');
    await page.route('**/api/v1/enrollments/challenge', (route) =>
      route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({
          success: false,
          statusCode: 500,
          message: 'SENSITIVE_INTERNAL_TEXT',
          data: null,
          error: { code: 'INTERNAL_ERROR' },
          path: '/api/v1/enrollments/challenge',
          timestamp: new Date().toISOString(),
        }),
      }),
    );
    await page.getByRole('button', { name: 'ارسال کد تایید' }).click();
    await expect(page.getByText('خطای داخلی سرور رخ داد')).toBeVisible();
    await expect(page.locator('body')).not.toContainText('SENSITIVE_INTERNAL_TEXT');

    // Act & Assert — 429 RATE_LIMITED
    await page.unroute('**/api/v1/enrollments/challenge');
    await page.route('**/api/v1/enrollments/challenge', (route) =>
      route.fulfill({
        status: 429,
        contentType: 'application/json',
        body: JSON.stringify({
          success: false,
          statusCode: 429,
          message: 'Too many requests',
          data: null,
          error: { code: 'RATE_LIMITED' },
          path: '/api/v1/enrollments/challenge',
          timestamp: new Date().toISOString(),
        }),
      }),
    );
    await page.getByRole('button', { name: 'ارسال کد تایید' }).click();
    await expect(page.getByText('تعداد درخواست‌ها زیاد بود')).toBeVisible();
  });

  test('redirects expired enrollment (410 ENROLLMENT_EXPIRED) to /enroll/phone with Persian notice', async ({
    page,
  }) => {
    // Arrange
    await page.route(`**/api/v1/enrollments/${FIXTURE_PUBLIC_ID}`, (route) =>
      route.fulfill({
        status: 410,
        contentType: 'application/json',
        body: JSON.stringify({
          success: false,
          statusCode: 410,
          message: 'expired',
          data: null,
          error: { code: 'ENROLLMENT_EXPIRED' },
          path: `/api/v1/enrollments/${FIXTURE_PUBLIC_ID}`,
          timestamp: new Date().toISOString(),
        }),
      }),
    );

    // Act
    await page.goto(`/enroll/${FIXTURE_PUBLIC_ID}/national-id`);

    // Assert
    await expect(page).toHaveURL(/\/enroll\/phone$/);
    await expect(page.getByText('مهلت تکمیل پرونده ثبت‌نام به پایان رسیده است')).toBeVisible();
  });

  test('recovers from 409 ENROLLMENT_STEP_NOT_ALLOWED by refetching state and navigating to server currentStep', async ({
    page,
  }) => {
    // Arrange
    let getCalls = 0;
    await page.route(`**/api/v1/enrollments/${FIXTURE_PUBLIC_ID}`, (route) => {
      getCalls += 1;
      const currentStep = getCalls === 1 ? 'NATIONAL_CODE' : 'USERNAME';
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          statusCode: 200,
          message: 'ok',
          data: {
            publicId: FIXTURE_PUBLIC_ID,
            status: 'IN_PROGRESS',
            currentStep,
            expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
          },
          error: null,
          path: `/api/v1/enrollments/${FIXTURE_PUBLIC_ID}`,
          timestamp: new Date().toISOString(),
        }),
      });
    });
    await page.route(`**/api/v1/enrollments/${FIXTURE_PUBLIC_ID}/national-code`, (route) =>
      route.fulfill({
        status: 409,
        contentType: 'application/json',
        body: JSON.stringify({
          success: false,
          statusCode: 409,
          message: 'conflict',
          data: null,
          error: { code: 'ENROLLMENT_STEP_NOT_ALLOWED' },
          path: `/api/v1/enrollments/${FIXTURE_PUBLIC_ID}/national-code`,
          timestamp: new Date().toISOString(),
        }),
      }),
    );

    // Act
    await page.goto(`/enroll/${FIXTURE_PUBLIC_ID}/national-id`);
    await page.getByLabel('کد ملی').fill('1234567891');
    await page.getByRole('button', { name: 'ادامه' }).click();

    // Assert
    await expect(page).toHaveURL(new RegExp(`/enroll/${FIXTURE_PUBLIC_ID}/username$`));
  });

  test('validates backend-mirrored client rules across E03, E05, E06, E08, E09, and E10 fixtures', async ({
    page,
  }) => {
    // Arrange & Act & Assert — Phone
    await page.goto('/enroll/phone?fixture=E03-phone');
    const phoneInput = page.getByLabel('شماره تلفن همراه');
    await phoneInput.fill('0999123');
    await phoneInput.blur();
    await expect(page.locator('p[role="alert"]')).toContainText('شماره تلفن همراه معتبر نیست.');

    // National ID
    await page.goto(`/enroll/${FIXTURE_PUBLIC_ID}/national-id?fixture=E05-national-id`);
    const nidInput = page.getByLabel('کد ملی');
    await nidInput.fill('1234567890');
    await nidInput.blur();
    await expect(page.locator('p[role="alert"]')).toContainText('کد ملی معتبر نیست.');

    // Full Name (split)
    await page.goto(`/enroll/${FIXTURE_PUBLIC_ID}/full-name?fixture=E06-full-name`);
    await page.getByLabel('نام', { exact: true }).fill('زهرا');
    await expect(page.getByRole('button', { name: 'ادامه' })).toBeDisabled();
    await page.getByLabel('نام خانوادگی', { exact: true }).fill('محمدی');
    await expect(page.getByRole('button', { name: 'ادامه' })).toBeEnabled();

    // Referral
    await page.goto(`/enroll/${FIXTURE_PUBLIC_ID}/referral?fixture=E08-referral`);
    const referralInput = page.getByLabel('کد معرف');
    await referralInput.fill('AB');
    await referralInput.blur();
    await expect(page.locator('p[role="alert"]')).toContainText('۶ تا ۲۰');

    // Username (4-30, no dot)
    await page.goto(`/enroll/${FIXTURE_PUBLIC_ID}/username?fixture=E09-username`);
    const userInput = page.getByRole('textbox', { name: 'نام کاربری' });
    await userInput.fill('ali.dev');
    await userInput.blur();
    await expect(page.locator('p[role="alert"]')).toContainText('۴ تا ۳۰');
    await expect(page.getByRole('button', { name: 'ثبت نام کاربری' })).toBeDisabled();

    // Password (8-64, letter + digit; lowercase allowed)
    await page.goto(`/enroll/${FIXTURE_PUBLIC_ID}/password?fixture=E10-password`);
    await page.getByLabel('رمز عبور', { exact: true }).fill('12345678');
    await expect(page.getByRole('button', { name: 'ثبت رمز عبور' })).toBeDisabled();
    await page.getByLabel('رمز عبور', { exact: true }).fill('simple12');
    await expect(page.getByRole('button', { name: 'ثبت رمز عبور' })).toBeEnabled();
  });
});
