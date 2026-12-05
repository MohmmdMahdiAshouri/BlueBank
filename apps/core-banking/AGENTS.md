# Core-Banking Agent Guidelines (`apps/core-banking`)

In addition to the repository-wide rules in the root `AGENTS.md`, all work inside `apps/core-banking` must strictly adhere to the following service-specific guidelines:

## Error Messages Policy (Persian & Inline at Throw Sites)

- **Mandatory Persian Error Messages**: All client-facing, domain, and validation error messages raised in `apps/core-banking` (including `AppException`, `HttpException`, and Zod schema validation messages) **must** be written in **Persian (Farsi)**.
- **No Top-of-File Error Constants**: Do **not** pre-define or hardcode error messages as constants/variables at the top of files. Write the Persian error message directly inline at the `throw` site (or directly at the validation rule where the error is raised).

  Example:

  ```ts
  throw new AppException(
    'INVALID_OR_EXPIRED_OTP',
    HttpStatus.UNPROCESSABLE_ENTITY,
    'کد وارد شده صحیح نیست یا منقضی شده است',
  );
  ```
