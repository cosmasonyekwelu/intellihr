# IntelliHR Security Architecture

## Authentication & Session Lifecycle
- **JWT Claims**: Signed tokens contain `userId`, `companyId`, `role` (`hr` | `employee`), optional `employeeId`, and `tokenVersion`.
- **Active-User & Token Revocation (`backend/src/middleware/auth.ts`)**: `authenticateJWT` loads the user by `{ _id: userId, companyId }`, checks `user.isActive`, and verifies `payload.tokenVersion === user.tokenVersion`. Password changes, password resets, deactivations, terminations, approved resignations, and indefinite suspensions increment `tokenVersion`, immediately invalidating previously issued tokens (`401`).
- **Dynamic Suspension Semantics**: Bounded suspensions (`startDate <= now <= endDate`) are evaluated dynamically in `authenticateJWT` and `AuthController.login` (returning `403 { message: 'Account is currently suspended' }`). Once `endDate` passes, the employee regains access automatically without manual DB intervention. Indefinite suspensions deactivate `User.isActive` until HR calls `POST /api/employees/:id/reactivate`.

## Password Rule Source of Truth
Both frontend and backend enforce the exact same password policy:
- Minimum 8 characters
- At least one uppercase letter (`A-Z`)
- At least one lowercase letter (`a-z`)
- At least one digit (`0-9`)

- **Backend**: `passwordIsStrong()` in `AuthController`, `EmployeeController`, and `ProfileController`.
- **Frontend**: `PASSWORD_REGEX` / `validatePassword()` in `frontend/src/lib/password.ts`.

## Multi-Tenancy & Access Control
- Every tenant-owned collection is indexed and filtered by `companyId` taken strictly from `req.user.companyId`.
- There is no global `admin` role—only `hr` and `employee`.
- Cross-tenant resource lookups return `404` (not `403`) on sensitive endpoints (e.g., `/api/payroll/:id/payslip`, `/api/employees/:id/photo`) to prevent ID enumeration.
- `EmployeeController.updateEmployee` enforces an explicit allowlist of editable fields and rejects unknown fields with `400`.

## File Uploads & StorageService Abstraction
- Static `/payslips` and `/uploads` mounts have been removed. Payslips and employee photos are streamed exclusively through authenticated, tenant-scoped endpoints (`GET /api/payroll/:id/payslip`, `GET /api/employees/:id/photo`).
- `backend/src/middleware/upload.ts` allows only `image/jpeg`, `image/png`, and `image/webp` (rejecting `image/svg+xml` with `400`) and derives stored extensions from the validated MIME type rather than `originalname`.
- `backend/src/services/storageService.ts` provides a `StorageService` interface (`LocalDiskStorage` for local development and `S3StorageStub` controlled by `STORAGE_DRIVER=local|s3`) for production object storage.

## HTTP Hardening & XSS Protection
- `helmet()` security headers, `express-rate-limit` (10 req / 15m on `/api/auth/*`, 20 req / 15m on `/api/employees/invite*`, 300 req / 15m global fallback), and a global JSON error handler are registered in `backend/src/app.ts`.
- Employee search escapes regex metacharacters (`escapeRegex`) and caps query length at 100 characters to prevent ReDoS.
- `frontend/src/components/AIWidget.tsx` renders user messages as plain text and assistant Markdown via `react-markdown` + `rehype-sanitize` (zero `dangerouslySetInnerHTML`).

## n8n Webhook Authentication
- `N8nWebhookService` sends `X-Webhook-Secret: <N8N_WEBHOOK_SECRET>` in the HTTP header (and `body.secret` for backward compatibility).
- Every template in `n8n/*.json` validates `$json.headers['x-webhook-secret']` in an `IF` node right after the Webhook trigger and responds `401` on mismatch.
