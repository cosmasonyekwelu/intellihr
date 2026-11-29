# IntelliHR Codebase Review

**Round 1 Date**: 2026-11-28 (Pre-hardening baseline — 22 findings, all resolved)  
**Round 2 Date**: 2026-11-28 (Post-hardening audit on `f39c71b` — 7 actionable resolved in `b48f56e`)  
**Round 3 Date**: 2026-11-29 (Release-readiness audit on `b48f56e` — 5 findings resolved in `685beb0`)  
**Round 4 Date**: 2026-11-29 (Complete full-stack verification & release sign-off on `685beb0`)  
**Scope**: Complete audit of `backend/`, `frontend/`, `n8n/`, `docs/`, Docker/Render configs, lockfiles, and test suites.

---

## Round 4 Final Verification & Release Sign-Off

**Overall Verdict**: **Release-Ready** (pending production S3 SDK wiring if deployed on ephemeral-disk hosts like Render).

- **Critical Findings**: **0**
- **High / Deploy Blockers**: **0**
- **Medium Findings**: **0** (1 deferred infra item: `R2-M4` S3 SDK wiring)
- **Low Observations**: **3** (plus deferred `R2-L1` PDFKit Unicode TTF font)

### Verified Quality & Security Metrics

| Check | Result | Details |
| --- | --- | --- |
| Backend TypeScript Build (`tsc`) | **PASS** | 0 errors |
| Backend Jest Suite (`npm run test:coverage`) | **PASS** | 4/4 suites, 20/20 tests passing |
| Backend Line Coverage | **78.75%** | `src/controllers`: **78.09%** (`>=70%` target), `src/routes`: **100%**, `src/models`: **100%** |
| Frontend Unit Tests (`npm test`) | **PASS** | 2/2 tests passing (`formatCurrency`, `validatePassword`) |
| Frontend Production Build (`tsc && vite build`) | **PASS** | 0 errors; main chunk `397.97 kB` (`124.72 kB` gzip), 0 Vite chunk warnings |
| n8n Workflow Templates (`n8n/*.json`) | **PASS** | 9/9 valid JSON; all 9 enforce `X-Webhook-Secret` via `IF` node after Webhook |
| XSS & Static Exposure Audit | **PASS** | 0 `dangerouslySetInnerHTML` in `frontend/src`; 0 `express.static` mounts in `app.ts` |
| Lockfile & Artifact Hygiene | **PASS** | `package-lock.json` synced in both apps; `backend/public/{payslips,uploads}` git-ignored |

### Round 4 Low-Severity Observations (Optional Future Polish)

1. **R4-L1 (Low) — Consistent `handleControllerError` Adoption**: 41 remaining `catch` blocks across `backend/src/controllers/*.ts` still return `res.status(500).json({ message, error: error.message })` directly. Migrating them to `handleControllerError()` will ensure uniform `CastError` -> `400` responses and suppress raw error strings in production.
2. **R4-L2 (Low) — `render.yaml` Env Var Cleanup**: `render.yaml` still lists `OPENAI_API_KEY` on `intellihr-api` (now only used inside n8n) and omits `STORAGE_DRIVER`.
3. **R4-L3 (Low) — `leaveTypeController.ts` Unit Coverage**: While overall controller line coverage is `78.09%`, `leaveTypeController.ts` individually sits at `35.29%`. Adding dedicated `GET`/`POST`/`PUT`/soft-delete tests for `LeaveTypeController` will bring every controller above 70%.

---

## Round 3 Release-Readiness Summary

- **Critical Findings**: **0**
- **High / Deploy Blockers**: **0**
- **Medium Findings**: **1** (plus deferred R2-M4 S3 SDK wiring)
- **Low Findings**: **4** (plus deferred R2-L1 PDFKit Unicode font)

All 22 Round 1 findings and all 7 actionable Round 2 findings (including lockfile sync, `trust proxy`, `401` expired-JWT handling, `StorageService` for employee photos, `CompanyContext` refresh, password validator dedupe, and route-level code splitting) are verified resolved with **20/20 backend tests** and **2/2 frontend tests** passing.

### Round 3 Findings

#### R3-M1 (Medium). Password Change Invalidates Active Session Without Issuing a New Token
- **Location**: `backend/src/controllers/profileController.ts:94-98`, `frontend/src/pages/Profile.tsx:54-63`
- **Details**: `ProfileController.changePassword` increments `user.tokenVersion` (revoking the current JWT), but returns only `{ message: 'Password changed successfully' }` without issuing a fresh JWT. `Profile.tsx` displays a success toast and keeps the user on the page, causing the very next API request to fail with `401` and abruptly redirect to `/login`.
- **Recommendation**: Either return a fresh JWT from `POST /api/profile/change-password` and update `localStorage` via `saveSession`, or explicitly call `clearSession()` and redirect to `/login` with a clear prompt to sign in with the new password.

