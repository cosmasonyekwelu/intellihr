# IntelliHR Architecture Guide

This document describes the system architecture, multi-tenant isolation model, data schema, backend and frontend module structure, and deployment topology of **IntelliHR**.

## 1. System Overview

IntelliHR is a multi-tenant HR and payroll SaaS platform built with a decoupled TypeScript frontend and backend:

- **Frontend (`frontend/`)**: React 18, TypeScript, Vite, Tailwind CSS, React Router v6, Recharts, Lucide React, and Axios.
- **Backend (`backend/`)**: Node.js 20, Express, TypeScript, MongoDB/Mongoose, JWT (`jsonwebtoken`), `bcryptjs`, `multer`, and `pdfkit`.
- **Automation & AI (`n8n/`)**: Webhook-driven n8n workflow templates for transactional emails (invitations, password resets, leave notifications, digests), payroll post-processing, Slack alerts, WhatsApp, and the IntelliHR Copilot.

```mermaid
flowchart LR
    User["Browser (HR Manager / Employee)"] --> FE["React + Vite SPA\n(frontend/)"]
    FE -- "HTTPS + Bearer JWT\n/api/*" --> API["Express REST API\n(backend/src/app.ts)"]
    API -- "Mongoose\ncompanyId-scoped queries" --> DB[("MongoDB\n(intellihr)")]
    API -- "PDFKit / Multer" --> FS["Local Static Storage\n(/payslips, /uploads)"]
    API -- "POST Webhooks\n(N8nWebhookService)" --> N8N["n8n Automation Engine"]
    N8N --> Email["Email / Gmail"]
    N8N --> Slack["Slack"]
    N8N --> OpenAI["OpenAI API\n(gpt-4o-mini)"]
    N8N --> WhatsApp["Twilio WhatsApp"]
```

---

## 2. Multi-Tenancy & Access Control

### Tenant Isolation Model
- Every organization is represented by a `Company` document with a generated `companyId` (`co_<10 hex chars>`).
- Tenant creation happens exclusively during HR signup (`POST /api/auth/signup`), which atomically creates the `Company`, the founding HR `User`, and the default `Annual Leave` policy (21 days, carry-over enabled).
- All tenant-owned collections (`User`, `Employee`, `Attendance`, `LeaveType`, `LeaveRequest`, `Payroll`, `ResignationRequest`, `Conversation`) store a required, indexed `companyId`.
- On authentication, `companyId`, `role`, `userId`, and (for employees) `employeeId` are embedded into the signed JWT (`7d` expiry). Every protected route passes through `authenticateJWT` (`backend/src/middleware/auth.ts`), which attaches `req.user` for downstream tenant-scoped queries.

### Role-Based Access Control (RBAC)
Only two roles exist: `hr` and `employee`. There is no global `admin` role.

| Capability | `hr` | `employee` |
| --- | :---: | :---: |
| Create company via `/signup` | Yes | No (invite-only) |
| Invite, create, edit, deactivate employees | Yes | No |
| Promote, transfer, warn, suspend, terminate | Yes | No |
| Generate offer letter / contract PDFs | Yes | No |
| View all company employees / attendance / leave / payroll | Yes | Own records only |
| Manage leave types (`/api/leave-types`) | Yes | Read-only |
| Approve / reject leave requests | Yes | No |
| Submit leave requests | No (requires `employeeId`) | Yes |
| Clock in / clock out | No (requires `employeeId`) | Yes |
| Run monthly payroll | Yes | No |
| Submit resignation request | No | Yes |
| List / review resignation requests | Yes | No |
| Update company settings (name, timezone, currency) | Yes | No |
| Ask IntelliHR Copilot (`/api/ai/ask`) | Yes | Yes |

---

## 3. Data Model

All collections live in MongoDB via Mongoose schemas under `backend/src/models/`.

```mermaid
erDiagram
    Company ||--o{ User : "companyId"
    Company ||--o{ Employee : "companyId"
    Company ||--o{ LeaveType : "companyId"
    Company ||--o{ Conversation : "companyId"
    User |o--o| Employee : "employeeId / userId"
    Employee ||--o{ Attendance : "employeeId"
    Employee ||--o{ LeaveRequest : "employeeId"
    LeaveType ||--o{ LeaveRequest : "leaveTypeId"
    Employee ||--o{ Payroll : "employeeId"
    Employee ||--o{ ResignationRequest : "employeeId"
```

