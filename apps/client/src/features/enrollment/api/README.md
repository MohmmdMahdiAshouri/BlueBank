# Enrollment Service Contract

All network calls in the enrollment flow go strictly through `EnrollmentService` (`./enrollment-service.ts`) wrapped by TanStack Query hooks (`./hooks.ts`).

## Switching Implementations

Set `NEXT_PUBLIC_ENROLLMENT_SERVICE` in `apps/client/.env.local` (or `.env`):

- `mock` _(default)_ — uses `MockEnrollmentService` with deterministic test data and simulated latency.
- `http` — uses `HttpEnrollmentService` (currently a stub where students plug in their real backend).

## Test Data (Mock Mode)

| Field       | Value           | Behaviour                                                   |
| :---------- | :-------------- | :---------------------------------------------------------- |
| Phone       | `09123456789`   | Default valid mobile number                                 |
| OTP         | `123456`        | Accepted; any other 6-digit code throws `InvalidCode`       |
| National ID | `1234567891`    | Valid; `0012345679` throws `NationalIdTaken`                |
| Referral    | `BLU7Q2`        | Accepted; `NOPE99` throws `ReferralUnknown`                 |
| Username    | `zahra_m`       | Taken (`available: false` / throws `UsernameTaken` on save) |
| Video       | ≤ 10 MB, ≤ 20 s | Larger blobs throw `VideoTooLarge`                          |

## Error Contract (`EnrollmentError`)

Every failure must be thrown as `new EnrollmentError(code, { retryAfterSeconds? })` with one of:

`InvalidCode` · `RateLimited` · `UsernameTaken` · `ReferralUnknown` · `NationalIdTaken` · `VideoTooLarge` · `Locked` · `Network` · `Timeout` · `Unknown`

UI screens never display raw backend messages — they always pass errors through `getEnrollmentErrorMessage(error)` in `../messages.ts`.