#### R3-L1 (Low). Profile Page Doesn't Sync `localStorage` User Name or Offer Multi-Currency Options
- **Location**: `frontend/src/pages/Profile.tsx:43-46, 98-100`, `backend/src/controllers/profileController.ts:62-66`
- **Details**: Updating `name` in `Profile.tsx` persists to MongoDB (`User` and `Employee`), but does not update `intellihr_user` in `localStorage`, so `Sidebar` and `Header` display the previous name until re-login. Additionally, the Currency `<Select>` only lists `NGN`, and `ProfileController.update` does not update `settings.locale` when `currency` changes.
- **Recommendation**: Update `intellihr_user` in `localStorage` after `api.profile.update()`, add supported currency options (`NGN`, `USD`, `GBP`, `EUR`), and sync `settings.locale` accordingly.

#### R3-L2 (Low). `LeaveTypes.tsx` Does Not Surface Soft-Delete Archive Option on `409`
- **Location**: `frontend/src/pages/LeaveTypes.tsx:49-58`
- **Details**: `DELETE /api/leave-types/:id` returns `409 { message: 'Leave type in use' }` and supports `?soft=true` for archiving, but `LeaveTypes.tsx` catches all errors with a generic `"Delete failed"` toast and never prompts HR to archive the leave type.
- **Recommendation**: Detect `err.response?.status === 409`, ask HR to confirm archiving, and call `DELETE /api/leave-types/:id?soft=true`.

#### R3-L3 (Low). `LeaveType` Unique Index Blocks Re-Creating Soft-Deleted Names
- **Location**: `backend/src/models/LeaveType.ts:16`
- **Details**: `leaveTypeSchema.index({ companyId: 1, name: 1 }, { unique: true })` applies to archived (`deletedAt != null`) records too, preventing HR from creating a new leave type with the same name after archiving an old one.
- **Recommendation**: Convert to a partial unique index with `partialFilterExpression: { deletedAt: null }`.

#### R3-L4 (Low). Controller `catch` Blocks Return `500` on `CastError` Instead of Forwarding to Global Error Handler
- **Location**: `backend/src/controllers/*.ts`
- **Details**: Most controllers catch all errors and respond `res.status(500).json({ message, error: error.message })`, bypassing `app.ts`'s global error handler (which maps Mongoose `CastError` to `400` and hides internal error details in production).
- **Recommendation**: Forward unexpected errors via `next(error)` (or handle `error.name === 'CastError'` with `400`) and omit raw `error.message` on `500` responses in production.

### Round 3 Remediation Status

| ID | Finding | Status |
| --- | --- | --- |
| R3-M1 | Return fresh JWT from `changePassword` & update `localStorage` in `Profile.tsx` | **Resolved** |
| R3-L1 | Sync `intellihr_user` name in `localStorage`, multi-currency dropdown & `settings.locale` | **Resolved** |
| R3-L2 | Surface `409` archive (`?soft=true`) confirmation in `LeaveTypes.tsx` | **Resolved** |
| R3-L3 | Partial unique index `{ deletedAt: null }` on `LeaveType` | **Resolved** |
| R3-L4 | `handleControllerError` helper mapping `CastError`/`ValidationError` -> `400` & hiding raw 500s in prod | **Resolved** |

---

## Round 2 Executive Summary (Post-Hardening)

All **22 findings from Round 1** (2 Critical, 6 High, 8 Medium, 6 Low) have been resolved across commits `345d0d5`, `9e35594`, and `f39c71b`, with **20/20 backend Jest tests passing** (`78.58%` line coverage on `src/controllers`), **2/2 frontend unit tests passing**, and clean TypeScript builds in both apps.

This Round 2 audit focused on deployment readiness, subtle regressions, and remaining edge cases. It identified **0 Critical**, **1 High (Deploy Blocker)**, **4 Medium**, and **4 Low** findings.

### Round 1 Resolution Ledger

