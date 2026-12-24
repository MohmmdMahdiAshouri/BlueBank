# Login: frontend reference (from the old app)

The companion of the enrollment frames: screens `L01`–`L11` in `design/screens`, measured styles in `tokens/styles.login.computed.json`. Tokens, font and welcome poster are the same as for enrollment.

**Trust it for UI only:** layout, sizes, states and Persian copy.
**Ignore:** the Stack section and any library or file path under Components (they describe the old app, whose source is not here), and anything about how the old server behaved. The backend of this repo is the source of truth for what login can do; many screens here have no endpoint.
**Not included on purpose:** the brand wordmark and app icon (use `config/brand.ts` and mask them).

`UNSURE` marks a guess. `MISSING` marks something the old app did not have.

---

## Stack

| Item              | Value                                                                                     |
| ----------------- | ----------------------------------------------------------------------------------------- |
| Framework         | Next.js **16.3.5**, App Router, React **19.3.0**                                          |
| Language          | TypeScript **6.0.3**                                                                      |
| Styling           | Tailwind CSS **4.3.3**, CSS-first (`globals.css`). There is **no** `tailwind.config.*`    |
| PostCSS           | `@tailwindcss/postcss` 4.3.3 (`postcss.config.mjs`)                                       |
| Animation         | `tw-animate-css` 1.4.0 and one `@keyframes splash-out`. No motion library                 |
| Component library | shadcn 4.21.0, style `radix-nova`, base colour `neutral`, `rtl: true` (`components.json`) |
| Primitives        | `radix-ui` 1.6.7 (`Direction`, `Slot`), `vaul` 1.1.2 (bottom sheet)                       |
| Icons             | `lucide-react` 1.47.0                                                                     |
| Class merging     | `cn` 0.3.0                                                                                |
| Phone validation  | `@persian-tools/persian-tools` 4.0.4                                                      |
| Biometric prompt  | `@simplewebauthn/browser` 14.0.0 (browser/OS dialog, not part of the UI)                  |
| Forms             | **MISSING**: no form library. Plain `useState` and `<form onSubmit>`                      |
| Toasts            | **MISSING**                                                                               |
| i18n              | **MISSING**: Persian strings are written in the components                                |
| Package manager   | pnpm 11.8.0, Node ≥ 22.12                                                                 |

**Installed `components/ui`:** accordion, action-sheet, button, card, confirm-dialog, drawer, field, next-button, password-field, password-rules, primary-button, scrim, separator, skeleton, switch. **Login uses only** button, primary-button, next-button, field, password-field, password-rules, action-sheet and scrim. All eight are hand-written; no shadcn-generated component appears on a login screen.

---

## Design System

### Theme (light and dark)

- A `.dark` class on `<html>`, plus inline `style="color-scheme: …"`.
- Variant: `@custom-variant dark (&:is(.dark *));`
- Stored in `localStorage['blubank.theme']`: `light`, `dark` or `system` (default).
- An inline script in `<body>` (`app/layout.tsx`, `APPLY_THEME`) sets the class before first paint, so there is no flash.
- **Theme switcher on login screens: MISSING.** The picker is in the signed-in settings area.

### RTL

- `<html lang="fa" dir="rtl">` plus Radix `<Direction.DirectionProvider dir="rtl">`.
- Logical classes only (`ps-`, `pe-`, `start-`, `end-`, `text-start`). No physical `ml/mr/pl/pr/left/right` classes in the login files.
- Icons are picked for RTL, not mirrored by CSS: back = `ChevronRight`, forward = `ArrowLeft`.
- The OTP row is `dir="ltr"`. Numbers inside sentences are wrapped in `<bdi>`.

### Fonts

- **Vazirmatn** v33.003, one variable file `Vazirmatn-Variable.woff2` (weights 100–900), OFL.
- Loaded with `next/font/local` (`assets/fonts/index.ts`): `--font-vazirmatn`, `display: swap`, `preload`, fallback `Tahoma, Segoe UI, system-ui, sans-serif`, `adjustFontFallback: 'Arial'`.
- **Weights used:** 400, 500, 600, 700.
- **Persian digits** come from the font: `html { font-feature-settings: 'ss01' 1 }`. The DOM keeps ASCII digits.
- **Latin digits (`'ss01' 0`):** both login inputs, the lock password input, the lock username and the recovered username.

