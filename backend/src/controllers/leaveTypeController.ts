import { Response } from 'express';
import { LeaveType } from '../models/LeaveType';
import { LeaveRequest } from '../models/LeaveRequest';
import { AuthenticatedRequest } from '../middleware/auth';
import { handleControllerError } from '../utils/controllerError';

export class LeaveTypeController {
  static async list(req: AuthenticatedRequest, res: Response) {
    try {
      const leaveTypes = await LeaveType.find({ companyId: req.user?.companyId, deletedAt: null }).sort({ name: 1 });
      res.json({ leaveTypes });
    } catch (error: any) {
      res.status(500).json({ message: 'Error fetching leave types', error: error.message });
    }
  }

  static async create(req: AuthenticatedRequest, res: Response) {
    try {
      const { name, allowedDays = -1, carryOver = false, maxCarryOver = null, requiresApproval = true } = req.body;
      if (!name) return res.status(400).json({ message: 'Leave type name is required' });

      const leaveType = await LeaveType.create({
        companyId: req.user?.companyId,
        name,
        allowedDays: Number(allowedDays),
        carryOver: Boolean(carryOver),
        maxCarryOver: maxCarryOver !== null && maxCarryOver !== undefined ? Number(maxCarryOver) : null,
        requiresApproval: Boolean(requiresApproval)
      });
      res.status(201).json({ message: 'Leave type created', leaveType });
    } catch (error: any) {
      if (error.code === 11000) return res.status(409).json({ message: 'Leave type already exists' });
      res.status(500).json({ message: 'Error creating leave type', error: error.message });
    }
  }

  static async update(req: AuthenticatedRequest, res: Response) {
    try {
      const leaveType = await LeaveType.findOneAndUpdate(
        { _id: req.params.id, companyId: req.user?.companyId, deletedAt: null },
        {
          name: req.body.name,
          allowedDays: req.body.allowedDays,
          carryOver: req.body.carryOver,
          ...(req.body.maxCarryOver !== undefined ? { maxCarryOver: req.body.maxCarryOver } : {}),
          requiresApproval: req.body.requiresApproval
        },
        { new: true, runValidators: true }
      );
      if (!leaveType) return res.status(404).json({ message: 'Leave type not found' });
      res.json({ message: 'Leave type updated', leaveType });
    } catch (error: any) {
      res.status(500).json({ message: 'Error updating leave type', error: error.message });
    }
  }

  static async delete(req: AuthenticatedRequest, res: Response) {
    try {
      const companyId = req.user?.companyId;
      const leaveType = await LeaveType.findOne({ _id: req.params.id, companyId, deletedAt: null });
      if (!leaveType) return res.status(404).json({ message: 'Leave type not found' });

      const activeReference = await LeaveRequest.exists({
        companyId,
        leaveTypeId: leaveType._id,
        status: { $nin: ['rejected', 'cancelled'] }
      });

      if (activeReference) {
        if (String(req.query.soft || '') === 'true') {
          leaveType.deletedAt = new Date();
          await leaveType.save();
          return res.json({ message: 'Leave type archived', leaveType });
        }
        return res.status(409).json({ message: 'Leave type in use' });
      }

      await LeaveType.deleteOne({ _id: leaveType._id, companyId });
      res.json({ message: 'Leave type deleted' });
    } catch (error: any) {
      handleControllerError(res, error, 'Error deleting leave type');
    }
  }
}
