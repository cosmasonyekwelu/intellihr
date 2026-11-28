# IntelliHR Codebase Review

**Review Date**: 2026-11-28  
**Scope**: Full-stack audit of `backend/`, `frontend/`, `n8n/`, Docker/Render configs, and test suite.

## Executive Summary

IntelliHR has a clean, readable TypeScript structure across both the Express/Mongoose backend and the React/Vite frontend. Multi-tenant isolation (`companyId` scoping) is consistently applied across Mongoose models and primary CRUD controllers, and the HR-only invite-based onboarding model is well enforced.

However, the review identified **2 Critical**, **6 High**, **8 Medium**, and **6 Low** severity issues across security, functional correctness, n8n workflow reliability, and maintainability that should be addressed before production use.

### Strengths
- Consistent `companyId` filtering on all tenant-owned database queries in controllers.
- Strong password complexity enforcement and SHA-256 hashing of password reset tokens (`authController.ts`).
- Production startup guards rejecting missing `JWT_SECRET`, `MONGODB_URI` (including database name), `FRONTEND_URL`, and `CORS_ORIGIN` (`app.ts`).
- Clean reusable UI component library (`frontend/src/components/ui/`) and responsive layout.

---

## Critical Findings

### C1. Cross-Site Scripting (XSS) in AI Copilot Widget
- **Location**: `frontend/src/components/AIWidget.tsx:110`
- **Details**: Both user messages and AI responses are rendered with `dangerouslySetInnerHTML={{ __html: message.text }}` without HTML sanitization.
- **Impact**: Because JWTs are stored in `localStorage` (`intellihr_token`), any malicious HTML/JS returned by the AI workflow (e.g., via prompt injection) or typed by a user executes with full access to the session token.
- **Recommendation**: Render plain text or Markdown via a safe renderer (`react-markdown`), or sanitize HTML strictly with `DOMPurify` before rendering.

### C2. Unauthenticated Public Exposure of Confidential Payslips & Uploads
- **Location**: `backend/src/app.ts:81-83`, `backend/src/controllers/payrollController.ts:77,127`
- **Details**: `app.use('/payslips', express.static(...))` and `app.use('/uploads', express.static(...))` expose generated payslips and employee photos without JWT authentication or tenant ownership checks. Payslip filenames follow a predictable pattern: `payslip_<employeeId>_<month>_<year>.pdf`.
- **Impact**: Any unauthenticated party or cross-tenant user who obtains or guesses an `employeeId` can download confidential salary PDFs.
- **Recommendation**: Replace static `/payslips` serving with an authenticated endpoint (e.g., `GET /api/payroll/:id/payslip`) that verifies `req.user.companyId` and (for employees) `req.user.employeeId`, and streams the PDF (or a short-lived signed object-storage URL).

---

## High Findings

### H1. Dashboard "Reject" Leave Button Approves the Request Instead
- **Location**: `frontend/src/pages/Dashboard.tsx:100-108, 211`, `frontend/src/services/api.ts:157-160`, `backend/src/controllers/leaveController.ts:92-98`
- **Details**: Clicking **Reject** on the Dashboard calls `handleApprove(request._id, 'rejected')`, which invokes `api.leaves.approve(id, 'rejected')` -> `PUT /api/leave/:id/approve`. The backend's `LeaveController.approve` ignores `req.body.status` and unconditionally sets `status = 'approved'`.
- **Impact**: HR managers rejecting a leave request from the Dashboard silently approve it while seeing a `"Leave rejected"` toast.
- **Recommendation**: Call `api.leaves.reject(id)` when `action === 'rejected'` (matching `LeaveRequests.tsx:77-78`) and remove the unused `status` parameter from `api.leaves.approve`.

### H2. Intra-Tenant AI Conversation History Leakage
- **Location**: `backend/src/controllers/aiController.ts:22-39`, `backend/src/models/Conversation.ts:3-11`
- **Details**: `Conversation` only stores `companyId` (no `userId` or `role`). `AiController.ask` fetches the last 5 conversations for the entire `companyId` and sends them as `recentHistory` to the Copilot webhook.
- **Impact**: If an HR Manager asks Copilot confidential questions (salaries, warnings, terminations), the next Employee who uses Copilot has HR's Q&A injected into their prompt context.
- **Recommendation**: Add `userId` to `Conversation` and filter `recentHistory` by `{ companyId, userId: req.user.id }`.