### Shadows and borders

| Where                       | Value                                                                           |
| --------------------------- | ------------------------------------------------------------------------------- |
| App column                  | `0 0 60px rgba(15,23,42,.06)` in both themes (only visible wider than 448px)    |
| Focus ring (buttons, links) | `0 0 0 3px` of `--ring` at 50%                                                  |
| All other login elements    | no shadow                                                                       |
| Borders                     | 1px. Card, inputs, biometric button, recovery options, welcome secondary button |

### Control heights

| Control                                             | Size                                                     |
| --------------------------------------------------- | -------------------------------------------------------- |
| Credential row input                                | 56px (card total 115px: 56 + 1px line + 56 + 2px border) |
| Single inputs (`Field`)                             | 56px                                                     |
| Primary button (`lg`)                               | 56px                                                     |
| Biometric button, recovery options, welcome buttons | 48px                                                     |
| Next FAB                                            | 56×56, round                                             |
| OTP cell                                            | 48px high, 50.3px wide at 390 (6 cells, 8px gap)         |
| Header icon button                                  | 36×36, 24px icon                                         |
| Text link button                                    | 27px (`px-2 py-1`)                                       |
| Sheet item / cancel                                 | 56px                                                     |
| Portrait (lock)                                     | 60×60                                                    |
| Success disc                                        | 64×64                                                    |

---

## Tokens

All resolved custom properties are in `tokens/tokens.computed.json`. These are the ones the login screens use:

| Token                      | Light     | Dark      | Used for                                                                    |
| -------------------------- | --------- | --------- | --------------------------------------------------------------------------- |
| `--background`             | `#ffffff` | `#1b2028` | Screen, lock overlay, sheet groups                                          |
| `--foreground`             | `#253035` | `#e4eaec` | Headings, input text                                                        |
| `--muted`                  | `#f2f5f6` | `#2b3340` | Inputs, credential card, OTP cells, notice, page behind the column          |
| `--muted-foreground`       | `#718e9c` | `#a2b5be` | Placeholders, hints, version, unmet rules; card divider at 25%              |
| `--destructive`            | `#fe3259` | `#ff627f` | Error text and borders                                                      |
| `--border`                 | `#e4eaec` | `#253035` | Biometric button border, sheet dividers                                     |
| `--ring`                   | `#2f7fe2` | `#75aaeb` | Focus ring                                                                  |
| `--color-brand-50`         | `#edf6ff` | `#2b3340` | Recovery option hover                                                       |
| `--color-brand-100`        | `#d8ebff` | `#37424f` | Lock portrait fill                                                          |
| `--color-brand-500`        | `#2f7fe2` | `#75aaeb` | Field borders, field icons, active OTP cell, focused card, wordmark (light) |
| `--color-brand-600`        | `#0065cc` | `#75aaeb` | Links, header icons, recovery options, sheet cancel                         |
| `--color-brand-700`        | `#0050a9` | `#93bcf0` | Link hover                                                                  |
| `--color-brand-fill`       | `#2f7fe2` | `#2266c9` | Solid button                                                                |
| `--color-brand-fill-hover` | `#0065cc` | `#1b56ac` | Solid button hover                                                          |
| `--color-disabled`         | `#bfccd3` | `#4a5f6a` | Disabled solid button (white text)                                          |
| `--color-credit`           | `#00ab84` | `#00bd92` | Met password rule, success icon                                             |
| `--color-credit-surface`   | `#c9ede8` | `#00392d` | Success disc                                                                |
| `--color-launch`           | `#307fe2` | `#307fe2` | Splash                                                                      |

`--primary` is **not used** on any login screen.

### Values outside the tokens (login files)

