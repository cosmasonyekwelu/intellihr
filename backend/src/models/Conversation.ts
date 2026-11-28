import { Schema, model } from 'mongoose';

const conversationSchema = new Schema(
  {
    companyId: { type: String, required: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    userQuestion: { type: String, required: true },
    aiAnswer: { type: String, required: true },
    timestamp: { type: Date, default: Date.now }
  },
  { timestamps: true }
);

conversationSchema.index({ companyId: 1, userId: 1, createdAt: -1 });

export const Conversation = model('Conversation', conversationSchema);
