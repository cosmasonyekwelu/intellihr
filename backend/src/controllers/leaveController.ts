import { Response } from 'express';
import { LeaveRequest } from '../models/LeaveRequest';
import { LeaveType } from '../models/LeaveType';
import { Employee } from '../models/Employee';
import { User } from '../models/User';
import { AuthenticatedRequest } from '../middleware/auth';
import { N8nService } from '../services/n8nService';

const countDays = (startDate: Date, endDate: Date) => {
  const msPerDay = 1000 * 60 * 60 * 24;
  const start = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate());
  const end = new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate());
  return Math.max(1, Math.floor((end.getTime() - start.getTime()) / msPerDay) + 1);
};

const computeAvailableBalance = async (params: {
  companyId: string;
  employeeId: any;
  leaveType: any;
  year: number;
  excludeRequestId?: any;
}) => {
  const { companyId, employeeId, leaveType, year, excludeRequestId } = params;
  if (leaveType.allowedDays < 0) {
    return { unlimited: true, available: Number.POSITIVE_INFINITY, used: 0 };
  }

  const yearStart = new Date(year, 0, 1);
  const yearEnd = new Date(year, 11, 31, 23, 59, 59, 999);

  const usedQuery: any = {
    companyId,
    employeeId,
    leaveTypeId: leaveType._id,
    status: { $in: ['approved', 'pending'] },
    startDate: { $gte: yearStart, $lte: yearEnd }
  };
  if (excludeRequestId) {
    usedQuery._id = { $ne: excludeRequestId };
  }

  const existing = await LeaveRequest.find(usedQuery);
  const used = existing.reduce((total, request) => total + countDays(request.startDate, request.endDate), 0);

  let carryOverDays = 0;
  if (leaveType.carryOver) {
    const prevStart = new Date(year - 1, 0, 1);
    const prevEnd = new Date(year - 1, 11, 31, 23, 59, 59, 999);
    const prevApproved = await LeaveRequest.find({
      companyId,
      employeeId,
      leaveTypeId: leaveType._id,
      status: 'approved',
      startDate: { $gte: prevStart, $lte: prevEnd }
    });
    const prevUsed = prevApproved.reduce((total, request) => total + countDays(request.startDate, request.endDate), 0);
    // Only carry over unused days if the employee actually had prior-year leave activity or explicit maxCarryOver
    const unusedPrev = prevApproved.length > 0 ? Math.max(0, leaveType.allowedDays - prevUsed) : 0;
    const maxCarry = typeof leaveType.maxCarryOver === 'number' ? leaveType.maxCarryOver : leaveType.allowedDays;
    carryOverDays = Math.min(unusedPrev, maxCarry);
  }

  const available = leaveType.allowedDays + carryOverDays - used;
  return { unlimited: false, available, used };
};

export class LeaveController {
  static async submitRequest(req: AuthenticatedRequest, res: Response) {
    try {
      const companyId = req.user?.companyId;
      const employeeId = req.user?.employeeId;
      if (!companyId || !employeeId) return res.status(400).json({ message: 'Employee profile is required.' });

      const { leaveTypeId, startDate, endDate, reason } = req.body;
      if (!leaveTypeId || !startDate || !endDate || !reason) {
        return res.status(400).json({ message: 'Leave type, dates, and reason are required.' });
      }

      const leaveType = await LeaveType.findOne({ _id: leaveTypeId, companyId, deletedAt: null });
      if (!leaveType) return res.status(404).json({ message: 'Leave type not found.' });

      const start = new Date(startDate);
      const end = new Date(endDate);
      if (end < start) return res.status(400).json({ message: 'End date cannot be before start date.' });

      if (leaveType.allowedDays >= 0) {
        const balance = await computeAvailableBalance({
          companyId,
          employeeId,
          leaveType,
          year: start.getFullYear()
        });
        const requestedDays = countDays(start, end);

        if (!balance.unlimited && requestedDays > balance.available) {
          return res.status(400).json({
            message: 'Insufficient leave balance',
            remainingDays: Math.max(0, balance.available)
          });
        }
      }

      const request = await LeaveRequest.create({
        companyId,
        employeeId,
        leaveTypeId,
        startDate: start,
        endDate: end,
        reason,
        status: leaveType.requiresApproval ? 'pending' : 'approved',
        approvedBy: leaveType.requiresApproval ? null : req.user?.id
      });

      if (leaveType.requiresApproval) {
        const employee = await Employee.findOne({ _id: employeeId, companyId }).select('name email department position');
        const hrUsers = await User.find({ companyId, role: 'hr', isActive: true }).select('email name');

        N8nService.triggerLeaveNotification({
          companyId,
          requestId: request._id,
          employeeId,
          employeeName: employee?.name || req.user?.name,
          employeeEmail: employee?.email || req.user?.email,
          leaveType: leaveType.name,
          startDate: start.toISOString(),
          endDate: end.toISOString(),
          reason,
          frontendUrl: process.env.FRONTEND_URL || 'http://localhost:3000',
          hrEmails: hrUsers.map((user) => user.email)
        }).catch((error) => {
          console.error('[Leave] Failed to trigger leave notification webhook:', error.message);
        });
      }

      res.status(201).json({ message: 'Leave request submitted successfully', request });
    } catch (error: any) {
      res.status(500).json({ message: 'Error submitting request', error: error.message });
    }
  }