| File                                     | Value                                                            |
| ---------------------------------------- | ---------------------------------------------------------------- |
| `app/layout.tsx:30`                      | `themeColor: '#307fe2'`                                          |
| `app/layout.tsx:104`                     | `max-w-[28rem]`, `shadow-[0_0_60px_rgba(15,23,42,0.06)]`         |
| `app/login/page.tsx:26`                  | `pb-[calc(2rem+env(safe-area-inset-bottom))]`                    |
| `components/auth/app-lock.tsx`           | same column width and padding, `text-[0.8rem]`                   |
| `components/auth/login-form.tsx:232,364` | `text-[0.8rem]`                                                  |
| `components/layout/app-header.tsx`       | `grid-cols-[1fr_auto_1fr]`, `text-[0.95rem]`, safe-area `calc()` |
| `components/ui/action-sheet.tsx`         | `max-w-[28rem]`, `text-[0.95rem]`                                |
| `components/ui/scrim.ts`                 | `bg-black/40`, `dark:bg-black/60`                                |
| `components/ui/button.tsx`               | `text-white`                                                     |
| `components/layout/splash-screen.tsx`    | `rounded-[1.375rem]`                                             |
| `app/welcome/page.tsx`                   | `bg-white`, `border-white/70`, `from-black/55`, `ring-white/60`  |

### Radii

`--radius: 0.625rem` (10px). `rounded-md` 8px (link buttons), `rounded-xl` **14px** (buttons, inputs, OTP cells, notice, options), `rounded-2xl` **18px** (credential card, sheet groups), splash logo 22px, `rounded-full` (FAB, icon buttons, portrait, disc).

### Spacing (4px grid)

| Use                            | Value                                                    |
| ------------------------------ | -------------------------------------------------------- |
| Login page side padding        | **24px** (`px-6`)                                        |
| Recovery and lock side padding | **20px** (`px-5`)                                        |
| Bottom padding                 | Login and lock 32px; recovery 20px; all plus safe area   |
| Header                         | 64px: 12px top (plus safe area), 16px bottom, 16px sides |
| Wordmark                       | `mt-12` 48px, `mb-16` 64px                               |
| Login form blocks              | `gap-6` 24px                                             |
| Field → error                  | 8px                                                      |
| Recovery options               | 12px apart                                               |
| OTP cells                      | 8px apart                                                |

---

## Typography

Family `vazirmatn` everywhere.

| Role                                           | Size / weight / line height   | Examples                                    |
| ---------------------------------------------- | ----------------------------- | ------------------------------------------- |
| Header title                                   | 15.2 / 600 / 22.8             | «فراموشی رمز عبور»                          |
| Step heading                                   | 14 / 500 / 20                 | recovery `h2`                               |
| Instruction, input, placeholder                | 14 / 400 / 20                 | login inputs                                |
| Button label                                   | 14 / 600 / 20                 | «ورود به بلو»                               |
| Error on OTP and lock screens                  | 14 / 400 / 20                 | centered                                    |
| Link button                                    | 12.8 / 500 / 19.2             | «نمی‌توانید وارد شوید؟», «بازگشت», sign out |
| Caption                                        | 12 / 400 / 16                 | field errors, notice, hints, rules, version |
| OTP digit, recovered username, success message | 16 / 600 / 24                 | username also `tracking-wide`               |
| Lock username                                  | 14 / 700 / 20                 |                                             |
| Sheet title / description                      | 16 / 700 / 24 · 14 / 400 / 20 |                                             |
| Sheet item / cancel                            | 15.2 / 400 · 600              |                                             |

---

## Components

