# IntelliHR n8n Workflows Guide

IntelliHR uses a **webhook-only** integration pattern with n8n (`backend/src/services/n8nService.ts`). The backend never uses the n8n REST API (`N8N_API_KEY` is not required); instead, it POSTs tenant-scoped JSON payloads to n8n Webhook trigger URLs.

## Configuration

Each workflow URL is resolved by `N8nWebhookService.getWebhookUrl(envKey, defaultPath)`:
1. Uses the explicit `N8N_*_WEBHOOK_URL` environment variable if set.
2. Otherwise combines `N8N_WEBHOOK_BASE_URL` (default `http://localhost:5678/webhook`) with the default path.

If `N8N_WEBHOOK_SECRET` is configured, the backend injects `"secret": "<value>"` into the top-level JSON body of every outbound webhook call.

> **Important**: None of the bundled JSON templates in `n8n/` currently include an `IF` node verifying `secret`. Before deploying to production, add a validation step immediately after each Webhook node (or migrate to HTTP header authentication).

---

## Workflow Inventory

| Template File | Webhook Path | Backend Env Variable | Triggered By | Status / Notes |
| --- | --- | --- | --- | --- |
| `employee-invitation-workflow.json` | `POST /invite-employee` | `N8N_EMPLOYEE_INVITE_WEBHOOK_URL` | `EmployeeController.inviteEmployee` | Active integration; sends SMTP invite email. |
| `password-reset-workflow.json` | `POST /password-reset` | `N8N_PASSWORD_RESET_WEBHOOK_URL` | `AuthController.forgotPassword` | Active integration; sends SMTP reset email. |
| `leave-notification-workflow.json` | `POST /leave-notification` | `N8N_LEAVE_NOTIFICATION_WEBHOOK_URL` | `LeaveController.submitRequest` | Active integration; has relative URL / HTML-escaping caveats. |
| `payroll-workflow.json` | `POST /payroll-trigger` | `N8N_PAYROLL_WEBHOOK_URL` | `PayrollController.runPayroll` | Active integration; uses non-standard `pdfKit` node & missing `=` expression prefix. |
| `slack-alerts-workflow.json` | `POST /slack-alerts` | `N8N_SLACK_WEBHOOK_URL` | `EmployeeController.createEmployee` | Active integration; hardcoded placeholder Slack channel ID. |
| `intellihr-copilot-workflow.json` | `POST /intellihr-copilot` | `N8N_COPILOT_WEBHOOK_URL` | `AiController.ask` | Active integration; calls OpenAI `gpt-4o-mini` (no DB tools). |
| `email-digest-workflow.json` | `POST /email-digest` | `N8N_EMAIL_DIGEST_WEBHOOK_URL` | *Not called by backend* | Helper `triggerEmailDigest` exists, no caller/scheduler yet. |
| `attendance-reminder-workflow.json` | `POST /attendance-reminder` | `N8N_ATTENDANCE_REMINDER_WEBHOOK_URL` | *Not called by backend* | Helper `triggerAttendanceReminder` exists; template fetches report but sends no reminder. |
| `whatsapp-agent-workflow.json` | `POST /whatsapp-webhook` | *Inbound from Twilio* | External (Twilio) | Broken auth & hardcoded `localhost:5000` URL. |

---

## Payload Contracts & Details

### 1. Employee Invitation (`employee-invitation-workflow.json`)
- **Path**: `/webhook/invite-employee`
- **Backend Payload**:
  ```json
  {
    "secret": "optional",
    "email": "employee@company.com",
    "name": "Jane Doe",
    "company": "Acme Ltd",
    "inviteUrl": "https://app.example.com/register/employee?token=..."
  }
  ```
- **Flow**: Webhook -> `emailSend` (`people@intellihr.com`) -> `respondToWebhook` (`{"success":true}`).

### 2. Password Reset (`password-reset-workflow.json`)
- **Path**: `/webhook/password-reset`
- **Backend Payload**:
  ```json
  {
    "secret": "optional",
    "email": "user@company.com",
    "name": "Jane Doe",
    "resetToken": "<raw-hex-token>",
    "resetUrl": "https://app.example.com/reset-password?token=...&email=..."
  }
  ```
- **Flow**: Webhook -> `emailSend` (`security@intellihr.com`) -> `respondToWebhook` (`{"success":true}`).

