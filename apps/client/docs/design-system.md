# Design System — `apps/client`

CSS-first Tailwind v4 design system supporting RTL Persian (`lang="fa" dir="rtl"`) in **light** and **dark** themes via `next-themes` (`attribute="class"`, `storageKey="theme"`, `defaultTheme="system"`).

Source of truth: [globals.css](../src/app/globals.css) (verified against `design/tokens/tokens.computed.json`). Interactive preview lives in **Storybook** (`pnpm --filter @repo/client storybook`, port `6006`, using `@storybook/nextjs` / Webpack 5), with UI stories in `src/stories/` and enrollment screen stories (`E01`–`E13`) isolated in `src/features/enrollment/stories/`.

## 1. Color Tokens

| Token                      | Light              | Dark               | Role                                                |
| :------------------------- | :----------------- | :----------------- | :-------------------------------------------------- |
| `--background`             | `#ffffff`          | `#1b2028`          | Screen surface, sheet groups, dialogs               |
| `--foreground`             | `#253035`          | `#e4eaec`          | Primary text and headings                           |
| `--muted`                  | `#f2f5f6`          | `#2b3340`          | Inputs, OTP idle cells, page backdrop               |
| `--muted-foreground`       | `#718e9c`          | `#a2b5be`          | Hints, placeholders, unmet rules                    |
| `--border`                 | `#e4eaec`          | `#253035`          | Dividers, hairline borders, outline buttons         |
| `--destructive`            | `#fe3259`          | `#ff627f`          | Validation/server error text and borders            |
| `--ring`                   | `#2f7fe2`          | `#75aaeb`          | Focus ring (`ring-ring/50`, 3px)                    |
| `--color-brand-50`         | `#edf6ff`          | `#2b3340`          | Soft button fill, selected job row                  |
| `--color-brand-100`        | `#d8ebff`          | `#37424f`          | Soft hover fill, dark unchecked switch track        |
| `--color-brand-400`        | `#5ba0fa`          | `#93bcf0`          | Pending step dots                                   |
| `--color-brand-500`        | `#2f7fe2`          | `#75aaeb`          | Field border, leading icon, active OTP cell         |
| `--color-brand-600`        | `#0065cc`          | `#75aaeb`          | Links, header icons, sheet actions                  |
| `--color-brand-700`        | `#0050a9`          | `#93bcf0`          | Link hover                                          |
| `--color-brand-fill`       | `#2f7fe2`          | `#2266c9`          | Solid primary button fill                           |
| `--color-brand-fill-hover` | `#0065cc`          | `#1b56ac`          | Solid button hover                                  |
| `--color-disabled`         | `#bfccd3`          | `#4a5f6a`          | Disabled solid button fill                          |
| `--color-credit`           | `#00ab84`          | `#00bd92`          | Met password rule, done step                        |
| `--color-credit-surface`   | `#c9ede8`          | `#00392d`          | Success icon disc                                   |
| `--color-on-fill`          | `#ffffff`          | `#ffffff`          | Text/icons rendered on filled brand/danger surfaces |
| `--color-scrim`            | `rgb(0 0 0 / 0.4)` | `rgb(0 0 0 / 0.6)` | Sheet/dialog backdrop with `backdrop-blur-xs`       |

> **Known contrast note (preserved for pixel parity with reference frames):** `#ffffff` on `#2f7fe2` (`4.00:1`), `#718e9c` on `#ffffff` (`3.47:1`), `#fe3259` on `#ffffff` (`3.61:1`), and `#75aaeb` on `#ffffff` in dark mode (`2.41:1`). Evaluate raising contrast when customizing for a production brand.

## 2. Typography

- Font: **Vazirmatn** variable woff2 (`100–900`), loaded via [src/assets/fonts/index.ts](../src/assets/fonts/index.ts).
- Digits: Persian digits globally (`html { font-feature-settings: 'ss01' 1 }`). Opt out with `.latin-digits` (`font-feature-settings: 'ss01' 0`) for usernames, referrals, and status-screen usernames.

