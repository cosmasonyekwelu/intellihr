# IntelliHR AI Copilot Security & History Isolation

## Per-User Conversation Scoping (H2)

To prevent confidential HR queries (such as payroll totals, disciplinary warnings, or terminations) from leaking into another user's Copilot context within the same company, every `Conversation` document is scoped by both `companyId` and `userId`:

- **Model (`backend/src/models/Conversation.ts`)**:
  - `companyId: String` (required, indexed)
  - `userId: ObjectId` referencing `User` (required, indexed)
  - Compound index: `{ companyId: 1, userId: 1, createdAt: -1 }`
- **Query (`backend/src/controllers/aiController.ts`)**:
  - `AiController.ask` filters `recentHistory` strictly by `{ companyId: req.user.companyId, userId: req.user.id }`.
  - Newly created conversations persist both `companyId` and `userId`.

## Legacy Data Migration

Pre-existing `Conversation` documents created before this change do not have a `userId` field.

- **Migration script**: `backend/src/scripts/backfillConversationUserId.ts`
- **Chosen strategy**: **Delete orphan conversations** (`{ $or: [{ userId: { $exists: false } }, { userId: null }] }`).
- **Rationale**: Legacy records cannot be reliably attributed to an individual user. Deleting unattributed records is the safest option because it guarantees zero accidental cross-user exposure of historical HR conversations.

### Running the Migration

```bash
cd backend
npm run build
node dist/scripts/backfillConversationUserId.js
```

## Frontend Rendering Security (C1)

In `frontend/src/components/AIWidget.tsx`:
- Assistant responses are rendered via `react-markdown` with `rehype-sanitize` so Markdown formatting works safely without executing injected HTML/scripts.
- User messages are rendered as plain React text (`{message.text}`).
- `dangerouslySetInnerHTML` is not used anywhere in the widget.
