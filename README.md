# IntelliHR

IntelliHR is a multi-tenant HR and payroll SaaS platform built with React, TypeScript, Tailwind CSS, Node.js, Express, MongoDB, Mongoose, n8n, and OpenAI.

Each company is created by an HR Manager during signup. All business data is scoped by `companyId`, which is issued in the JWT and applied to backend queries for employees, attendance, leave, payroll, profiles, and AI conversations.

## Tenant Rules

- Only two roles exist: `hr` and `employee`.
- There is no admin role.
- No seed data or default users are created automatically at startup (an optional idempotent demo seed is available via `npm run seed:nigeria`).
- Employees cannot sign up directly.
- HR Managers create companies through `/signup`.
- Employees join only from HR-generated invitation links.
- Every tenant-owned query must include `companyId` from the authenticated user.
- Employees can only access their own attendance, leave, payroll, and profile data.

## Stack

- Frontend: React, TypeScript, Vite, Tailwind CSS, Recharts, Lucide React
- Backend: Node.js, TypeScript, Express
- Database: MongoDB and Mongoose
- Automation: n8n workflow templates
- AI: OpenAI API

## Project Structure

```text
backend/   Express API, models, controllers, routes, services
frontend/  React app, pages, layout, reusable UI components
n8n/       Importable workflow JSON templates
docs/      Architecture, API reference, n8n guide, and codebase review
```

## Documentation

- [Architecture Guide](docs/ARCHITECTURE.md) — system topology, multi-tenancy, RBAC matrix, data models, and frontend/backend structure
- [API Reference](docs/API_REFERENCE.md) — complete REST API endpoints, auth requirements, payloads, and responses
- [n8n Workflows Guide](docs/N8N_WORKFLOWS.md) — webhook contracts, environment variables, and template caveats
- [Codebase Review](docs/CODEBASE_REVIEW.md) — full-stack security, bug, and maintainability audit with prioritized remediation roadmap

## Environment

Create `backend/.env` from `backend/.env.example`.

```env
PORT=5000
NODE_ENV=development
MONGODB_URI=mongodb://127.0.0.1:27017/intellihr
JWT_SECRET=replace_with_a_strong_jwt_secret
OPENAI_API_KEY=your_openai_api_key_here
FRONTEND_URL=http://localhost:3000
CORS_ORIGIN=http://localhost:3000

N8N_WEBHOOK_BASE_URL=http://localhost:5678/webhook
N8N_WEBHOOK_SECRET=replace_with_optional_shared_webhook_secret
N8N_PAYROLL_WEBHOOK_URL=http://localhost:5678/webhook/payroll-trigger
N8N_EMPLOYEE_INVITE_WEBHOOK_URL=http://localhost:5678/webhook/invite-employee
N8N_PASSWORD_RESET_WEBHOOK_URL=http://localhost:5678/webhook/password-reset
N8N_ATTENDANCE_REMINDER_WEBHOOK_URL=http://localhost:5678/webhook/attendance-reminder
N8N_EMAIL_DIGEST_WEBHOOK_URL=http://localhost:5678/webhook/email-digest
N8N_LEAVE_NOTIFICATION_WEBHOOK_URL=http://localhost:5678/webhook/leave-notification
N8N_SLACK_WEBHOOK_URL=http://localhost:5678/webhook/slack-alerts
N8N_COPILOT_WEBHOOK_URL=http://localhost:5678/webhook/intellihr-copilot

GMAIL_USER=
GMAIL_PASS=
TWILIO_ACCOUNT_SID=
TWILIO_AUTH_TOKEN=
TWILIO_WHATSAPP_NUMBER=
SLACK_INCOMING_WEBHOOK_URL=
```

For a separate deployed frontend, set `frontend/.env`:

```env
VITE_API_URL=https://your-api-domain.com/api
```

For a same-origin deployment, keep `VITE_API_URL=/api`.

## Run Locally

Start MongoDB and n8n:

```bash
docker-compose up -d
```

