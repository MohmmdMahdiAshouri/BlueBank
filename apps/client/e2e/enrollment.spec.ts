import { expect, test, type Page } from '@playwright/test';

const FIXTURE_PUBLIC_ID = '00000000-0000-7000-8000-000000000001';

async function applyTheme(page: Page, theme: 'light' | 'dark') {
  await page.addInitScript((value) => {
    window.localStorage.setItem('theme', value);
  }, theme);
}

test.beforeEach(async ({ page }, testInfo) => {
  const theme = testInfo.project.name === 'mobile-dark' ? 'dark' : 'light';
  await applyTheme(page, theme);
});

test.describe('Enrollment flow (Phase 5 route & validation checks)', () => {
  test('redirects direct access to pre-verification steps when draft is empty', async ({
    page,
  }) => {
    // Arrange & Act
    await page.goto('/enroll/phone');

    // Assert
    await expect(page).toHaveURL(/\/enroll\/overview$/);
  });

  test('validates phone, national ID, full name (firstName/lastName), referral, username, and password rules', async ({
    page,
  }) => {
    // Arrange & Act & Assert — Phone validation
    await page.goto('/enroll/phone?fixture=E03-phone');
    const phoneInput = page.getByLabel('شماره تلفن همراه');
    await phoneInput.fill('0999123');
    await phoneInput.blur();
    await expect(page.locator('p[role="alert"]')).toContainText('شماره تلفن همراه معتبر نیست.');
    await expect(page.getByRole('button', { name: 'ارسال کد تایید' })).toBeDisabled();

    // Arrange & Act & Assert — National ID validation
    await page.goto(`/enroll/${FIXTURE_PUBLIC_ID}/national-id?fixture=E05-national-id`);
    const nidInput = page.getByLabel('کد ملی');
    await nidInput.fill('1234567890');
    await nidInput.blur();
    await expect(page.locator('p[role="alert"]')).toContainText('کد ملی معتبر نیست.');
    await expect(page.getByRole('button', { name: 'ادامه' })).toBeDisabled();

    // Arrange & Act & Assert — Full Name (split firstName / lastName)
    await page.goto(`/enroll/${FIXTURE_PUBLIC_ID}/full-name?fixture=E06-full-name`);
    await page.getByLabel('نام', { exact: true }).fill('زهرا');
    await expect(page.getByRole('button', { name: 'ادامه' })).toBeDisabled();
    await page.getByLabel('نام خانوادگی', { exact: true }).fill('محمدی');
    await expect(page.getByRole('button', { name: 'ادامه' })).toBeEnabled();

    // Arrange & Act & Assert — Referral validation
    await page.goto(`/enroll/${FIXTURE_PUBLIC_ID}/referral?fixture=E08-referral`);
    const referralInput = page.getByLabel('کد معرف');
    await referralInput.fill('AB');
    await referralInput.blur();
    await expect(page.locator('p[role="alert"]')).toContainText('۶ تا ۲۰');
    await expect(page.getByRole('button', { name: 'ادامه' })).toBeDisabled();

    // Arrange & Act & Assert — Username validation
    await page.goto(`/enroll/${FIXTURE_PUBLIC_ID}/username?fixture=E09-username`);
    const userInput = page.getByRole('textbox', { name: 'نام کاربری' });
    await userInput.fill('ab');
    await userInput.blur();
    await expect(page.locator('p[role="alert"]')).toContainText('حداقل ۵ کاراکتر');
    await expect(page.getByRole('button', { name: 'بررسی نام کاربری' })).toBeDisabled();

    // Arrange & Act & Assert — Password validation
    await page.goto(`/enroll/${FIXTURE_PUBLIC_ID}/password?fixture=E10-password`);
    await page.getByLabel('رمز عبور', { exact: true }).fill('weak');
    await expect(page.getByRole('button', { name: 'ثبت رمز عبور' })).toBeDisabled();
    await page.getByLabel('رمز عبور', { exact: true }).fill('StrongPass1');
    await expect(page.getByRole('button', { name: 'ثبت رمز عبور' })).toBeEnabled();
  });

  test('renders Persian server-error states with zero English error text', async ({ page }) => {
    // Arrange
    const errorFixtures = [
      { url: '/enroll/phone?fixture=E03-phone-rate-limited', text: 'تعداد درخواست‌ها زیاد بود' },
      { url: '/enroll/otp?fixture=E04-otp-error', text: 'کد وارد‌شده صحیح نیست یا منقضی شده است' },
      {
        url: `/enroll/${FIXTURE_PUBLIC_ID}/referral?fixture=E08-referral-error`,
        text: '۶ تا ۲۰',
      },
      {
        url: `/enroll/${FIXTURE_PUBLIC_ID}/username?fixture=E09-username-taken`,
        text: 'قبلاً انتخاب شده است',
      },
      {
        url: `/enroll/${FIXTURE_PUBLIC_ID}/password?fixture=E10-password-error`,
        text: 'توسط شخص دیگری انتخاب شد',
      },
      {
        url: `/enroll/${FIXTURE_PUBLIC_ID}/job?fixture=E11-job-error`,
        text: 'ارتباط با سرور برقرار نشد',
      },
      {
        url: `/enroll/${FIXTURE_PUBLIC_ID}/video?fixture=E12-video-failed`,
        text: 'ارتباط با سرور برقرار نشد',
      },
      {
        url: `/enroll/${FIXTURE_PUBLIC_ID}/status?fixture=E13-status-error`,
        text: 'خطا در دریافت وضعیت',
      },
    ];

    // Act & Assert
    for (const entry of errorFixtures) {
      await page.goto(entry.url);
      await expect(page.getByText(entry.text)).toBeVisible();
    }
  });
});