### Collection Reference

| Model | File | Key Fields | Indexes |
| --- | --- | --- | --- |
| `Company` | `backend/src/models/Company.ts` | `companyId`, `name`, `settings.timezone` (`Africa/Lagos`), `settings.currency` (`NGN`) | `companyId` (unique) |
| `User` | `backend/src/models/User.ts` | `name`, `email`, `phone`, `companyId`, `passwordHash`, `passwordResetTokenHash`, `passwordResetExpires`, `role` (`hr` \| `employee`), `profileCompleted`, `isActive`, `employeeId` | `email` (unique), `companyId` |
| `Employee` | `backend/src/models/Employee.ts` | `name`, `email`, `userId`, `companyId`, `phone`, `address`, `position`, `department`, `salary`, `hireDate`, `status` (`active` \| `invited` \| `inactive` \| `terminated`), `invitationToken`, `invitationExpires`, `promotions[]`, `transfers[]`, `warnings[]`, `suspensions[]`, `termination`, `performanceRating` (1–5), `photoUrl` | `{ companyId, email }` (unique), `companyId`, `invitationToken` |
| `Attendance` | `backend/src/models/Attendance.ts` | `employeeId`, `companyId`, `date`, `checkIn`, `checkOut`, `status` (`present` \| `absent` \| `late` \| `half-day`) | `companyId` |
| `LeaveType` | `backend/src/models/LeaveType.ts` | `companyId`, `name`, `allowedDays` (`-1` = unlimited), `carryOver`, `requiresApproval` | `{ companyId, name }` (unique), `companyId` |
| `LeaveRequest` | `backend/src/models/LeaveRequest.ts` | `employeeId`, `companyId`, `leaveTypeId`, `startDate`, `endDate`, `reason`, `status` (`pending` \| `approved` \| `rejected` \| `cancelled`), `approvedBy` | `companyId` |
| `Payroll` | `backend/src/models/Payroll.ts` | `employeeId`, `companyId`, `month` (1–12), `year`, `grossSalary`, `deductions.{tax, pension, loan}`, `bonuses`, `netSalary`, `payslipUrl`, `generatedAt` | `companyId` |
| `ResignationRequest` | `backend/src/models/ResignationRequest.ts` | `companyId`, `employeeId`, `userId`, `reason`, `lastWorkingDay`, `status` (`pending` \| `approved` \| `rejected`), `reviewedBy` | `companyId` |
| `Conversation` | `backend/src/models/Conversation.ts` | `companyId`, `userQuestion`, `aiAnswer`, `timestamp` | `companyId` |

---

## 4. Backend Architecture (`backend/`)

```text
backend/src/
├── app.ts                  # Express bootstrap, env checks, CORS, static mounts, route registration, MongoDB startup
├── seedNigeria.ts          # Idempotent Nigerian demo tenant seeder (Kinetic People Solutions Ltd)
├── middleware/
│   ├── auth.ts             # authenticateJWT, requireRoles, AuthenticatedRequest
│   └── upload.ts           # Multer disk storage for /public/uploads (5MB limit, image/* filter)
├── models/                 # 9 Mongoose schemas
├── routes/                 # 8 Express routers mounted under /api/*
├── controllers/            # Request validation, business logic, PDF generation, webhook triggers
├── services/
│   ├── n8nService.ts       # N8nWebhookService: outbound webhook dispatcher with optional shared secret
│   ├── emailService.ts     # Thin wrapper delegating invite & password reset emails to N8nService
│   ├── leavePolicyService.ts # Ensures default 21-day Annual Leave policy per company
│   ├── aiService.ts        # Legacy direct OpenAI tool-calling service (currently unused)
│   └── notificationService.ts # Legacy direct Email/Twilio/Slack notifier (currently unused)
└── tests/
    └── api.test.ts         # Jest + Supertest + mongodb-memory-server tests (documents & photo upload)
```