| Component (file in `components/`) | Props                                                                      | Variants                                                  | Visual states                                          | Interactions                                            | Libraries         |
| --------------------------------- | -------------------------------------------------------------------------- | --------------------------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------- | ----------------- |
| `auth/login-form.tsx`             | none                                                                       | credentials step, OTP step                                | idle, focus, filled, loading, error, notice, biometric | submit, biometric, back                                 | cn, lucide        |
| `auth/recovery-flow.tsx`          | `kind: 'username' \| 'password'`                                           | two endings                                               | phone, code, username, reset, done                     | step back, auto-advance                                 | next/navigation   |
| `auth/app-lock.tsx`               | `children`                                                                 | none                                                      | hidden, locked, loading, error                         | idle timer, unlock, sign out                            | cn                |
| `auth/otp-input.tsx`              | `value, onChange, onComplete?, label`                                      | 6 cells                                                   | empty, partial, full, active cell                      | autofocus, paste, SMS autofill, Persian digits accepted | cn                |
| `auth/blu-wordmark.tsx`           | `className`                                                                | none                                                      | `currentColor`                                         | none                                                    | inline SVG        |
| `settings/phone-form.tsx`         | `instruction?`, `onComplete` or `successMessage`                           | none                                                      | see SingleFieldForm                                    | submit                                                  | persian-tools     |
| `settings/single-field-form.tsx`  | `instruction, label, placeholder, icon, maxLength, isValid, error, submit` | `submit: round \| wide`                                   | silent until blur, error, disabled                     | digits only                                             | Field, NextButton |
| `layout/app-header.tsx`           | `title, subtitle, center, back, backMark, start, actions, tone, className` | `tone: brand \| inverse`; back or close                   | hover, focus                                           | history-aware back; support button always shown         | lucide            |
| `layout/confirmation-panel.tsx`   | `message`                                                                  | none                                                      | static                                                 | none                                                    | lucide            |
| `layout/splash-screen.tsx`        | none                                                                       | none                                                      | visible, fading, gone                                  | none                                                    | next/image        |
| `layout/history-tracker.tsx`      | none                                                                       | none                                                      | renders nothing                                        | counts navigations so back knows if history exists      | next/navigation   |
| `account/portrait.tsx`            | `className, tone`                                                          | `soft` (lock), `solid`                                    | static                                                 | none                                                    | lucide            |
| `support/support-button.tsx`      | `className, children`                                                      | none                                                      | closed, open, item hover                               | opens sheet: FAQ, chat, call                            | ActionSheet       |
| `ui/button.tsx`                   | `variant, size, block, asChild` + button props                             | `solid, soft, outline, quiet, danger` × `lg, md, sm, fab` | default, hover, focus-visible, disabled                | none                                                    | radix Slot        |
| `ui/primary-button.tsx`           | `children, disabled, onClick, type`                                        | full-width `solid lg`                                     | as Button                                              | none                                                    | Button            |
| `ui/next-button.tsx`              | `disabled, label, mark`                                                    | arrow or check                                            | as Button                                              | submits form                                            | Button            |
| `ui/field.tsx`                    | `label, hideLabel, error, hint, children(control)`                         | none                                                      | default, error                                         | wires label and error to the input                      | n/a               |
| `ui/password-field.tsx`           | `label, value, onChange, error, onBlur, revealable`                        | with or without reveal                                    | default, error                                         | reveal toggle (**not enabled in login**)                | Field, lucide     |
| `ui/password-rules.tsx`           | `value`                                                                    | none                                                      | rule unmet, met                                        | live                                                    | lucide            |
| `ui/action-sheet.tsx`             | Radix/vaul-style parts                                                     | Content, Group, Header, Item, Cancel                      | open, closed, item hover, disabled item                | drag to dismiss, tap scrim                              | vaul              |
| `ui/scrim.ts`                     | class string                                                               | none                                                      | fade in/out                                            | none                                                    | tw-animate-css    |

**Responsive behaviour of all components:** fluid width inside the 448px column. None has breakpoints.

**Do not exist in login:** checkbox, select/picker, toast, alert dialog or modal, spinner.

---

## Screens

**Order**

```
L11 splash (once per tab session, over whatever opens first)
  ├─ device that never signed in → L10 welcome ─ «حساب بلو دارم» → L01
  └─ device that has signed in   → L01
L01 login ──(trusted device)──────────────→ home
L01 login ──(code needed)──→ L02 OTP ─────→ home
L01 ─ «نمی‌توانید وارد شوید؟» → L03 → L04 → L05 ┬→ L06 username → L01
                                               └→ L07 new password → L08 → L01
any signed-in screen ── idle ──→ L09 lock ──→ same screen, or L01
```

### L01: Login

