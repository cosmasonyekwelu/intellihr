# IntelliHR API Reference

Base URL: `/api` (local default: `http://localhost:5000/api`)

## Authentication & Conventions

- **Auth Header**: Protected endpoints require `Authorization: Bearer <jwt>`.
- **JWT Claims**: `{ userId, id, name, email, companyId, role, employeeId? }` (signed with `JWT_SECRET`, expires in `7d`).
- **Tenant Scoping**: `companyId` is always derived from the verified JWT—never from request bodies.
- **Standard Error Responses**:
  - `400 Bad Request`: `{ "message": "..." }`
  - `401 Unauthorized`: `{ "message": "Unauthorized: Missing authorization header" }`
  - `403 Forbidden`: `{ "message": "Forbidden: Invalid or expired token" | "Forbidden: Insufficient permissions" }`
  - `404 Not Found`: `{ "message": "..." }`
  - `409 Conflict`: `{ "message": "..." }`
  - `500 Internal Server Error`: `{ "message": "...", "error": "..." }`

---

## Health & Static Endpoints

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/` | Public | Returns API welcome message, `status: "online"`, and `version: "1.0.0"`. |
| `GET` | `/payslips/:filename` | Public (static) | Serves generated PDF payslips from `backend/public/payslips/`. |
| `GET` | `/uploads/:filename` | Public (static) | Serves uploaded employee photos from `backend/public/uploads/`. |

---

## 1. Authentication (`/api/auth`)

Source: `backend/src/routes/authRoutes.ts`, `backend/src/controllers/authController.ts`

### `POST /api/auth/signup`
Creates a new `Company`, founding HR `User`, and default `Annual Leave` policy (21 days).
- **Auth**: Public
- **Body**:
  ```json
  {
    "name": "Adaeze Okonkwo",
    "email": "hr@company.com",
    "phone": "+2348012340001",
    "company": "Acme Ltd",
    "password": "StrongPassword1",
    "timezone": "Africa/Lagos",
    "currency": "NGN"
  }
  ```
- **Validation**: Password must be >= 8 chars with uppercase, lowercase, and a digit.
- **Response (`201`)**: `{ "success": true, "token": "<jwt>", "user": { ... } }`

### `POST /api/auth/login`
Authenticates an active `hr` or `employee` user.
- **Auth**: Public
- **Body**: `{ "email": "...", "password": "..." }`
- **Response (`200`)**: `{ "success": true, "message": "Login successful", "token": "<jwt>", "user": { ... } }`

### `POST /api/auth/forgot-password`
Generates a 30-minute SHA-256-hashed reset token and triggers the n8n password reset webhook. Always returns a generic success message to prevent email enumeration.
- **Auth**: Public
- **Body**: `{ "email": "user@company.com" }`
- **Response (`200`)**: `{ "success": true, "message": "If an account exists for that email, a password reset email will be sent." }`

### `POST /api/auth/reset-password`
Resets the user's password using a valid reset token and issues a new JWT session.
- **Auth**: Public
- **Body**: `{ "email": "...", "token": "...", "password": "NewPassword1" }`
- **Response (`200`)**: `{ "success": true, "token": "<jwt>", "user": { ... } }`

### `POST /api/auth/change-password`
Changes the authenticated user's password.
- **Auth**: Bearer JWT (`hr` | `employee`)
- **Body**: `{ "currentPassword": "...", "newPassword": "NewPassword1" }`
- **Response (`200`)**: `{ "success": true, "message": "Password changed successfully" }`

### `GET /api/auth/me`
Returns the authenticated user profile and company record.
- **Auth**: Bearer JWT (`hr` | `employee`)
- **Response (`200`)**: `{ "user": { ... }, "company": { ... } }`

---

## 2. Employees (`/api/employees`)

Source: `backend/src/routes/employeeRoutes.ts`, `backend/src/controllers/employeeController.ts`

### Onboarding & Invitations

| Method | Path | Auth / Role | Description |
| --- | --- | --- | --- |
| `POST` | `/api/employees/invite` | `hr` | Creates/updates an `invited` employee with a 7-day token, ensures `Annual Leave` exists, triggers `invite-employee` n8n webhook. Returns `{ success, message, employee, inviteUrl }`. |
| `GET` | `/api/employees/invite/verify?token=...` | Public | Validates an invitation token and returns `{ success, employee, company }`. |
| `POST` | `/api/employees/register` | Public | Activates an invited employee (`{ token, password, acceptTerms: true }`), creates their `User` (`role: "employee"`), and marks the employee `active`. |

### Directory CRUD

| Method | Path | Auth / Role | Query / Body | Response |
| --- | --- | --- | --- | --- |
| `GET` | `/api/employees` | `hr`, `employee` | Query: `search`, `department`, `status`, `page` (default `1`), `limit` (default `10`). Employees only receive their own record. | `{ employees, total, page, pages }` |
| `GET` | `/api/employees/:id` | `hr`, `employee` | Employees can only fetch their own `employeeId`. | `{ employee }` |
| `POST` | `/api/employees` | `hr` | `multipart/form-data`: `name`, `email`, `phone`, `position`, `department`, `salary`, `hireDate`, `status`, `performanceRating`, optional `photo` (image <= 5MB). Triggers `slack-alerts` webhook. | `201 { message, employee }` |
| `PUT` | `/api/employees/:id` | `hr` | `multipart/form-data` or JSON fields + optional `photo`. | `{ message, employee }` |
| `DELETE` | `/api/employees/:id` | `hr` | Soft-deletes employee (`status: "inactive"`) and sets linked `User.isActive = false`. | `{ message, employee }` |

### Lifecycle Actions & Resignations

| Method | Path | Auth / Role | Body | Side Effects |
| --- | --- | --- | --- | --- |
| `POST` | `/api/employees/:id/promote` | `hr` | `{ toPosition, reason, date? }` | Appends to `promotions[]` and updates `position`. |
| `POST` | `/api/employees/:id/transfer` | `hr` | `{ toDept, reason, date? }` | Appends to `transfers[]` and updates `department`. |
| `POST` | `/api/employees/:id/warning` | `hr` | `{ type: "verbal"\|"written"\|"final", reason, date? }` | Appends to `warnings[]`. |
| `POST` | `/api/employees/:id/suspend` | `hr` | `{ startDate, endDate, reason, paid? }` | Appends to `suspensions[]`; deactivates `User` if suspension spans today. |
| `POST` | `/api/employees/:id/terminate` | `hr` | `{ type: "layoff"\|"fired", reason, date? }` | Sets `status: "terminated"`, `termination`, and `User.isActive = false`. |
| `POST` | `/api/employees/resign` | `employee` | `{ reason, lastWorkingDay }` | Creates a `pending` `ResignationRequest`. |
| `GET` | `/api/employees/resignations` | `hr` | — | Returns `{ requests }` sorted newest-first. |
| `PUT` | `/api/employees/resignations/:id/review` | `hr` | `{ status: "approved"\|"rejected" }` | If approved, terminates employee (`type: "resignation"`) and deactivates `User`. |

### Generated HR Documents

| Method | Path | Auth / Role | Response |
| --- | --- | --- | --- |
| `GET` | `/api/employees/:id/offer-letter` | `hr` | Streams a PDFKit offer letter (`application/pdf`). |
| `GET` | `/api/employees/:id/contract` | `hr` | Streams a PDFKit employment contract (`application/pdf`). |

---

## 3. Attendance (`/api/attendance`)

Source: `backend/src/routes/attendanceRoutes.ts`, `backend/src/controllers/attendanceController.ts`

| Method | Path | Auth / Role | Query / Body | Description |
| --- | --- | --- | --- | --- |
| `POST` | `/api/attendance/checkin` | Authenticated with `employeeId` | — | Creates today's attendance record (`late` if after 9:00 AM server time, otherwise `present`). Prevents duplicate check-ins. |
| `POST` | `/api/attendance/checkout` | Authenticated with `employeeId` | — | Sets `checkOut` timestamp on today's record. |
| `GET` | `/api/attendance/report` | `hr`, `employee` | Query: `month` (required), `year` (required), `employeeId` (optional, HR only). | Returns `{ logs, stats: { present, late, absent, total } }`. Employees only see their own logs. |

---

## 4. Leave Types (`/api/leave-types`)

Source: `backend/src/routes/leaveTypeRoutes.ts`, `backend/src/controllers/leaveTypeController.ts`

| Method | Path | Auth / Role | Body | Response |
| --- | --- | --- | --- | --- |
| `GET` | `/api/leave-types` | `hr`, `employee` | — | `{ leaveTypes }` sorted by `name`. |
| `POST` | `/api/leave-types` | `hr` | `{ name, allowedDays?, carryOver?, requiresApproval? }` (`allowedDays: -1` = unlimited) | `201 { message, leaveType }` |
| `PUT` | `/api/leave-types/:id` | `hr` | `{ name, allowedDays, carryOver, requiresApproval }` | `{ message, leaveType }` |
| `DELETE` | `/api/leave-types/:id` | `hr` | — | `{ message: "Leave type deleted" }` |

---

## 5. Leave Requests (`/api/leave`)

Source: `backend/src/routes/leaveRoutes.ts`, `backend/src/controllers/leaveController.ts`

| Method | Path | Auth / Role | Query / Body | Description |
| --- | --- | --- | --- | --- |
| `POST` | `/api/leave/request` | Authenticated with `employeeId` | `{ leaveTypeId, startDate, endDate, reason }` | Validates date range and approved annual leave balance. Sets status to `pending` (or `approved` if `requiresApproval: false`). Triggers `leave-notification` n8n webhook for pending requests. |
| `GET` | `/api/leave` | `hr`, `employee` | Query: `status?`, `employeeId?` (HR only) | Returns `{ requests }` populated with employee & leave type. Employees only see their own requests. |
| `GET` | `/api/leave/my-requests` | `employee` | — | Shortcut returning the authenticated employee's requests. |
| `GET` | `/api/leave/pending` | `hr` | — | Shortcut returning all `pending` company leave requests. |
| `PUT` | `/api/leave/:id/approve` | `hr` | — | Marks the leave request `approved` and sets `approvedBy`. |
| `PUT` | `/api/leave/:id/reject` | `hr` | — | Marks the leave request `rejected` and sets `approvedBy`. |

---

## 6. Payroll (`/api/payroll`)

Source: `backend/src/routes/payrollRoutes.ts`, `backend/src/controllers/payrollController.ts`

| Method | Path | Auth / Role | Query / Body | Description |
| --- | --- | --- | --- | --- |
| `GET` | `/api/payroll` | `hr`, `employee` | Query: `month` (required), `year` (required) | Returns `{ records }` populated with employee details. Employees only see their own record. |
| `POST` | `/api/payroll/run` | `hr` | `{ month, year }` | Iterates active company employees, skips existing records for `(employeeId, month, year)`, computes 12% tax, 8% pension, performance bonus (`500` if `performanceRating >= 4`), generates PDF payslips in `backend/public/payslips/`, saves `Payroll` documents, and triggers `payroll-trigger` n8n webhook. Returns `{ message, n8nWebhookResult, localCalculations: true, count }`. |

---

## 7. Profile (`/api/profile`)

Source: `backend/src/routes/profileRoutes.ts`, `backend/src/controllers/profileController.ts`

| Method | Path | Auth / Role | Body | Description |
| --- | --- | --- | --- | --- |
| `GET` | `/api/profile` | `hr`, `employee` | — | Returns `{ user, company }` with `employeeId` populated. |
| `PUT` | `/api/profile` | `hr`, `employee` | `{ name?, phone?, address?, companyName?, timezone?, currency? }` | Updates `User` (`name`, `phone`), linked `Employee` (`phone`, `address`), and (for `hr`) `Company` settings. |
| `POST` | `/api/profile/change-password` | `hr`, `employee` | `{ currentPassword, newPassword }` | Validates current password and strength rules, updates `passwordHash`. |

---

## 8. AI Copilot (`/api/ai`)

Source: `backend/src/routes/aiRoutes.ts`, `backend/src/controllers/aiController.ts`

### `POST /api/ai/ask`
Forwards a natural-language question plus the last 5 `Conversation` records for the tenant to the `intellihr-copilot` n8n webhook and persists the Q&A pair.
- **Auth**: Bearer JWT (`hr` | `employee`)
- **Body**: `{ "question": "Summarize attendance issues for this month" }`
- **Response (`200`)**: `{ "answer": "...", "source": "n8n" }`
- **Error (`502`)**: Returned if the n8n Copilot webhook fails or returns an empty answer.
