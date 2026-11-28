# IntelliHR n8n Workflows Guide

IntelliHR uses a **webhook-only** integration pattern with n8n (`backend/src/services/n8nService.ts`). The backend never uses the n8n REST API (`N8N_API_KEY` is not required); instead, it POSTs tenant-scoped JSON payloads to n8n Webhook trigger URLs.

## Configuration & Webhook Authentication (H4)

Each workflow URL is resolved by `N8nWebhookService.getWebhookUrl(envKey, defaultPath)`:
1. Uses the explicit `N8N_*_WEBHOOK_URL` environment variable if set.
2. Otherwise combines `N8N_WEBHOOK_BASE_URL` (default `http://localhost:5678/webhook`) with the default path.

### Shared Secret Header (`X-Webhook-Secret`)
- When `N8N_WEBHOOK_SECRET` is configured, `N8nWebhookService` sends:
  - HTTP header: `X-Webhook-Secret: <N8N_WEBHOOK_SECRET>`
  - Body field: `"secret": "<N8N_WEBHOOK_SECRET>"` (retained for backward compatibility)
- If `N8N_WEBHOOK_SECRET` is unset, the backend logs a single startup/dispatch warning.

### Standard IF-Node Guard in Every Template
Every workflow in `n8n/*.json` begins with:
1. **Webhook node** (`responseMode: "responseNode"`)
2. **Verify Webhook Secret (`n8n-nodes-base.if`)** comparing `={{ $json.headers['x-webhook-secret'] }}` equals `={{ $env.N8N_WEBHOOK_SECRET }}`
3. **False branch** -> **Unauthorized Response (`n8n-nodes-base.respondToWebhook`)** returning HTTP `401` with `{"error":"Unauthorized"}`.

---

## Workflow Inventory

| Template File | Webhook Path | Backend Env Variable | Triggered By | Notes |
| --- | --- | --- | --- | --- |
| `employee-invitation-workflow.json` | `POST /invite-employee` | `N8N_EMPLOYEE_INVITE_WEBHOOK_URL` | `EmployeeController.inviteEmployee` | Verified via `X-Webhook-Secret`; sends SMTP invite email. |
| `password-reset-workflow.json` | `POST /password-reset` | `N8N_PASSWORD_RESET_WEBHOOK_URL` | `AuthController.forgotPassword` | Verified via `X-Webhook-Secret`; sends SMTP reset email. |
| `leave-notification-workflow.json` | `POST /leave-notification` | `N8N_LEAVE_NOTIFICATION_WEBHOOK_URL` | `LeaveController.submitRequest` | HTML-escapes user fields and links to `${frontendUrl}/leaves?focus=<id>`. |
| `payroll-workflow.json` | `POST /payroll-trigger` | `N8N_PAYROLL_WEBHOOK_URL` | `PayrollController.runPayroll` | Sends payroll notification email; PDFs are generated and served by IntelliHR's authenticated `/api/payroll/:id/payslip` endpoint. |
| `slack-alerts-workflow.json` | `POST /slack-alerts` | `N8N_SLACK_WEBHOOK_URL` | `EmployeeController.createEmployee` | Routes to tenant `channel` (`Company.settings.slackChannel`, default `#hr-alerts`). |
| `intellihr-copilot-workflow.json` | `POST /intellihr-copilot` | `N8N_COPILOT_WEBHOOK_URL` | `AiController.ask` | Stateless workflow calling OpenAI `gpt-4o-mini` with `JSON.stringify($json.messages)` using backend-supplied `recentHistory`. |
| `email-digest-workflow.json` | `POST /email-digest` | `N8N_EMAIL_DIGEST_WEBHOOK_URL` | Optional scheduler / manual | Gates Gmail send behind `Should Send Digest` (`shouldSend === true`). |
| `attendance-reminder-workflow.json` | `POST /attendance-reminder` | `N8N_ATTENDANCE_REMINDER_WEBHOOK_URL` | Optional scheduler / manual | Fetches attendance report using `$env.INTELLIHR_SERVICE_TOKEN`. |
| `whatsapp-agent-workflow.json` | `POST /whatsapp-webhook` | Inbound webhook | External (Twilio / proxy) | Routes safely to the IntelliHR Copilot n8n webhook with `X-Webhook-Secret` and `JSON.stringify(...)` payload encoding. |

---

## Workflow Design Decisions

- **Payroll PDFs (`payroll-workflow.json`)**: PDF generation is handled exclusively by the IntelliHR backend (`PayrollController.runPayroll` + `StorageService`) and downloaded via authenticated `GET /api/payroll/:id/payslip`. The non-existent `n8n-nodes-base.pdfKit` node was removed; the n8n workflow notifies employees by email with a summary and portal link.
- **Stateless Copilot (`intellihr-copilot-workflow.json`)**: The Copilot workflow is intentionally stateless and does not hold database credentials or DB tools. The backend supplies per-user `recentHistory` (scoped by `{ companyId, userId }`) in the webhook payload.
- **WhatsApp Assistant (`whatsapp-agent-workflow.json`)**: Rather than making an unauthenticated call to `http://localhost:5000/api/ai/ask`, this workflow verifies `X-Webhook-Secret` and forwards the sanitized `JSON.stringify(...)` payload to `N8N_COPILOT_WEBHOOK_URL` with the shared secret header.
- **Per-Tenant Slack Channel (`slack-alerts-workflow.json`)**: `Company.settings.slackChannel` (default `#hr-alerts`) is passed by `EmployeeController.createEmployee` in `body.channel` so each company posts to its own channel.
