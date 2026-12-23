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

## MikroORM EntityManager & Request Context Policy

- **No Mutable Request/Entity State on Singleton Services**: Never store user data, loaded entities, or forked `EntityManager` instances on class properties (`this.*`) of singleton NestJS services/providers. Keep all per-request data and entity references strictly within local method scope so concurrent requests never leak state.
- **Explicit Context Outside HTTP Requests**: `MikroOrmMiddleware` (`RequestContext`) only wraps HTTP requests. In non-HTTP execution paths (cron jobs, queue workers, background tasks, or CLI scripts), never use the global `EntityManager` directly; always create an isolated context via `em.fork()` or `@CreateRequestContext()` (and keep `allowGlobalContext: false`).

## Database

- Every entity extends BaseEntity: id (bigserial), createdAt, updatedAt, createdBy, updatedBy.
  - Never redefine these fields.
  - Never set them by hand; MikroORM fills them via onCreate/onUpdate.
- createdBy/updatedBy are plain nullable bigint, with no foreign key. null means system or anonymous.
- All dates are UTC, stored in timestamptz. Convert to (Tehran/Iran) time only when displaying and in query.
- Every migration has a working down(). Never edit a migration that has already been applied; add a new one.

## Module Structure: Single Controller Policy

- **Exactly One Controller per Module**: No NestJS module under `src/modules/` may define more than one controller. If a module grows to need a second distinct controller boundary, split it into a separate feature module instead.
- **No `controllers/` Subfolder**: Because each module has at most one controller, place `<module>.controller.ts` directly in the module root (e.g., `src/modules/enrollments/enrollments.controller.ts`) instead of creating a `controllers/` subdirectory.
