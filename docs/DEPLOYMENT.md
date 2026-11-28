# IntelliHR Deployment Guide

## Environment Configuration

### Local Development (`backend/.env`)
Copy `backend/.env.example` to `backend/.env`. Local defaults use:
```env
FRONTEND_URL=http://localhost:3000
CORS_ORIGIN=http://localhost:3000
STORAGE_DRIVER=local
```

### Deployed Domain Example (Render / Vercel)
When deploying the frontend and backend on separate origins:
```env
NODE_ENV=production
FRONTEND_URL=https://intellihr-web.onrender.com
CORS_ORIGIN=https://intellihr-web.onrender.com
MONGODB_URI=mongodb+srv://USER:PASSWORD@cluster.xxxxx.mongodb.net/intellihr?retryWrites=true&w=majority
JWT_SECRET=<strong-random-secret>
N8N_WEBHOOK_BASE_URL=https://your-n8n-host.com/webhook
N8N_WEBHOOK_SECRET=<shared-webhook-secret>
```
And on the frontend static site:
```env
VITE_API_URL=https://intellihr-api.onrender.com/api
```

## Object Storage Requirement (`STORAGE_DRIVER=s3`)

> **Important**: `backend/public/payslips/` and `backend/public/uploads/` are **development-only** local directories (and are git-ignored). On ephemeral-disk hosting platforms such as Render, files written to local disk are wiped on every restart or redeploy.

Before running in production:
1. Provision an S3-compatible bucket (AWS S3, Cloudflare R2, DigitalOcean Spaces, etc.).
2. Wire an S3 SDK client into `S3StorageStub` in `backend/src/services/storageService.ts`.
3. Set `STORAGE_DRIVER=s3` along with `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, and (if non-AWS) `S3_ENDPOINT`.

## Render Blueprint (`render.yaml`)
- **Backend (`intellihr-api`)**: `npm ci --include=dev && npm run build`, start `npm start`, Node 20.
- **Frontend (`intellihr-web`)**: `npm ci --include=dev && npm run build`, publish `dist/`, SPA rewrite `/* -> /index.html`.

## Pre-Release Checklist
- Run `npm run build` in both `backend/` and `frontend/`.
- Run `npm test` in both `backend/` and `frontend/`.
- Run any applicable one-time migrations documented in [docs/MIGRATION.md](MIGRATION.md).
- Configure `N8N_WEBHOOK_SECRET` identically in the backend and n8n environment.
