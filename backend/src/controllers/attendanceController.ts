import { Response } from 'express';
import { Attendance } from '../models/Attendance';
import { Company } from '../models/Company';
import { AuthenticatedRequest } from '../middleware/auth';

const getZonedParts = (date: Date, timeZone: string) => {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  });
  const parts = formatter.formatToParts(date);
  const pick = (type: string) => Number(parts.find((p) => p.type === type)?.value || '0');
  const rawHour = pick('hour');
  return {
    year: pick('year'),
    month: pick('month'),
    day: pick('day'),
    hour: rawHour === 24 ? 0 : rawHour,
    minute: pick('minute'),
    second: pick('second')
  };
};

const getCompanyDayRange = async (companyId: string, now: Date) => {
  const company = await Company.findOne({ companyId }).select('settings.timezone');
  const timeZone = company?.settings?.timezone || 'Africa/Lagos';
  const parts = getZonedParts(now, timeZone);
  const startOfDay = new Date(Date.UTC(parts.year, parts.month - 1, parts.day, 0, 0, 0, 0));
  const endOfDay = new Date(Date.UTC(parts.year, parts.month - 1, parts.day, 23, 59, 59, 999));
  return { timeZone, parts, startOfDay, endOfDay };
};

export class AttendanceController {
  static async checkIn(req: AuthenticatedRequest, res: Response) {
    try {
      const employeeId = req.user?.employeeId;
      const companyId = req.user?.companyId;
      if (!employeeId || !companyId) {
        return res.status(400).json({ message: 'User is not linked to an Employee file.' });
      }

      const checkInTime = new Date();
      const { parts, startOfDay, endOfDay } = await getCompanyDayRange(companyId, checkInTime);

      const existingRecord = await Attendance.findOne({
        companyId,
        employeeId,
        date: { $gte: startOfDay, $lte: endOfDay }
      });

      if (existingRecord) return res.status(400).json({ message: 'You have already checked in today.' });

      // Late if strictly after 09:00:00 in the company's configured timezone
      const isLate = parts.hour > 9 || (parts.hour === 9 && (parts.minute > 0 || parts.second > 0));
      const status: 'present' | 'late' = isLate ? 'late' : 'present';

      const record = await Attendance.create({
        companyId,
        employeeId,
        date: startOfDay,
        checkIn: checkInTime,
        status
      });

      res.status(201).json({ message: 'Checked in successfully', attendance: record });
    } catch (error: any) {
      res.status(500).json({ message: 'Error checking in', error: error.message });
    }
  }

  static async checkOut(req: AuthenticatedRequest, res: Response) {
    try {
      const employeeId = req.user?.employeeId;
      const companyId = req.user?.companyId;
      if (!employeeId || !companyId) {
        return res.status(400).json({ message: 'User is not linked to an Employee file.' });
      }

      const now = new Date();
      const { startOfDay, endOfDay } = await getCompanyDayRange(companyId, now);

      const record = await Attendance.findOne({ companyId, employeeId, date: { $gte: startOfDay, $lte: endOfDay } });
      if (!record) return res.status(404).json({ message: 'No check-in record found for today.' });
      if (record.checkOut) return res.status(400).json({ message: 'You have already checked out today.' });

      record.checkOut = now;
      await record.save();

      res.json({ message: 'Checked out successfully', attendance: record });
    } catch (error: any) {
      res.status(500).json({ message: 'Error checking out', error: error.message });
    }
  }

  static async getReport(req: AuthenticatedRequest, res: Response) {
    try {
      const { month, year, employeeId } = req.query;
      if (!month || !year) return res.status(400).json({ message: 'Month and year queries are required.' });

      const targetMonth = parseInt(month as string, 10);
      const targetYear = parseInt(year as string, 10);
      const startDate = new Date(Date.UTC(targetYear, targetMonth - 1, 1, 0, 0, 0, 0));
      const endDate = new Date(Date.UTC(targetYear, targetMonth, 0, 23, 59, 59, 999));
      const query: any = { companyId: req.user?.companyId, date: { $gte: startDate, $lte: endDate } };

      if (req.user?.role === 'employee') query.employeeId = req.user.employeeId;
      else if (employeeId) query.employeeId = employeeId;

      const logs = await Attendance.find(query)
        .populate('employeeId', 'name position department')
        .sort({ date: 1 });

      const stats = { present: 0, late: 0, absent: 0, total: logs.length };
      logs.forEach((log) => {
        if (log.status === 'present') stats.present++;
        if (log.status === 'late') stats.late++;
        if (log.status === 'absent') stats.absent++;
      });

      res.json({ logs, stats });
    } catch (error: any) {
      res.status(500).json({ message: 'Error retrieving report', error: error.message });
    }
  }
}