- **Route:** `/login`. **Title:** «ورود · بلوبانک». **Purpose:** username and password.
- **Layout (top → bottom, y at 390×844):** support button (36px, at x 40, left side) · wordmark 100×62 centered at y 112 · card at x 24, y 238, 342×115 · button y 377 · biometric y 457 (when available) · recovery link y 529 · version at y 796.
- **Components:** AppHeader (no title, no back), BluWordmark, two `Field`s merged into one card with an inset divider, PrimaryButton, optional biometric button, link.
- **Texts:** placeholders «نام کاربری», «رمز عبور»; button «ورود به بلو»; «ورود با اثر انگشت یا چهره»; «نمی‌توانید وارد شوید؟»; «Version 3.10.1»; hidden `h1` «ورود به بلو».
- **Inputs:** transparent inside the card, right-aligned, Latin digits, `autocomplete` `username` / `current-password`, `enterKeyHint` `next` / `go`. Password is masked. **Reveal toggle: MISSING.**
- **Validation:** button enabled when trimmed username and password are both non-empty. No format rules.
- **Card states:** idle transparent border · `focus-within` brand-500 border · error destructive border, which wins over focus. Typing clears the error.
- **Loading:** button becomes disabled (grey). No spinner.
- **Biometric:** shown only if the device has a platform authenticator. While pending, 50% opacity. A dismissed or failed prompt shows **nothing**.
- **Navigation:** success → home; code needed → L02 (same route); link → L03.
- **States captured:** default, focus ×2, username-only, filled, hover (submit, link), keyboard focus, loading, errors ×8, notices ×3, biometric ×3, support sheet ×2, returned-from-OTP, desktop, 320px, keyboard-open.

**Messages** (the card turns red for errors):

| Scenario (file suffix)                             | Text                                                                               |
| -------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `error` (wrong credentials)                        | نام کاربری یا رمز عبور اشتباه است.                                                 |
| `error-account-blocked`                            | حساب شما مسدود شده است. برای رفع مسدودی با پشتیبانی بلو (۰۲۱۹۱۰۰۰۰۰۰) تماس بگیرید. |
| `error-account-closed`                             | این حساب بسته شده است. برای استفاده دوباره، باید حساب جدیدی باز کنید.              |
| `error-too-many-attempts`                          | تعداد تلاش‌ها زیاد بود. کمی بعد دوباره امتحان کنید.                                |
| `error-code-requested-too-often`                   | کد تأیید بیش از حد درخواست شد. چند دقیقه دیگر دوباره تلاش کنید.                    |
| `error-device-not-recognized`                      | این دستگاه شناسایی نشد. با نام کاربری و رمز عبور وارد شوید.                        |
| `error-network`                                    | ارتباط برقرار نشد. اتصال خود را بررسی کنید.                                        |
| `error-untranslated` (any other failure)           | the server's own text, unchanged (mocked here as `Internal server error`)          |
| `notice-session-expired` (grey box above the card) | نشست شما پایان یافت. دوباره وارد شوید.                                             |
| `notice-signed-out-for-security`                   | به‌دلیل مسائل امنیتی از حساب شما خارج شدیم. دوباره وارد شوید.                      |
| `notice-account-blocked`                           | the blocked-account sentence                                                       |

The notice hides while an error is showing and does not return after a reload.

### L02: Login OTP