| Role                   | Class / Token                                            | Size / Weight / Line-Height |
| :--------------------- | :------------------------------------------------------- | :-------------------------- |
| Heading / Sheet Title  | `text-base font-bold leading-6`                          | 16px / 700 / 24px           |
| App Bar Title          | `text-[var(--text-app-bar)] font-semibold leading-[1.5]` | 15.2px / 600 / 22.8px       |
| Step Instruction       | `text-sm font-medium leading-5`                          | 14px / 500 / 20px           |
| Button Label           | `text-sm font-semibold leading-5`                        | 14px / 600 / 20px           |
| Input / Body           | `text-sm leading-5`                                      | 14px / 400 / 20px           |
| Inline Link            | `text-[var(--text-link)] font-medium leading-[1.5]`      | 12.8px / 500 / 19.2px       |
| Caption / Error / Rule | `text-xs leading-4`                                      | 12px / 400 / 16px           |

## 3. Layout, Spacing & Radii

- Single centered column: `--container-column: 28rem` (`448px`), `min-h-dvh`, `--shadow-column`.
- Safe-area tokens: `--spacing-safe-top`, `--spacing-safe-bottom`, `--spacing-header-top`, `--spacing-flow-bottom`, `--spacing-sheet-bottom`.
- Wheel metrics: `--spacing-wheel-item: 2.5rem` (`40px`), `--spacing-wheel-height: 12.5rem` (`200px`).
- Radii (`--radius: 0.625rem`): `rounded-md` (8px), `rounded-xl` (14px — buttons, inputs, OTP cells, list items), `rounded-2xl` (18px — sheets, dialogs, preview card), `rounded-full` (FAB, icons, switch, status discs).

## 4. Core Components (`src/components/ui/`)

| Component         | Variants / Props                                                                                              | Notes                                                         |
| :---------------- | :------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------ |
| `Button`          | `variant`: `solid \| soft \| outline \| quiet \| danger`; `size`: `lg \| md \| sm \| fab`; `block`; `asChild` | Built with `cva` + Radix `Slot`                               |
| `PrimaryButton`   | Full-width `solid lg`                                                                                         | 56px tall                                                     |
| `NextButton`      | `mark`: `arrow \| check \| send`                                                                              | 56×56 circular FAB                                            |
| `Field`           | `variant`: `default \| search`; `error`, `hint`, `icon`, `trailing`                                           | Flex-sibling layout keeps icons safe under `dir="ltr"` inputs |
| `PasswordField`   | `revealable`, `defaultRevealed`                                                                               | Includes show/hide toggle                                     |
| `PasswordRules`   | `value`                                                                                                       | 3 live rules (`case`, `length >= 8`, `digit`)                 |
| `OtpInput`        | `length=6`, `value`, `onChange`, `onComplete`, `error`, `forceActive`                                         | `dir="ltr"`, normalizes Persian/Arabic digits                 |
| `Switch`          | Radix `Switch`                                                                                                | RTL-aware thumb slide                                         |
| `ActionSheet`     | `vaul` drawer parts                                                                                           | Bottom sheet with grouped rows + detached cancel              |
| `ConfirmDialog`   | `tone`: `brand \| danger \| success \| muted`                                                                 | Radix `AlertDialog`                                           |
| `StepList`        | `items`: `active \| pending \| done`                                                                          | Vertical connector line                                       |
| `JalaliDateWheel` | `value`, `onChange`, `referenceDate?`                                                                         | Dynamic year range computed at runtime                        |
| `Icons`           | Semantic map (`back`, `next`, `nationalId`, ...)                                                              | Explicit RTL icons, never mirrored via CSS                    |

## 5. Do / Don't

- **Do** use design tokens only (`bg-muted`, `text-brand-600`, `border-destructive`).
- **Do** use logical RTL classes (`ps-`, `pe-`, `ms-`, `me-`, `start-`, `end-`, `text-start`, `text-end`).
- **Do** source all brand strings from `src/config/brand.ts` wrapped in `BrandWordmark` / `BrandText`.
- **Don't** hard-code hex colors, brand names, or physical `left`/`right` utilities in components.
- **Don't** import `next/link` or `next/navigation` outside `src/lib/navigation.tsx`.
- **Don't** show raw backend English strings in the UI — map through `src/features/enrollment/messages.ts`.