### 3. Leave Request Notification (`leave-notification-workflow.json`)
- **Path**: `/webhook/leave-notification`
- **Backend Payload**:
  ```json
  {
    "secret": "optional",
    "companyId": "co_...",
    "requestId": "...",
    "employeeId": "...",
    "employeeName": "Jane Doe",
    "employeeEmail": "jane@company.com",
    "leaveType": "Annual Leave",
    "startDate": "2026-05-01T00:00:00.000Z",
    "endDate": "2026-05-05T00:00:00.000Z",
    "reason": "Family vacation",
    "hrEmails": ["hr@company.com"]
  }
  ```
- **Flow**: Webhook -> Code node (fans out one item per `hrEmail`) -> `emailSend` -> `respondToWebhook`.
- **Caveats**:
  - Generates relative links (`/api/leave/:id/approve` and `/api/leave/:id/reject`), which are not clickable from email and point to authenticated `PUT` API endpoints rather than the frontend `/leaves` page.
  - Interpolates `employeeName` and `reason` into HTML without escaping.

### 4. Payroll Processing (`payroll-workflow.json`)
- **Path**: `/webhook/payroll-trigger`
- **Backend Payload**:
  ```json
  {
    "secret": "optional",
    "month": 5,
    "year": 2026,
    "companyId": "co_...",
    "records": [
      {
        "employeeId": "...",
        "name": "Tunde Adebayo",
        "email": "tunde@company.com",
        "grossSalary": 1450000,
        "deductions": { "tax": 174000, "pension": 116000, "loan": 0 },
        "bonuses": 500,
        "netSalary": 1160500
      }
    ]
  }
  ```
- **Flow**: Webhook -> Code node (validates `companyId` and maps `records`) -> `pdfKit` node -> Gmail node.
- **Caveats**:
  - Uses `n8n-nodes-base.pdfKit`, which is not a built-in n8n core node.
  - Gmail node's `message` field (`"Hello {{ $json.name }}, your payslip is attached."`) is missing the leading `=` expression prefix, so n8n sends the literal template string.

### 5. IntelliHR Copilot (`intellihr-copilot-workflow.json`)
- **Path**: `/webhook/intellihr-copilot`
- **Backend Payload**:
  ```json
  {
    "secret": "optional",
    "companyId": "co_...",
    "question": "Why was payroll higher this month?",
    "user": { "id": "...", "name": "...", "email": "...", "role": "hr", "employeeId": "..." },
    "recentHistory": [{ "userQuestion": "...", "aiAnswer": "...", "timestamp": "..." }]
  }
  ```
- **Flow**: Webhook -> Code node (builds OpenAI `messages` array) -> HTTP Request (`POST https://api.openai.com/v1/chat/completions` with `OPENAI_API_KEY` env var in n8n) -> Code node (extracts `answer`) -> `respondToWebhook`.
- **Caveats**:
  - `jsonBody` interpolates `{{$json.messages}}` directly without `JSON.stringify($json.messages)`.
  - Does not have database query tools, so it cannot inspect live payroll, attendance, or leave figures unless you add backend tool calls.

### 6. Slack New Hire Alert (`slack-alerts-workflow.json`)
- **Path**: `/webhook/slack-alerts`
- **Backend Payload**: `{ "secret": "optional", "employee": { ... } }`
- **Caveats**: Hardcodes `channelId: "C0123456789"` globally rather than routing per tenant.

### 7. Tenant Leave Digest (`email-digest-workflow.json`)
- **Path**: `/webhook/email-digest`
- **Expected Payload**: `{ "companyId": "...", "hrEmail": "...", "requests": [...] }`
- **Caveats**: Not triggered by any backend route or cron yet. Computes `shouldSend: pending.length > 0` in the Code node, but has no `IF` node before the Gmail node, so it sends empty digests when 0 requests are pending.

### 8. Attendance Reminder (`attendance-reminder-workflow.json`)
- **Path**: `/webhook/attendance-reminder`
- **Flow**: Webhook -> HTTP Request (`GET $env.INTELLIHR_API_URL/api/attendance/report` using undocumented `$env.INTELLIHR_SERVICE_TOKEN`) -> `respondToWebhook`.
- **Caveats**: Not triggered by the backend and does not send any actual reminder notification after fetching the report.

### 9. WhatsApp AI Assistant (`whatsapp-agent-workflow.json`)
- **Path**: `/webhook/whatsapp-webhook` (inbound Twilio webhook)
- **Caveats**:
  - Calls `http://localhost:5000/api/ai/ask` with no `Authorization` header (will fail with `401`).
  - Contains an orphaned, unconnected `OpenAI Agent Query` node.
  - Interpolates `{{ $json.body.Body }}` directly into JSON body string (breaks on quotes/newlines).