- **Route:** `/login` (a state of L01's form).
- **Layout:** header and wordmark as L01 · instruction y 238 · 6 cells y 282 · (error) · button y 354 · «بازگشت» y 434 · version.
- **Texts:** «کد تأیید به شمارهٔ {masked number} پیامک شد.» · «تأیید و ورود» · «بازگشت».
- **Input:** one invisible field over 6 cells, autofocused, numeric, `one-time-code`. Active cell has a brand-500 border and no fill.
- **Validation:** 6 digits. The sixth digit **submits automatically**.
- **States:** empty, partial, loading, wrong code «کد وارد‌شده درست نیست.», too many attempts, network. On error the cells are cleared and the message sits between the cells and the button (centered, 14px).
- **Navigation:** success → home. «بازگشت» → L01 with the username kept and the password cleared.
- **Resend code / countdown: MISSING.**

### L03: Recovery menu

- **Route:** `/login/recover`. **Title:** «نمی‌توانید وارد شوید؟».
- **Layout:** header 64px (back chevron on the right at x 338, title centered, support on the left) · «یکی از گزینه های زیر را انتخاب کنید» · two 350×48 outlined links at y 96 and 156.
- **Options:** ContactRound «فراموشی نام کاربری» → `/login/recover/username`; KeyRound «فراموشی رمز عبور» → `/login/recover/password`. Each ends with `ArrowLeft`.
- **States:** default, hover (brand-50 fill), keyboard focus ring.

### L04: Recovery, phone number

- **Route:** `/login/recover/{username|password}`. Title differs by route.
- **Layout:** header · «شماره تلفن همراه خود را وارد کنید» · input y 96 (Smartphone icon on the right) · bottom row at y 768: round Next (left), note «در ادامه کد تایید برای شما ارسال می‌شود» (right).
- **Placeholder:** «مانند: 0912 345 6789».
- **Validation:** digits only (Persian digits converted), max 11, `isPhoneNumberValid`. Error «شماره تلفن همراه معتبر نیست.» appears after blur. Next is disabled while invalid.
- **Navigation:** Next → L05. Back → L03.

### L05: Recovery, code

- **Texts:** «کد تایید ارسال شده به {phone} را وارد کنید»; FAB label «تایید کد».
- **Behaviour:** 6 cells; advances 250ms after the sixth digit. **Any 6 digits are accepted**; there is no error state. Back → L04.

### L06: Recovered username

- **Layout:** «نام کاربری شما این است» · 56px grey box with the username (LTR, Latin digits) · «آن را یادداشت کنید و با رمز عبور خود وارد شوید.» · full-width «ورود به بلو» at y 768.
- The value is **made up in the frontend** (`blu` + last 6 digits of the phone).
- Button and header back both → L01.

### L07: New password

- **Layout:** «رمز عبور جدید خود را وارد کنید» · inputs at y 96 and 164 (KeyRound icon) · 3 rules · «تایید و ذخیره» at y 768.
- **Placeholders:** «رمز عبور جدید», «تکرار رمز عبور جدید».
- **Rules:** «شامل حروف کوچک و بزرگ انگلیسی», «شامل حداقل 8 کاراکتر», «شامل عدد».
- **Validation:** all rules met, repeat non-empty and equal. «رمز و تکرار آن یکسان نیستند.» appears after the repeat field loses focus.
- **Reveal toggle: MISSING.**

### L08: Password changed

- Green check disc, «رمز عبور شما تغییر کرد», full-width «ورود به بلو». The header back also goes to L01. Nothing is saved anywhere.

### L09: Idle lock

- **Route:** none; an overlay above any signed-in screen. The app underneath is `inert`.
- **Trigger:** 60s without `pointerdown`, `keydown`, `wheel`, `touchstart` or `scroll`; also on returning to the tab after 60s.
- **Layout:** header with 64px-wide wordmark in the center and support on the left · 60px portrait at y 164 · username y 224 · password at x 20, y 300 (autofocused) · button y 380 · «خروج از حساب کاربری» at the bottom.
- **Texts:** hidden `h1` «بلو قفل است»; placeholder «رمز عبور»; «ورود به بلو».
- **States:** focused, unfocused, filled, loading, wrong password «رمز عبور اشتباه است. N تلاش دیگر باقی مانده.» or «رمز عبور اشتباه است.», network, no remembered username, sign-out hover.
- **Behaviour:** success removes the overlay with the page intact. A wrong password clears the field. If the session is over, or after 30 minutes locked, it goes to L01 with the session-expired notice. Sign out has **no confirmation**.
- **Biometric:** the OS prompt opens automatically if available. **No button for it on this screen.**
- **Closing the app is not a lock:** the next launch opens L01.

### L10: Welcome

- **Route:** `/welcome`. Full-screen looping muted video with a bottom gradient (`from-black/55`).
- **Buttons (48px, side by side, y 772):** «باز کردن حساب» (white fill, right) → account opening; «حساب بلو دارم» (white outline, left) → L01.

### L11: Splash

- Solid `#307fe2`, 96px app icon (radius 22px) centered. Holds 520ms, fades 320ms. Once per tab session; hidden under `prefers-reduced-motion`.

---

## Interactions

| Interaction    | Behaviour                                                                                                                                                             |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hover          | Solid button → `brand-fill-hover`; recovery option → `brand-50`; link → `brand-700`; sheet item → `muted`. Tailwind v4 applies `hover:` only on hover-capable devices |
| Focus          | 3px ring on buttons and links; inputs change border colour, with no ring                                                                                              |
| Disabled       | Solid button grey with white text, `cursor: not-allowed`; other variants 50% opacity                                                                                  |
| Cursor         | Enabled buttons keep the default arrow (Tailwind v4); links show pointer                                                                                              |
| Transitions    | `transition-colors`, 150ms `cubic-bezier(.4,0,.2,1)`                                                                                                                  |
| Submit         | Enter submits each form. Buttons are locked while a request is pending                                                                                                |
| Error clearing | Login and lock clear the error on typing; OTP clears it on the next digit                                                                                             |
| Bottom sheet   | Slides up (vaul), scrim 40% black (dark 60%) with 4px blur; closes on «انصراف», scrim tap or drag                                                                     |
| Back           | Browser history if there is any, otherwise a fixed fallback route                                                                                                     |
| Keyboard       | `interactiveWidget: 'resizes-content'`: the layout shrinks above the keyboard                                                                                         |

---

## Responsive Behavior

- **No breakpoints** (`sm:`, `md:`, `lg:` never appear in login files).
- One column, `max-w-[28rem]` (448px), centered, `min-h-dvh`. Wider screens show `--muted` around it (`L01-login-desktop`).
- At 320px everything stacks the same, narrower (`L01-login-small-320x568`).
- Short viewports scroll; the version line drops below the fold (`L01-login-keyboard-open-390x480`).
- Safe areas are added with `env(safe-area-inset-*)`.
- Viewport: `width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover`. `maximum-scale=1` blocks zoom on some browsers.
- Full-page screenshots: none taken, because each screen fits 390×844.

---

## Assets

| Old icon                                                  | In `design/assets/icons/`                                 |
| --------------------------------------------------------- | --------------------------------------------------------- |
| chevron-right (back)                                      | `back.svg`                                                |
| arrow-left (next)                                         | `next.svg`                                                |
| circle-question-mark                                      | `help.svg`                                                |
| key-round                                                 | `password-key.svg`                                        |
| smartphone                                                | `phone.svg`                                               |
| user-round (lock portrait, drawn at stroke 1.5)           | `person.svg`                                              |
| circle-check                                              | `rule-met.svg`                                            |
| message-circle-question-mark, messages-square, phone-call | `support-faq.svg`, `support-chat.svg`, `support-call.svg` |
| fingerprint                                               | `biometric.svg`                                           |
| contact-round                                             | `forgot-username.svg`                                     |

---

## Missing Items

### MISSING from the app

- Password reveal toggle on any login screen.
- OTP resend button and countdown.
- Loading spinner or progress indicator.
- Success screen after signing in (it redirects at once).
- Toasts, checkbox ("remember me"), select/picker, modal dialogs.
- Theme switcher and language switcher on login screens.
- Error state on the recovery code step.
- Visible feedback when biometric sign-in fails.
- Component showcase or style guide page.
- Vector or dark version of the app icon.

### UNSURE

- Whether the L10 screenshot shows the poster or the first video frame.
- How vaul's drag-to-dismiss feels on a device (not captured; screenshots are still).
- The splash is captured with its animation switched off, so it shows the holding frame only.

### Not captured

| State                        | Why                                                         |
| ---------------------------- | ----------------------------------------------------------- |
| Home after sign-in           | Outside the login flow                                      |
| OS biometric dialog          | Drawn by the operating system, not the page                 |
| Splash fade mid-way          | Animations are disabled for screenshots                     |
| Lock → 30-minute timeout     | Ends on the same view as `L01-login-notice-session-expired` |
| Sign-out confirmation dialog | It belongs to Settings, not the login flow                  |

### Things to decide before copying

1. **Recovery is a front-end mock.** Any code passes, the username is invented and the new password is not saved.
2. **Unmapped errors show the server's text**, which may be English.
3. **Contrast in dark:** the welcome «باز کردن حساب» text is `#75aaeb` on white (**2.41:1**).
4. **Faint borders:** the biometric button border is **1.21:1** on the dark page and 1.22:1 on the light one.
5. **Contrast in light:** white on the solid button is **4.00:1**, muted text **3.47:1**, error text **3.61:1** (all below 4.5:1 for small text).