  static async approve(req: AuthenticatedRequest, res: Response) {
    return LeaveController.setStatus(req, res, 'approved');
  }

  static async reject(req: AuthenticatedRequest, res: Response) {
    return LeaveController.setStatus(req, res, 'rejected');
  }

  static async updateStatus(req: AuthenticatedRequest, res: Response) {
    const status = req.body.status;
    if (!['approved', 'rejected'].includes(status)) {
      return res.status(400).json({ message: 'Valid status is required.' });
    }
    return LeaveController.setStatus(req, res, status);
  }

  private static async setStatus(req: AuthenticatedRequest, res: Response, status: 'approved' | 'rejected') {
    try {
      const request = await LeaveRequest.findOne({ _id: req.params.id, companyId: req.user?.companyId });
      if (!request) return res.status(404).json({ message: 'Leave request not found.' });
      if (request.status !== 'pending') {
        return res.status(400).json({ message: `Leave request is already ${request.status}.` });
      }

      if (status === 'approved') {
        const leaveType = await LeaveType.findOne({ _id: request.leaveTypeId, companyId: request.companyId });
        if (leaveType && leaveType.allowedDays >= 0) {
          const balance = await computeAvailableBalance({
            companyId: request.companyId,
            employeeId: request.employeeId,
            leaveType,
            year: request.startDate.getFullYear(),
            excludeRequestId: request._id
          });
          const requestedDays = countDays(request.startDate, request.endDate);
          if (!balance.unlimited && requestedDays > balance.available) {
            return res.status(409).json({ message: 'Balance changed since submission' });
          }
        }
      }

      request.status = status;
      request.approvedBy = req.user?.id as any;
      await request.save();

      res.json({ message: `Leave request ${status} successfully.`, request });
    } catch (error: any) {
      res.status(500).json({ message: 'Error updating leave request', error: error.message });
    }
  }

  static async getRequests(req: AuthenticatedRequest, res: Response) {
    try {
      const { status, employeeId } = req.query;
      const query: any = { companyId: req.user?.companyId };

      if (status) query.status = status;
      if (req.user?.role === 'employee') query.employeeId = req.user.employeeId;
      else if (employeeId) query.employeeId = employeeId;

      const requests = await LeaveRequest.find(query)
        .populate('employeeId', 'name position department status')
        .populate('leaveTypeId', 'name allowedDays')
        .sort({ createdAt: -1 });

      res.json({ requests });
    } catch (error: any) {
      res.status(500).json({ message: 'Error fetching requests', error: error.message });
    }
  }

  static async myRequests(req: AuthenticatedRequest, res: Response) {
    req.query.employeeId = req.user?.employeeId || '';
    return LeaveController.getRequests(req, res);
  }

  static async pending(req: AuthenticatedRequest, res: Response) {
    req.query.status = 'pending';
    return LeaveController.getRequests(req, res);
  }

  static async getSummary(req: AuthenticatedRequest, res: Response) {
    try {
      const companyId = req.user?.companyId;
      if (!companyId) return res.status(401).json({ message: 'Unauthorized tenant session' });

      const query: any = { companyId };
      if (req.user?.role === 'employee') {
        query.employeeId = req.user.employeeId;
      }

      const requests = await LeaveRequest.find(query)
        .populate('leaveTypeId', 'name')
        .select('leaveTypeId')
        .lean();

      const counts = new Map<string, { leaveTypeId: string; name: string; count: number }>();
      for (const reqDoc of requests) {
        const lt: any = reqDoc.leaveTypeId;
        const id = lt?._id ? String(lt._id) : 'unknown';
        const name = lt?.name || 'Leave';
        const existing = counts.get(id);
        if (existing) {
          existing.count += 1;
        } else {
          counts.set(id, { leaveTypeId: id, name, count: 1 });
        }
      }

      res.json({ summary: Array.from(counts.values()) });
    } catch (error: any) {
      res.status(500).json({ message: 'Error fetching leave summary', error: error.message });
    }
  }
}
