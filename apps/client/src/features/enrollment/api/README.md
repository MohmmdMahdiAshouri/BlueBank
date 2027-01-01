# Enrollment API Layer

All network calls in the enrollment flow go strictly through shared helpers in `src/lib/api/` (`apiClient`, `apiUploader`, `ApiError`) and typed feature modules here:

- `endpoints.ts` — one typed function per `apps/core-banking` route (`/api/v1/enrollments/*`), using types from `@repo/contracts`.
- `query-keys.ts` — TanStack Query key factory (`enrollmentKeys`).
- `mappers.ts` — pure converters between UI Jalali dates (`YYYY/MM/DD`) and backend Gregorian ISO dates (`YYYY-MM-DD`).
- `hooks.ts` — TanStack Query hooks consumed by screens (screens never call `fetch` or `endpoints.ts` directly).

## Error Handling

- Every failure is normalized to `ApiError` (`code`, `status`, `requestId`, `details`, raw message in `cause`).
- Screens never display raw server text; codes map to Persian copy in `src/lib/api/messages.ts` and `../messages.ts`.
- Session-lost (`ENROLLMENT_NOT_FOUND`, `ENROLLMENT_EXPIRED`) and step-conflict (`ENROLLMENT_STEP_NOT_ALLOWED`, `ENROLLMENT_CHANGED`, `ENROLLMENT_LOCKED`) errors are handled centrally via `EnrollmentErrorHandler` registered in `app-providers.tsx`.
- Field-level errors (`INVALID_OR_EXPIRED_OTP`, `NATIONAL_CODE_TAKEN`, `USERNAME_TAKEN`, `INVALID_OCCUPATION`) stay inline on the current screen.

## Authentication Status

Token/session handling (`Authorization: Bearer`, cookies, `401 ENROLLMENT_TOKEN_INVALID`) is intentionally deferred until the Auth module is implemented (see `ADR 0018`).
