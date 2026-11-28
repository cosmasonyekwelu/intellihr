import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { Conversation } from '../models/Conversation';

dotenv.config();

/**
 * One-time migration for H2 (per-user AI conversation isolation).
 *
 * Strategy: Delete orphan Conversation documents that lack a `userId`.
 * Reason: Legacy conversations only stored `companyId`, so they cannot be safely
 * attributed to a specific user without risking cross-user disclosure (e.g., HR
 * payroll/termination questions leaking into an employee's history).
 */
const run = async () => {
  const mongoUri = process.env.MONGODB_URI;
  if (!mongoUri) {
    throw new Error('MONGODB_URI is required to run backfillConversationUserId.');
  }

  await mongoose.connect(mongoUri);

  const filter = {
    $or: [{ userId: { $exists: false } }, { userId: null }]
  };

  const result = await Conversation.deleteMany(filter);
  console.log(`[Migration] Deleted ${result.deletedCount} orphan Conversation document(s) without userId.`);

  await mongoose.disconnect();
};

run().catch(async (error) => {
  console.error('[Migration] backfillConversationUserId failed:', error.message);
  await mongoose.disconnect();
  process.exit(1);
});
