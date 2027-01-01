# apps/client — Frontend Architecture Rules

This app (`@repo/client`) is a **strictly Client-Side Rendered (CSR)** Persian RTL enrollment teaching template designed to be **portable to plain React** (with zero Next.js server lock-in).

## Stack & Folder Map

- **Stack:** Next.js 16 (App Router, CSR-only), React 19, TypeScript 6, Tailwind CSS 4 (`globals.css`), `radix-ui`, `vaul`, `lucide-react`, `cva`, `next-themes`, `zod` 4, `react-hook-form`, `@persian-tools/persian-tools`, `@tanstack/react-query`, `zustand`, `node:test`, `@playwright/test`, `storybook` + `@storybook/nextjs` (Webpack 5).
- **Folders:**
  - `src/app/` — thin route wrappers (`/` + `/enroll/*` + `/enroll/[publicId]/*`) and `globals.css`.
  - `.storybook/` — Storybook config (Webpack 5, RTL Persian wrapper, light/dark toolbar switcher).
  - `src/stories/` — Storybook stories for design tokens, typography, icons, and all UI primitives.
  - `src/assets/fonts/` — isolated `Vazirmatn` variable font adapter.
  - `src/config/brand.ts` — neutral brand config backed by `src/env.ts`.
  - `src/lib/` — `cn`, `digits`, `jalali`, `navigation` (single router adapter), `video-capture-config`, `api/` (shared `fetch`/`XHR` client, `ApiError`, central error handler registry, Persian shared messages).
  - `src/components/` — `ui/` (`cva` primitives), `brand/`, `layout/`, `providers/`.
  - `src/features/enrollment/` — `api/` (`@repo/contracts`-typed `endpoints.ts`, `query-keys.ts`, `mappers.ts`, `hooks.ts`), `schemas/` (Zod + `node:test`), `store/` (`zustand` `sessionStorage`), `steps.ts` (server-driven step ↔ route mapping + `steps.test.ts`), `messages.ts`, `dev/fixtures.ts` (design-only `?fixture=` UI states), `components/`, `stories/` (all `E01`–`E13` enrollment stories kept separate from `components/`).
  - `e2e/` — Playwright tests (`mobile-light`, `mobile-dark`) against the real backend (OTP read from backend `development` debug logs) plus `page.route` synthetic failures.
  - `docs/design-system.md` — tokens, typography, spacing, radii, component variants, contrast notes.

## Mandatory Architecture Constraints

1. **CSR-Only (No SSR / No SSG Data / No Server Features)**
   - Do **not** use Next.js Cache Components (`cacheComponents: true` or `'use cache'`).
   - Do **not** use Server Actions (`'use server'`), `next/server`, `cookies()`, `headers()`, Route Handlers, or server-side data fetching.
   - All UI, providers, state, forms, data hooks, and feature components must be `'use client'`.
   - Files under `src/app/**/page.tsx` must stay ultra-thin wrappers that render a `'use client'` feature component (plus static `metadata`/`viewport` only in `src/app/layout.tsx`).

2. **Portable React Boundary (Future Next.js Exit)**
   - Never import `next/link` or `next/navigation` directly inside `src/components/` or `src/features/`. Import navigation helpers exclusively from `@/lib/navigation` so swapping routers later (e.g., React Router or TanStack Router) is a single-file change.
   - Never rely on the Next.js Image Optimization server (`images.unoptimized: true` is enforced in `next.config.mjs`). Prefer standard `<img>` for static local assets where portability matters.
   - Isolate font loading in `src/assets/fonts/index.ts` so migrating from `next/font/local` to a plain CSS `@font-face` rule requires editing one file.
   - Keep business logic, validation schemas, stores, and API services pure TypeScript with zero Next.js imports.

3. **Tooling & Testing Policy (No Vite / No Vitest)**
   - **Never** install `vite` or `vitest` in `apps/client` (those are reserved for `apps/panel`).
   - Unit tests use Node.js built-in `node:test` and `node:assert/strict` (`pnpm --filter @repo/client test`).
   - End-to-end tests and visual checks use `@playwright/test` (`pnpm --filter @repo/client test:e2e`).

4. **Design System & Guardrails**
   - Do **not** reference removed legacy app source files; the template owns all code inside `apps/client/src/`.
   - Never read or modify `apps/core-banking/**` or `apps/backend/**`.
   - Tokens only (`src/app/globals.css`), `cva` variants for UI primitives, logical RTL Tailwind classes (`ps-`, `pe-`, `ms-`, `me-`, `start-`, `end-`, `text-start`, `text-end`), no physical `left`/`right` utilities.
   - All brand strings come strictly from `src/config/brand.ts` (backed by `src/env.ts`). Wrap wordmarks with `data-brand-wordmark` and inline brand names with `<span data-brand-text>`.
   - All API calls go through `EnrollmentService` (`src/features/enrollment/api/`); every screen state has a fixture in `dev/fixtures.ts`.
   - Never read `process.env` directly outside `src/env.ts`.
   - All tests follow the **AAA (Arrange, Act, Assert)** pattern; all functions follow **Guard Clauses & Happy Path Last**.

## How to Preview & Measure

```bash
pnpm --filter @repo/client storybook       # component catalog on http://localhost:6006
pnpm --filter @repo/client build-storybook # static Storybook build (storybook-static/)
NEXT_PUBLIC_FIXTURES=1 pnpm --filter @repo/client build
NEXT_PUBLIC_FIXTURES=1 pnpm --filter @repo/client start
pnpm design:score                          # writes .design-diff/SCOREBOARD.md
```

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
