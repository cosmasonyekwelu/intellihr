# IntelliHR Testing Guide

## Test Stack
- **Backend**: Jest + `ts-jest` + Supertest + `mongodb-memory-server` (in-memory MongoDB for deterministic, self-contained integration tests).
- **Frontend**: Node native test runner (`node --test src/tests/*.test.ts`) for utility and validation unit tests (`formatCurrency`, `validatePassword`).

## Running Tests

### Backend
```bash
cd backend
npm test                  # Run all Jest suites
npm run test:watch        # Watch mode
npm run test:coverage     # Run with line/branch coverage report
```

### Frontend
```bash
cd frontend
npm test                  # Run frontend unit tests
```

## Integration Test Architecture (`backend/src/tests/`)
- `api.test.ts`: Tests PDF document generation (`offer-letter`, `contract`) with sanitized `Content-Disposition` headers and authenticated photo upload/streaming using real signed JWTs (no mocked auth middleware).
- `securityFixes.test.ts`: Verifies C2 (authenticated payslips/photos & cross-tenant 404), H1 (leave reject + 400 on non-pending), H2 (per-user AI conversation scoping), H3 (terminated user JWT 401 & login 403), H5 (ReDoS search safety & SVG upload 400), and H6 (Helmet headers & login rate limiting 429).
- `functionalFixes.test.ts`: Verifies H4/M6 (webhook secret header + n8n IF-node structure), M1 (NGN payslip & 50,000 bonus), M2 (pending+approved leave balance, stale approval 409, referenced LeaveType delete 409), M3 (Africa/Lagos 08:30 UTC late check-in), M4 (payroll & leave summary endpoints), and M7 (mass assignment 400, dynamic suspension window, profile name sync).
- `integration.test.ts`: Full end-to-end coverage of Auth flows, Cross-Tenant Isolation (Company A vs Company B), RBAC enforcement, duplicate payroll/check-in 409s, pagination clamping, departments endpoint, leave carry-over math, resignations review, and employee lifecycle actions.

## Cross-Tenant Test Fixture Pattern
Each integration test creates two independent tenants (`Company A` and `Company B`) with dedicated HR and Employee users + real JWTs signed via `jsonwebtoken`. Tests assert that Company B's HR token receives `404` (or empty results for list endpoints) when attempting to read, update, delete, approve, or download resources belonging to Company A.

## Runtime Artifact Cleanup
All test suites clean up any files written to `backend/public/uploads/` and `backend/public/payslips/` in `afterEach` and `afterAll` (preserving `.gitkeep`), ensuring zero stray files remain after `npm test`.