| ID | Finding | Status | Commit |
| --- | --- | --- | --- |
| C1 | XSS in `AIWidget.tsx` (`dangerouslySetInnerHTML`) | Resolved | `345d0d5` |
| C2 | Unauthenticated static `/payslips` & `/uploads` | Resolved | `345d0d5` |
| H1 | Dashboard Reject button approved leave requests | Resolved | `345d0d5` |
| H2 | Intra-tenant AI `Conversation` history leakage | Resolved | `345d0d5` |
| H3 | No JWT revocation / `isActive` check in `authenticateJWT` | Resolved | `345d0d5` |
| H4 | Unverified n8n webhooks & broken WhatsApp workflow | Resolved | `9e35594` |
| H5 | ReDoS in employee search & SVG upload XSS | Resolved | `345d0d5` |
| H6 | Missing `helmet`, rate limiting, & JSON error handler | Resolved | `345d0d5` |
| M1 | Payslip currency/bonus, unawaited stream, `StorageService` | Resolved | `9e35594` |
| M2 | Leave balance (`pending + approved`), carry-over, `LeaveType` delete 409 | Resolved | `9e35594` |
| M3 | Attendance timezone (`Africa/Lagos`) & HR company heatmap | Resolved | `9e35594` |
| M4 | Dashboard real charts (`/payroll/summary`, `/leave/summary`) & leave type col | Resolved | `9e35594` |
| M5 | Axios 401/403 response interceptor | Resolved | `9e35594` |
| M6 | n8n template bugs (leave links, digest gate, payroll node, copilot JSON, Slack channel) | Resolved | `9e35594` |
| M7 | Mass assignment allowlist, dynamic suspension, profile name sync | Resolved | `9e35594` |
| M8 | Integration test suite & `>=70%` controller coverage | Resolved | `f39c71b` |
| L1 | Unused `aiService.ts`, `notificationService.ts`, `openai`, `@heroicons/react` | Resolved | `f39c71b` |
| L2 | Tracked runtime PDFs/PNGs & `.gitignore` rules | Resolved | `f39c71b` |
| L3 | Unique indexes on `Payroll` / `Attendance` & pagination bounds | Resolved | `f39c71b` |
| L4 | Landing CTAs, Header search, dynamic departments, `/resignations`, PDF downloads, `password.ts` | Resolved | `f39c71b` |
| L5 | Contract `Company.name`, sanitized filenames, `seedNigeria.ts`, `.env.example` | Resolved | `f39c71b` |
| L6 | `CompanyContext` & `formatCurrency(amount, { currency, locale })` | Resolved | `f39c71b` |

---

## Round 2 Findings

### High (Deploy Blocker)

#### R2-H1. `package-lock.json` Out of Sync with `package.json` (`npm ci` Failure on Render)
- **Location**: `backend/package.json` vs `backend/package-lock.json`; `frontend/package.json` vs `frontend/package-lock.json`
- **Details**: `openai` was removed from `backend/package.json` and `@heroicons/react` was removed from `frontend/package.json` in `f39c71b` without regenerating the lockfiles.
- **Impact**: `render.yaml` runs `npm ci --include=dev && npm run build` for both services. `npm ci` strictly rejects lockfile drift and will fail deployment until lockfiles are synced.
- **Recommendation**: Run `npm install --package-lock-only` (or `npm install`) in both `backend/` and `frontend/` and commit the updated lockfiles.

---

### Medium Findings

#### R2-M1. Missing `app.set('trust proxy', 1)` Behind Render Reverse Proxy
- **Location**: `backend/src/app.ts:22, 87-118`
- **Details**: `express-rate-limit` is enabled without configuring Express's `trust proxy` setting (as surfaced by the `ERR_ERL_UNEXPECTED_X_FORWARDED_FOR` warning during tests).
- **Impact**: Behind Render's load balancer, all incoming requests appear from the proxy IP, causing legitimate users across tenants to share a single 10-request auth rate-limit bucket and experience false-positive `429` lockouts.
- **Recommendation**: Set `app.set('trust proxy', 1)` when `NODE_ENV === 'production'` (or configurable via `TRUST_PROXY=1`).

#### R2-M2. Expired JWT Returns `403` Instead of `401` (Bypasses Frontend Auto-Logout)
- **Location**: `backend/src/middleware/auth.ts:34-36`, `frontend/src/services/api.ts:38-48`
- **Details**: When `jwt.verify` fails due to an expired or invalid token, `authenticateJWT` returns HTTP `403` (`"Forbidden: Invalid or expired token"`). However, `api.ts`'s response interceptor only clears `localStorage` and redirects to `/login` on `401` or a `403` whose message contains `"not active"` / `"suspended"`.
- **Impact**: A user with an expired JWT stays stuck on protected pages receiving `"Access denied"` toasts instead of being automatically logged out to `/login`.
- **Recommendation**: Return `401 { message: 'Unauthorized: Invalid or expired token' }` from `authenticateJWT` when `jwt.verify` fails (standard RFC 9110 semantics for invalid credentials).

