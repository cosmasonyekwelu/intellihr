import { LeaveType } from '../models/LeaveType';

export class LeavePolicyService {
  static async ensureAnnualLeave(companyId: string) {
    return LeaveType.findOneAndUpdate(
      { companyId, name: 'Annual Leave' },
      {
        $setOnInsert: {
          companyId,
          name: 'Annual Leave',
          allowedDays: 21,
          carryOver: true,
          requiresApproval: true
        }
      },
      { upsert: true, new: true }
    );
  }
}
