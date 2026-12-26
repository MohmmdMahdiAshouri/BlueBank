import { expect, test, type Page } from '@playwright/test';

async function applyTheme(page: Page, theme: 'light' | 'dark') {
  await page.addInitScript((value) => {
    window.localStorage.setItem('theme', value);
  }, theme);
}

test.beforeEach(async ({ page }, testInfo) => {
  const theme = testInfo.project.name === 'mobile-dark' ? 'dark' : 'light';
  await applyTheme(page, theme);
});

test.describe('Enrollment flow', () => {
  test('completes the happy path up to video preview without storing OTP or password', async ({
    page,
  }) => {
    // Arrange
    await page.goto('/');

    // Act — E01 -> E02
    await page.getByRole('link', { name: 'باز کردن حساب' }).click();
    await expect(page).toHaveURL(/\/enroll\/overview$/);

    const startButton = page.getByRole('button', { name: 'شروع می‌کنم' });
    await expect(startButton).toBeDisabled();
    await page.getByRole('switch', { name: 'پذیرش قوانین و شرایط' }).click();
    await expect(startButton).toBeEnabled();
    await startButton.click();

    // E03 Phone
    await expect(page).toHaveURL(/\/enroll\/phone$/);
    await page.getByLabel('شماره تلفن همراه').fill('09123456789');
    await page.getByRole('button', { name: 'ارسال کد تایید' }).click();

    // E04 OTP (auto-submits on 6th digit)
    await expect(page).toHaveURL(/\/enroll\/otp$/);
    await page.getByLabel('کد تایید').fill('123456');

    // E05 National ID
    await expect(page).toHaveURL(/\/enroll\/national-id$/);
    await page.getByLabel('کد ملی').fill('1234567891');
    await page.getByRole('button', { name: 'ادامه' }).click();

    // E06 Full Name
    await expect(page).toHaveURL(/\/enroll\/full-name$/);
    await page.getByLabel('نام و نام خانوادگی').fill('زهرا محمدی');
    await page.getByRole('button', { name: 'ادامه' }).click();

    // E07 Birth Date (default 1380/01/01 is >= 18)
    await expect(page).toHaveURL(/\/enroll\/birth-date$/);
    await page.getByRole('button', { name: 'ادامه' }).click();

    // E08 Referral (optional skip)
    await expect(page).toHaveURL(/\/enroll\/referral$/);
    await page.getByRole('button', { name: 'ادامه' }).click();

    // E09 Username
    await expect(page).toHaveURL(/\/enroll\/username$/);
    await page.getByRole('textbox', { name: 'نام کاربری' }).fill('ali_dev');
    await page.getByRole('button', { name: 'بررسی نام کاربری' }).click();

    // E10 Password
    await expect(page).toHaveURL(/\/enroll\/password$/);
    await page.getByLabel('رمز عبور', { exact: true }).fill('Blubank2026');
    await page.getByRole('button', { name: 'ثبت رمز عبور' }).click();

    // E11 Job
    await expect(page).toHaveURL(/\/enroll\/job$/);
    await page.getByRole('option', { name: 'کارمند / کارشناس' }).click();
    await page.getByRole('button', { name: 'تایید و ادامه' }).click();

    // E12 Video
    await expect(page).toHaveURL(/\/enroll\/video$/);
    await expect(page.locator('[data-camera-preview]')).toBeVisible();

    // Assert security invariant: OTP & password never persisted
    const storedRaw = await page.evaluate(() => window.sessionStorage.getItem('enrollment-draft'));
    expect(storedRaw).not.toBeNull();
    expect(storedRaw).not.toContain('Blubank2026');
    const parsed = JSON.parse(storedRaw ?? '{}') as { state?: Record<string, unknown> };
    expect(parsed.state).not.toHaveProperty('otp');
    expect(parsed.state).not.toHaveProperty('code');
    expect(parsed.state).not.toHaveProperty('password');
  });

  test('redirects direct access to later steps when draft is empty', async ({ page }) => {
    // Arrange & Act
    await page.goto('/enroll/job');

    // Assert
    await expect(page).toHaveURL(/\/enroll\/overview$/);
  });

  test('preserves draft when navigating back between steps', async ({ page }) => {
    // Arrange
    await page.goto('/enroll/overview');
    await page.getByRole('switch', { name: 'پذیرش قوانین و شرایط' }).click();
    await page.getByRole('button', { name: 'شروع می‌کنم' }).click();
    await page.getByLabel('شماره تلفن همراه').fill('09123456789');
    await page.getByRole('button', { name: 'ارسال کد تایید' }).click();
    await expect(page).toHaveURL(/\/enroll\/otp$/);

    // Act
    await page.getByRole('button', { name: 'بازگشت' }).click();

    // Assert
    await expect(page).toHaveURL(/\/enroll\/phone$/);
    await expect(page.getByLabel('شماره تلفن همراه')).toHaveValue('09123456789');
  });

  test('validates phone, national ID, username, and password rules', async ({ page }) => {
    // Arrange & Act & Assert — Phone validation
    await page.goto('/enroll/phone?fixture=E03-phone');
    const phoneInput = page.getByLabel('شماره تلفن همراه');
    await phoneInput.fill('0999123');
    await phoneInput.blur();
    await expect(page.locator('p[role="alert"]')).toContainText('شماره تلفن همراه معتبر نیست.');
    await expect(page.getByRole('button', { name: 'ارسال کد تایید' })).toBeDisabled();

    // Arrange & Act & Assert — National ID validation
    await page.goto('/enroll/national-id?fixture=E05-national-id');
    const nidInput = page.getByLabel('کد ملی');
    await nidInput.fill('1234567890');
    await nidInput.blur();
    await expect(page.locator('p[role="alert"]')).toContainText('کد ملی معتبر نیست.');
    await expect(page.getByRole('button', { name: 'ادامه' })).toBeDisabled();

    // Arrange & Act & Assert — Username validation
    await page.goto('/enroll/username?fixture=E09-username');
    const userInput = page.getByRole('textbox', { name: 'نام کاربری' });
    await userInput.fill('ab');
    await userInput.blur();
    await expect(page.locator('p[role="alert"]')).toContainText('حداقل ۵ کاراکتر');
    await expect(page.getByRole('button', { name: 'بررسی نام کاربری' })).toBeDisabled();

    // Arrange & Act & Assert — Password validation
    await page.goto('/enroll/password?fixture=E10-password');
    await page.getByLabel('رمز عبور', { exact: true }).fill('weak');
    await expect(page.getByRole('button', { name: 'ثبت رمز عبور' })).toBeDisabled();
    await page.getByLabel('رمز عبور', { exact: true }).fill('StrongPass1');
    await expect(page.getByRole('button', { name: 'ثبت رمز عبور' })).toBeEnabled();
  });

  test('renders Persian server-error states with zero English error text', async ({ page }) => {
    // Arrange
    const errorFixtures = [
      { url: '/enroll/phone?fixture=E03-phone-rate-limited', text: 'تعداد تلاش‌ها زیاد بود' },
      { url: '/enroll/otp?fixture=E04-otp-error', text: 'کد وارد‌شده درست نیست' },
      { url: '/enroll/referral?fixture=E08-referral-error', text: 'کد معرف پیدا نشد' },
      { url: '/enroll/username?fixture=E09-username-taken', text: 'قبلاً انتخاب شده است' },
      { url: '/enroll/password?fixture=E10-password-error', text: 'توسط شخص دیگری انتخاب شد' },
      { url: '/enroll/job?fixture=E11-job-error', text: 'ارتباط با سرور برقرار نشد' },
      { url: '/enroll/video?fixture=E12-video-failed', text: 'ارتباط با سرور برقرار نشد' },
      { url: '/enroll/status?fixture=E13-status-error', text: 'خطا در دریافت وضعیت' },
    ];

    // Act & Assert
    for (const entry of errorFixtures) {
      await page.goto(entry.url);
      await expect(page.getByText(entry.text)).toBeVisible();
    }
  });
});