### Startup & Configuration
- In `NODE_ENV=production`, `app.ts` refuses to boot unless `JWT_SECRET`, `MONGODB_URI` (with an explicit database name in the path), `FRONTEND_URL`, and `CORS_ORIGIN` (or `FRONTEND_URL`) are configured.
- Generated payslips are written to `backend/public/payslips/` and served at `/payslips`. Uploaded employee photos are written to `backend/public/uploads/` and served at `/uploads`.

---

## 5. Frontend Architecture (`frontend/`)

```text
frontend/src/
├── main.tsx                # React 18 root mount
├── App.tsx                 # Route definitions wrapped in ToastProvider & BrowserRouter
├── services/
│   ├── api.ts              # Axios client (VITE_API_URL || '/api'), JWT request interceptor, typed domain methods
│   └── auth.ts             # Session persistence in localStorage (intellihr_token, intellihr_user) & auth calls
├── utils/
│   └── currency.ts         # NGN currency formatters (formatNaira, formatCompactNaira)
├── layouts/
│   └── DashboardLayout.tsx # Re-export of components/Layout
├── components/
│   ├── Layout.tsx          # Authenticated shell: Sidebar + Header + main content + floating AIWidget
│   ├── Sidebar.tsx         # Role-aware navigation, current user summary, Sign Out
│   ├── Header.tsx          # Sticky top bar, page title, role mode badge, avatar
│   ├── PrivateRoute.tsx    # Auth & allowedRoles route guard
│   ├── AIWidget.tsx        # Floating IntelliHR Copilot chat drawer
│   ├── Common/StatCard.tsx # KPI card component
│   ├── employees/InviteEmployeeModal.tsx
│   └── ui/                 # Reusable primitives: Avatar, Button, Card, Input/Select/Textarea, Modal, SkeletonLoader, Table, Toast
└── pages/
    ├── Landing.tsx         # Public marketing page (/)
    ├── Login.tsx           # Sign-in (/login)
    ├── Signup.tsx          # HR company registration (/signup)
    ├── ForgotPassword.tsx  # Password reset request (/forgot-password)
    ├── ResetPassword.tsx   # Password reset completion (/reset-password)
    ├── EmployeeRegister.tsx# Invite token verification & activation (/register/employee)
    ├── Dashboard.tsx       # Role-aware overview, KPIs, charts, HR pending leave queue (/dashboard)
    ├── Employees.tsx       # HR directory, search/filter, edit, invite, lifecycle actions (/employees)
    ├── Attendance.tsx      # Clock in/out station, monthly heatmap, timesheet table (/attendance)
    ├── LeaveRequests.tsx   # Employee leave form + HR approval queue (/leaves)
    ├── LeaveTypes.tsx      # HR leave policy CRUD (/leave-types)
    ├── Payroll.tsx         # Monthly payroll ledger, payslip links, HR payroll runner (/payroll)
    └── Profile.tsx         # Personal details, HR company settings, password change, resignation form (/profile)
```

### Frontend Authentication Flow
1. `Login`, `Signup`, and `ResetPassword` call `saveSession()` to store `intellihr_token` and `intellihr_user` in `localStorage`.
2. `apiClient` attaches `Authorization: Bearer <token>` on every outbound request via an Axios request interceptor.
3. `PrivateRoute` checks `localStorage` for token/user presence and enforces `allowedRoles` (`['hr']` on `/employees` and `/leave-types`).

---

## 6. Deployment Topology

### Local Development (`docker-compose.yml`)
- Runs `mongo:latest` on port `27017` and `docker.n8n.io/n8nio/n8n:latest` on port `5678` on a shared `intellihr-network` bridge.
- Backend runs via `npm run dev` on port `5000`; Frontend runs via Vite on port `3000` with dev proxy rules for `/api` and `/payslips`.

### Production (`render.yaml`)
- **`intellihr-api`** (Node 20 Web Service, `rootDir: backend`): Builds with `npm ci --include=dev && npm run build` and starts with `npm start`. Connects to MongoDB Atlas and external n8n webhooks.
- **`intellihr-web`** (Static Site, `rootDir: frontend`): Builds `dist/` with `VITE_API_URL` pointing to `intellihr-api`, with SPA rewrite `/* -> /index.html`.