### H3. No JWT Revocation or Active-User Check for Terminated/Suspended Accounts
- **Location**: `backend/src/middleware/auth.ts:30-49`, `backend/src/controllers/authController.ts:48`
- **Details**: JWTs expire in 7 days and `authenticateJWT` only verifies the signature—it never checks `User.isActive` in MongoDB.
- **Impact**: Terminated, deactivated, or suspended employees retain full API access until their token expires (up to 7 days).
- **Recommendation**: Verify `User.isActive` (or a token version / short-lived access + refresh token pair) in `authenticateJWT`.

### H4. Unverified n8n Webhooks & Broken WhatsApp Workflow
- **Location**: `n8n/*.json`, `backend/src/services/n8nService.ts:18-21`
- **Details**:
  - None of the 9 `n8n/*.json` templates verify `N8N_WEBHOOK_SECRET`, leaving webhook endpoints open to spoofing (e.g., triggering fake invite/reset emails or Slack spam).
  - `n8n/whatsapp-agent-workflow.json:39-44` calls `http://localhost:5000/api/ai/ask` with no `Authorization` header (always fails with `401`) and injects `{{ $json.body.Body }}` unescaped into a JSON string.
- **Recommendation**: Send the webhook secret in an HTTP header (`X-Webhook-Secret`) and enforce it in every n8n workflow. Fix or remove `whatsapp-agent-workflow.json`.

### H5. Unescaped Regex Search (ReDoS) & SVG Upload XSS Vector
- **Location**: `backend/src/controllers/employeeController.ts:196-202`, `backend/src/middleware/upload.ts:18,23`
- **Details**:
  - `search` query input is passed directly into MongoDB `$regex` without escaping regex metacharacters, allowing ReDoS or unintended pattern matching.
  - `upload.ts` allows any `image/*` MIME type—including `image/svg+xml`—and preserves the original filename extension. Serving uploaded SVGs statically from `/uploads` enables stored XSS.
- **Recommendation**: Escape regex special characters before building `$regex`. Restrict uploads to an explicit allowlist (`image/jpeg`, `image/png`, `image/webp`) with normalized extensions.