Install and run the backend:

```bash
cd backend
npm install
npm run dev
```

Install and run the frontend:

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:3000`.

## Fresh Database

To start from an empty local database, drop the `intellihr` database directly in MongoDB before signing up the first HR Manager.

Example:

```bash
mongosh mongodb://127.0.0.1:27017/intellihr --eval "db.dropDatabase()"
```

After that, create the first company through `/signup`.

## Nigerian Demo Data

You can populate a database with Nigerian demo data for review:

```bash
cd backend
npm run seed:nigeria
```

The seed is idempotent and company-scoped. It creates:

- Company: `Kinetic People Solutions Ltd`
- HR login: `hr@kineticpeople.ng / HrDemo123!`
- 12 Nigerian employee records across Engineering, People Operations, Finance, Sales, Operations, Product, Legal, Design, Analytics, and Customer Success
- Employee user accounts with password `Employee123!`
- Recent attendance records
- Current-month payroll in NGN
- Annual Leave policy: 21 days per staff with carry-over enabled
- A few sample Annual Leave requests

Override seed settings with env vars:

```env
SEED_COMPANY_ID=co_ng_demo
SEED_COMPANY_NAME=Kinetic People Solutions Ltd
SEED_HR_PASSWORD=HrDemo123!
SEED_EMPLOYEE_PASSWORD=Employee123!
```

## First Use Flow

1. Visit `/signup`.
2. Create an HR Manager account with a company name.
3. The backend creates a `Company` and an HR `User` with the same `companyId`.
4. The HR Manager is logged in automatically.
5. Go to Employees and invite employees by email.
6. Employees register through `/register/employee?token=...`.
7. Employee accounts are created with role `employee` and the same `companyId`.

## Authentication Routes

- `POST /api/auth/signup` creates a company and HR user.
- `POST /api/auth/login` returns a JWT containing `userId`, `companyId`, and `role`.
- `POST /api/auth/forgot-password` creates a reset token and triggers n8n email delivery.
- `POST /api/auth/reset-password` updates the password from a reset token.
- `POST /api/auth/change-password` changes the current user's password.
- `GET /api/auth/me` returns the authenticated user.

## Employee Routes

- `GET /api/employees` returns all company employees for HR, or the employee's own record.
- `POST /api/employees/invite` invites an employee. HR only.
- `GET /api/employees/invite/verify?token=...` validates an invitation token.
- `POST /api/employees/register` activates an invited employee.
- `PUT /api/employees/:id` updates a company employee. HR only.
- `DELETE /api/employees/:id` soft-deletes a company employee. HR only.
- `POST /api/employees/:id/promote` records a promotion. HR only.
- `POST /api/employees/:id/transfer` records a department transfer. HR only.
- `POST /api/employees/:id/warning` records a warning. HR only.
- `POST /api/employees/:id/suspend` records a suspension. HR only.
- `POST /api/employees/:id/terminate` terminates employment. HR only.
- `POST /api/employees/resign` submits a resignation request. Employee only.

## Leave, Attendance, Payroll, Profile

- Leave types: `GET`, `POST`, `PUT`, `DELETE /api/leave-types`. HR only.
- Leave requests: `/api/leave/request`, `/api/leave/my-requests`, `/api/leave/pending`, `/api/leave/:id/approve`, `/api/leave/:id/reject`.
- Attendance: `/api/attendance/checkin`, `/api/attendance/checkout`, `/api/attendance/report`.
- Payroll: `GET /api/payroll`, `POST /api/payroll/run`.
- Profile: `GET /api/profile`, `PUT /api/profile`, `POST /api/profile/change-password`.

## Frontend Routes

Public:

- `/`
- `/login`
- `/signup`
- `/forgot-password`
- `/reset-password`
- `/register/employee`

Protected:

- `/dashboard`
- `/employees` HR only
- `/attendance`
- `/leaves`
- `/leave-types` HR only
- `/payroll`
- `/profile`

## n8n Workflows

Import workflow templates from `n8n/`:

- `employee-invitation-workflow.json`
- `password-reset-workflow.json`
- `payroll-workflow.json`
- `attendance-reminder-workflow.json`
- `leave-notification-workflow.json`
- `intellihr-copilot-workflow.json`
- `email-digest-workflow.json`
- `slack-alerts-workflow.json`
- `whatsapp-agent-workflow.json`

IntelliHR triggers n8n through workflow webhooks only. 

Recommended webhook paths:

- Payroll processing: `/payroll-trigger`
- Employee invitation: `/invite-employee`
- Password reset: `/password-reset`
- Attendance reminder: `/attendance-reminder`
- Leave request notification: `/leave-notification`
- Leave digest: `/email-digest`
- Slack new employee alert: `/slack-alerts`
- IntelliHR Copilot: `/intellihr-copilot`

If `N8N_WEBHOOK_SECRET` is set, the backend includes it in the webhook JSON body as `secret`. Add an IF node after each n8n Webhook node to compare that value before continuing.

The payroll and digest workflows expect tenant-scoped payloads from the backend. Do not configure n8n workflows to fetch global employee or leave data.

## Build

Backend:

```bash
cd backend
npm run build
```

Frontend:

```bash
cd frontend
npm run build
```

## Deployment Checklist

- Set `NODE_ENV=production` for the backend.
- Set `JWT_SECRET`, `MONGODB_URI`, `FRONTEND_URL`, and `CORS_ORIGIN`; the backend refuses to start in production without them.
- Set `VITE_API_URL` in the frontend if the API is hosted on a different domain.
- Configure n8n webhook URLs for invitation emails, password reset emails, payroll, leave notifications, attendance reminders, digests, and IntelliHR Copilot.
- Do not set or rely on `N8N_API_KEY`; IntelliHR uses webhook triggers, not the n8n REST API.
- Run `npm ci` in both `backend/` and `frontend/` during deployment.
- Run `npm run build` in both apps before release.
- Do not deploy local `.env` files.

## Render Deployment

This repo includes `render.yaml` for Blueprint deploys. If configuring services manually, use these settings.

Backend web service:

- Root directory: `backend`
- Build command: `npm ci --include=dev && npm run build`
- Start command: `npm start`
- Required env vars: `NODE_ENV=production`, `MONGODB_URI`, `JWT_SECRET`, `FRONTEND_URL`, `CORS_ORIGIN`
- Recommended env var: `NODE_VERSION=20`

MongoDB Atlas setup for Render:

- Use a MongoDB Atlas connection string, not `mongodb://127.0.0.1:27017/...`.
- Add a database user with read/write access.
- URL-encode special characters in the database password.
- In Atlas Network Access, allow Render outbound access. For a quick deploy, add `0.0.0.0/0`; tighten this later if your plan supports stable outbound IPs.
- Include the database name in the URI, for example `mongodb+srv://USER:PASSWORD@cluster.xxxxx.mongodb.net/intellihr?retryWrites=true&w=majority`.

Frontend static site:

- Root directory: `frontend`
- Service type: Static Site, or Blueprint `type: web` with `runtime: static`
- Build command: `npm ci --include=dev && npm run build`
- Publish directory: `dist`
- Env var: `VITE_API_URL=https://your-backend-domain.onrender.com/api`
- Rewrite rule: `/* -> /index.html`

The `--include=dev` flag matters because TypeScript, Vite, and `@types/*` packages are build-time dependencies.

## Testing Notes

The TypeScript builds are the primary verification path currently. The backend test script expects Jest from `backend/node_modules`; run `npm install` in `backend/` before `npm test`.

## Security Notes

- Use a strong `JWT_SECRET` in every environment.
- Keep `OPENAI_API_KEY` and webhook secrets out of source control.
- Do not add seed users or shared demo accounts.
- Do not introduce an `admin` role.
- Keep all tenant-owned database reads and writes scoped by `companyId`.
