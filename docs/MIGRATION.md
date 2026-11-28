# IntelliHR Migration Guide

Run these one-time migrations when upgrading an existing IntelliHR deployment to include the security and functional hardening changes.

## 1. Backfill / Cleanup `Conversation.userId` (H2)

Legacy `Conversation` documents stored only `companyId` without `userId`. To prevent cross-user leakage of historical HR Copilot conversations, orphan records without `userId` are deleted.

```bash
cd backend
npm run build
node dist/scripts/backfillConversationUserId.js
```

## 2. Normalize `Attendance.date` to `YYYY-MM-DD` Strings (L3)

`Attendance.date` is now stored as a normalized `YYYY-MM-DD` string in the company's timezone with a unique index on `{ companyId: 1, employeeId: 1, date: 1 }`.

Before creating the unique index on an existing database with legacy `Date` objects, run:

```bash
cd backend
npm run build
node dist/scripts/normalizeAttendanceDate.js
```

If duplicate attendance rows exist for the same `(companyId, employeeId, date)` after normalization, deduplicate them before index creation.

## 3. Payslips & Uploads `.gitignore` and Object Storage Migration (L2 / M1)

Generated PDFs under `backend/public/payslips/` and uploaded photos under `backend/public/uploads/` are no longer tracked in Git (only `.gitkeep` placeholders remain).

For existing production environments:
1. Copy any existing payslip PDFs and employee photos from `backend/public/payslips/` and `backend/public/uploads/` into your S3-compatible object storage bucket under the `payslips/` and `uploads/` prefixes.
2. Enable `STORAGE_DRIVER=s3` (see [docs/DEPLOYMENT.md](DEPLOYMENT.md)).