### H6. Missing Security Hardening Middleware & Global Error Handler
- **Location**: `backend/src/app.ts:66-94`
- **Details**: The Express app has no `helmet` headers, no rate limiting (`express-rate-limit`) on auth/reset/invite endpoints, and no global Express error-handling middleware (causing Multer or CORS errors to fall through to Express's default HTML error handler).
- **Recommendation**: Add `helmet()`, rate limiting on `/api/auth/*` and `/api/employees/invite/verify`, and a JSON error-handling middleware `(err, req, res, next)`.

---

## Medium Findings

### M1. Payslip Generation: Currency Mismatch, Unawaited Stream, Ephemeral Disk, & Cross-Origin Links
- **Location**: `backend/src/controllers/payrollController.ts:70-74, 88-125`, `frontend/src/pages/Payroll.tsx:161`, `frontend/src/pages/Employees.tsx:224`
- **Details**:
  - Payslip PDFs hardcode `$` (USD) even though companies default to `NGN`, and high-performer bonuses are hardcoded to `500` (vs `50000` in `seedNigeria.ts:163`).
  - `doc.pipe(fs.createWriteStream(filePath))` is not awaited before returning HTTP 200.
  - Storing PDFs/uploads on local disk (`public/payslips`, `public/uploads`) loses files on every redeploy/restart on ephemeral hosts like Render.
  - Frontend links `<a href={record.payslipUrl}>` and `<Avatar src={employee.photoUrl}>` use relative paths (`/payslips/...`, `/uploads/...`), which break when the frontend and backend are deployed on separate domains (e.g., Render/Vercel).
- **Recommendation**: Format currency using `Company.settings.currency`, await stream completion (or generate PDFs on demand / upload to S3/R2), and resolve asset URLs against the API origin.

### M2. Leave Balance Enforcement & Referential Integrity Gaps
- **Location**: `backend/src/controllers/leaveController.ts:35-53, 108-121`, `backend/src/controllers/leaveTypeController.ts:53-61`
- **Details**:
  - Balance checks only sum `approved` requests, allowing employees to submit multiple overlapping `pending` requests exceeding their allowance.
  - `LeaveController.setStatus` does not re-check balance when approving a request.
  - `LeaveType.carryOver` is stored but never factored into balance calculations.
  - Deleting a `LeaveType` does not prevent or clean up references from existing `LeaveRequest` documents.
- **Recommendation**: Account for `pending` + `approved` days on submission, re-validate on approval, and block deletion of `LeaveType` records that are referenced by existing leave requests (or soft-delete them).

### M3. Timezone & HR View Bugs in Attendance
- **Location**: `backend/src/controllers/attendanceController.ts:14-29`, `frontend/src/pages/Attendance.tsx:48, 87`
- **Details**:
  - `checkIn` computes the 9:00 AM late threshold using server local time (`new Date().setHours(9, 0, 0, 0)`) instead of `Company.settings.timezone` (`Africa/Lagos`), causing incorrect late markings on UTC cloud servers.
  - In `Attendance.tsx`, when an HR user (who has no `employeeId`) views the page, `todayLog` matches the first employee's record for today, and the heatmap only shows the first matching record per day across all employees.
- **Recommendation**: Use `Company.settings.timezone` for day boundaries and late cutoffs, and hide/adapt the personal check-in card and heatmap for HR users without an `employeeId`.

### M4. Dashboard Hardcoded Charts & Blank Leave Type Column
- **Location**: `frontend/src/pages/Dashboard.tsx:30-43, 206`
- **Details**:
  - `payrollTrend` and `leaveMix` charts render hardcoded static arrays instead of tenant data from the API.
  - Line 206 renders `{request.type}` instead of `{request.leaveTypeId?.name}`, leaving the "Type" column empty in the Dashboard pending-leaves table.
- **Recommendation**: Fetch real aggregated chart data (or compute from API responses) and change `request.type` to `request.leaveTypeId?.name || 'Leave'`.

### M5. Missing Axios 401/403 Response Interceptor
- **Location**: `frontend/src/services/api.ts:13-24`
- **Details**: There is no response interceptor to clear `localStorage` and redirect to `/login` when a token expires (`401`/`403`).
- **Recommendation**: Add an `apiClient.interceptors.response` handler that clears the session and redirects on `401` (and invalid-token `403`).

### M6. n8n Workflow Template Bugs
- **Location**: `n8n/leave-notification-workflow.json:18,31`, `n8n/email-digest-workflow.json:21-46`, `n8n/payroll-workflow.json:40,51`, `n8n/intellihr-copilot-workflow.json:45`, `n8n/slack-alerts-workflow.json:22`
- **Details**:
  - `leave-notification-workflow.json` embeds relative `/api/leave/:id/approve` links (non-clickable `PUT` routes) and unescaped user fields in HTML.
  - `email-digest-workflow.json` lacks an `IF` node for `shouldSend`, sending empty emails when 0 requests are pending.
  - `payroll-workflow.json` references non-standard `n8n-nodes-base.pdfKit` and omits the `=` expression prefix on the Gmail message field.
  - `intellihr-copilot-workflow.json` interpolates `{{$json.messages}}` without `JSON.stringify` and has no DB tools.
  - `slack-alerts-workflow.json` hardcodes a placeholder channel ID globally across tenants.

### M7. Mass Assignment, Permanent Suspension Lockout, & Profile Name Sync
- **Location**: `backend/src/controllers/employeeController.ts:281, 383-385`, `backend/src/controllers/profileController.ts:29-42`
- **Details**:
  - `updateEmployee` only strips `role`, `companyId`, and `userId`, permitting overwrite of internal fields (`invitationToken`, `termination`, `warnings`, etc.).
  - `suspend` sets `User.isActive = false` when suspension covers today, but there is no scheduled job or login-time check to re-enable the user once `endDate` passes.
  - `ProfileController.update` updates `User.name` but does not sync `Employee.name`.
- **Recommendation**: Whitelist editable fields in `updateEmployee`, compute active suspension dynamically at login/auth time, and sync `name` to `Employee`.

### M8. Insufficient Automated Test Coverage
- **Location**: `backend/src/tests/api.test.ts`
- **Details**: Only 3 tests exist (offer letter, contract, photo upload), and they mock out `authenticateJWT` and `requireRoles`. There are zero tests for authentication, multi-tenant isolation, RBAC, attendance, leave balance, payroll, or frontend components. The photo upload test also leaves generated files in `backend/public/uploads/`.
- **Recommendation**: Add integration tests for cross-tenant isolation, RBAC enforcement, auth flows, leave balance validation, and payroll calculations, and clean up uploaded test files in `afterEach`.

---

## Low Findings

### L1. Unused Code & Dependencies
- `backend/src/services/aiService.ts` and `backend/src/services/notificationService.ts` are no longer imported anywhere after the n8n migration, yet `openai` remains in `backend/package.json` dependencies.
- `frontend/package.json` includes unused `@heroicons/react` and defines `"lint": "eslint ..."` without `eslint` installed in `devDependencies`.

### L2. Tracked Runtime Artifacts in Git
- `backend/public/payslips/*.pdf` (4 files) and `backend/public/uploads/*.png` (3 files) are tracked in git because `.gitignore` does not ignore `backend/public/payslips/` or `backend/public/uploads/`.

### L3. Missing Database Unique Indexes & Pagination Bounds
- `Payroll` lacks a unique compound index on `{ companyId, employeeId, month, year }`, and `Attendance` lacks a unique compound index on `{ companyId, employeeId, date }`.
- `EmployeeController.getEmployees` does not clamp `page` or `limit` (allowing `limit=999999` or invalid `NaN` values).

### L4. Frontend UX & Feature Wiring Gaps
- `Landing.tsx`: "Get Started", "Start Free Trial", and "Get Access Now" all link to `/login` instead of `/signup`, and "View Workflow" has no click handler.
- `Header.tsx`: The search bar is a static non-interactive `<div>`.
- `Employees.tsx` & `InviteEmployeeModal.tsx`: Hardcoded 6-department list does not match the 10 departments in `seedNigeria.ts`.
- Resignation review (`GET /employees/resignations`, `PUT /employees/resignations/:id/review`) and document downloads (`offer-letter`, `contract`) are implemented on the backend but have no UI.
- `frontend/vite.config.ts`: Dev proxy covers `/api` and `/payslips` but omits `/uploads`.
- `Signup.tsx`: Client password-strength check (`strength >= 4`) can accept a password without a digit (if it has a special character), diverging from backend validation.

### L5. Minor Backend Polish
- `EmployeeController.generateContract` hardcodes `"between IntelliHR and ..."` instead of `Company.name`, and `Content-Disposition` filenames should sanitize non-alphanumeric characters.
- `seedNigeria.ts:219-220` calls `LeavePolicyService.ensureAnnualLeave(companyId)` twice consecutively.
- `backend/.env.example` sets `FRONTEND_URL` and `CORS_ORIGIN` to a specific Vercel URL instead of `http://localhost:3000`.

### L6. Hardcoded NGN Formatting in Frontend
- `frontend/src/utils/currency.ts` hardcodes `NGN` (`en-NG`) regardless of `Company.settings.currency`.

---

## Prioritized Remediation Roadmap

1. **Immediate (Before Production)**
   - Sanitize or remove `dangerouslySetInnerHTML` in `AIWidget.tsx` (C1).
   - Move payslip downloads behind an authenticated, tenant-scoped API route (C2).
   - Fix Dashboard leave rejection to call `api.leaves.reject(id)` (H1).
   - Scope `Conversation` history by `userId` (H2).
   - Check `User.isActive` in `authenticateJWT` (H3).
   - Escape `$regex` input, disallow SVG uploads, and add `helmet` + rate limiting + error handler (H5, H6).
2. **Short-Term (Next Sprint)**
   - Add webhook secret validation to all n8n workflows and fix template bugs (H4, M6).
   - Fix payslip currency/stream awaiting and cross-origin asset URLs (M1).
   - Tighten leave balance checks and `LeaveType` deletion integrity (M2).
   - Add Axios 401/403 interceptor (M5) and fix Dashboard charts/leave type column (M4).
   - Fix attendance timezone and HR view (M3).
3. **Medium-Term (Hardening & Cleanup)**
   - Expand Jest integration tests for multi-tenancy, RBAC, and core flows (M8).
   - Remove dead services (`aiService.ts`, `notificationService.ts`), unused packages, and tracked runtime artifacts (L1, L2).
   - Wire resignation review and offer-letter/contract download UIs and add missing unique indexes (L3, L4).