#### R2-M3. `CompanyContext` Does Not Refresh After SPA Login, Signup, or Profile Settings Save
- **Location**: `frontend/src/contexts/CompanyContext.tsx:47-49`, `frontend/src/pages/Login.tsx`, `frontend/src/pages/Signup.tsx`, `frontend/src/pages/Profile.tsx`
- **Details**: `CompanyProvider` calls `refreshCompany()` only once on initial mount (`useEffect(..., [])`). When an unauthenticated user signs in via `/login` or `/signup` and navigates to `/dashboard` in-app, `CompanyContext` retains its default values until a full browser reload. Saving company settings on `Profile.tsx` also does not trigger `refreshCompany()`.
- **Recommendation**: Call `refreshCompany()` after `saveSession()` in `Login.tsx`, `Signup.tsx`, and `ResetPassword.tsx`, and after `api.profile.update()` in `Profile.tsx`.

#### R2-M4. `S3StorageStub` Not Yet Wired for Ephemeral-Disk Production Hosts
- **Location**: `backend/src/services/storageService.ts:65-83`
- **Details**: `STORAGE_DRIVER=s3` throws a placeholder error until an S3 SDK client (e.g., `@aws-sdk/client-s3`) is wired.
- **Impact**: Production deploys on Render still rely on local disk unless S3/R2 storage is implemented.
- **Recommendation**: Wire `@aws-sdk/client-s3` into `S3Storage` and route employee photo uploads through `StorageService` (see R2-L2).

---

### Low Findings

#### R2-L1. PDFKit Built-In Helvetica Font Lacks Unicode `₦` (U+20A6) Glyph
- **Location**: `backend/src/controllers/payrollController.ts:11-50`
- **Details**: Built-in PDFKit `Helvetica` uses WinAnsi encoding, which does not include `₦` (U+20A6). While the `(NGN)` suffix renders clearly, the `₦` glyph itself may display as a broken character in some PDF viewers.
- **Recommendation**: Bundle a Unicode-capable TrueType font (e.g., `NotoSans-Regular.ttf` / `NotoSans-Bold.ttf`) and register it with `doc.font(...)` when rendering payslips.

#### R2-L2. Employee Photo Upload/Read Bypasses `StorageService`
- **Location**: `backend/src/middleware/upload.ts`, `backend/src/controllers/employeeController.ts:555-600`
- **Details**: Payroll PDFs use `StorageService`, while employee photos still use `multer.diskStorage` and direct `fs.createReadStream` on `public/uploads/`.
- **Recommendation**: Switch Multer to `memoryStorage()` and persist/stream employee photos through `getStorageService()` so `STORAGE_DRIVER=s3` covers both payslips and photos uniformly.

#### R2-L3. Duplicated Password Regex in `ResetPassword.tsx` & `EmployeeRegister.tsx`
- **Location**: `frontend/src/pages/ResetPassword.tsx:23`, `frontend/src/pages/EmployeeRegister.tsx:26`
- **Details**: `Signup.tsx` now imports `validatePassword` from `frontend/src/lib/password.ts`, while `ResetPassword.tsx` and `EmployeeRegister.tsx` still inline the regex.
- **Recommendation**: Reuse `validatePassword` from `frontend/src/lib/password.ts` across all auth forms.

#### R2-L4. Large Single Frontend JS Bundle (`841 kB` / `243 kB` gzip)
- **Location**: `frontend/src/App.tsx`
- **Details**: All pages, Recharts, and `react-markdown` are eagerly imported into one chunk, triggering Vite's >500 kB chunk warning.
- **Recommendation**: Lazy-load protected pages with `React.lazy()` + `<Suspense>` to reduce initial bundle size on public pages (`/`, `/login`, `/signup`).

---

## Round 2 Remediation Status

| ID | Finding | Status |
| --- | --- | --- |
| R2-H1 | `package-lock.json` sync in `backend/` and `frontend/` (`npm ci` ready) | **Resolved** |
| R2-M1 | `app.set('trust proxy', 1)` in `backend/src/app.ts` | **Resolved** |
| R2-M2 | Return `401` on invalid/expired JWT in `authenticateJWT` | **Resolved** |
| R2-M3 | Call `refreshCompany()` after Login, Signup, ResetPassword, and Profile update | **Resolved** |
| R2-M4 | Wire `@aws-sdk/client-s3` into `S3StorageStub` | Deferred (infra/bucket provisioning) |
| R2-L1 | Bundle Unicode TTF font for `₦` glyph in PDFKit | Deferred (optional visual polish) |
| R2-L2 | Route employee photo uploads & reads through `StorageService` | **Resolved** |
| R2-L3 | Reuse `validatePassword` in `ResetPassword.tsx` & `EmployeeRegister.tsx` | **Resolved** |
| R2-L4 | Route-level `React.lazy()` code splitting in `frontend/src/App.tsx` | **Resolved** |
