# IntelliHR API Endpoints Summary

> For full request/response schemas, see [docs/API_REFERENCE.md](API_REFERENCE.md). This document highlights all endpoints including additions from the security and functional hardening passes.

## Authentication (`/api/auth`)
- `POST /api/auth/signup` — Create company (`settings`: `timezone`, `currency`, `locale`, `highPerformerBonus`, `slackChannel`) + HR user. Rate-limited (10/15m).
- `POST /api/auth/login` — Returns JWT (`userId`, `companyId`, `role`, `employeeId`, `tokenVersion`). Returns `403` for inactive or actively suspended accounts. Rate-limited (10/15m).
- `POST /api/auth/forgot-password` — Sends reset token via n8n webhook. Rate-limited (10/15m).
- `POST /api/auth/reset-password` — Resets password and increments `tokenVersion`. Rate-limited (10/15m).
- `POST /api/auth/change-password` — Authenticated password change (increments `tokenVersion`).
- `GET /api/auth/me` — Returns `{ user, company }` including `company.settings.currency` and `company.settings.locale`.

## Employees (`/api/employees`)
- `POST /api/employees/invite` (HR) — Invite employee. Rate-limited (20/15m).
- `GET /api/employees/invite/verify?token=...` (Public) — Verify invite token. Rate-limited (20/15m).
- `POST /api/employees/register` (Public) — Activate invited employee.
- `GET /api/employees` (HR / Employee own) — Supports `search` (regex-escaped, max 100 chars), `department`, `status`, clamped `page >= 1`, `limit` in `[1, 100]`.
- `GET /api/employees/departments` (HR / Employee) — Returns distinct sorted department names for the company.
- `GET /api/employees/:id` (HR / Employee own)
- `GET /api/employees/:id/photo` (HR / Employee own) — Authenticated, tenant-scoped employee photo stream (`404` cross-tenant).
- `POST /api/employees` (HR) — Create employee with validated JPEG/PNG/WebP photo upload; triggers Slack alert with tenant `slackChannel`.
- `PUT /api/employees/:id` (HR) — Explicit editable-field allowlist (`400` on disallowed fields like `role`).
- `DELETE /api/employees/:id` (HR) — Soft-deactivate employee & revoke user JWTs.
- `POST /api/employees/:id/promote` | `/transfer` | `/warning` | `/suspend` | `/reactivate` | `/terminate` (HR)
- `POST /api/employees/resign` (Employee only) — Submit resignation request.
- `GET /api/employees/resignations` (HR) — List company resignation requests.
- `PUT /api/employees/resignations/:id/review` (HR) — Approve or reject resignation (`{ status: "approved" | "rejected" }`).
- `GET /api/employees/:id/offer-letter` | `/contract` (HR) — Stream PDF with sanitized `Content-Disposition` filename and company name.

## Attendance (`/api/attendance`)
- `POST /api/attendance/checkin` — Timezone-aware (`Company.settings.timezone`) check-in using normalized `YYYY-MM-DD` date; duplicate same-day check-in returns `409`.
- `POST /api/attendance/checkout` — Record check-out for today's normalized date.
- `GET /api/attendance/report?month=&year=&employeeId=` — Monthly report & stats.

## Leave Types & Requests (`/api/leave-types`, `/api/leave`)
- `GET`, `POST`, `PUT`, `DELETE /api/leave-types` — `DELETE` returns `409 { message: 'Leave type in use' }` if referenced by active requests (`?soft=true` soft-deletes via `deletedAt`).
- `POST /api/leave/request` — Validates against `pending + approved` days + `carryOver` (`400` if insufficient).
- `GET /api/leave` | `/my-requests` | `/pending` | `/summary` — `GET /api/leave/summary` returns `{ summary: [{ leaveTypeId, name, count }] }`.
- `PUT /api/leave/:id/approve` (HR) — Re-validates balance (`409` if balance changed since submission; `400` if not pending).
- `PUT /api/leave/:id/reject` (HR) — Rejects pending leave (`400` if not pending).

## Payroll (`/api/payroll`)
- `GET /api/payroll?month=&year=` (HR / Employee own)
- `GET /api/payroll/summary?months=6` (HR only) — Returns `{ summary: [{ month, year, gross, net }] }`.
- `POST /api/payroll/run` (HR) — Runs monthly cycle using company `currency` & `highPerformerBonus`, awaits PDF write via `StorageService`; duplicate period returns `409`.
- `GET /api/payroll/:id/payslip` (HR / Employee own) — Authenticated, tenant-scoped PDF stream (`404` cross-tenant).

## Profile & AI Copilot (`/api/profile`, `/api/ai`)
- `GET /api/profile`, `PUT /api/profile` (syncs `name` to `Employee.name`), `POST /api/profile/change-password`
- `POST /api/ai/ask` — Forwards per-user `{ companyId, userId }` history to n8n Copilot webhook.
