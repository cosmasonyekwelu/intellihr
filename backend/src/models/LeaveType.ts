import { Schema, model } from 'mongoose';

const leaveTypeSchema = new Schema(
  {
    companyId: { type: String, required: true, index: true },
    name: { type: String, required: true, trim: true },
    allowedDays: { type: Number, required: true, default: -1 },
    carryOver: { type: Boolean, default: false },
    maxCarryOver: { type: Number, default: null },
    requiresApproval: { type: Boolean, default: true },
    deletedAt: { type: Date, default: null }
  },
  { timestamps: true }
);

leaveTypeSchema.index(
  { companyId: 1, name: 1 },
  { unique: true, partialFilterExpression: { deletedAt: null } }
);

export const LeaveType = model('LeaveType', leaveTypeSchema);
