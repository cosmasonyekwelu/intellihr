import { Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { Company } from '../models/Company';
import { Employee } from '../models/Employee';
import { User } from '../models/User';
import { AuthenticatedRequest } from '../middleware/auth';
import { handleControllerError } from '../utils/controllerError';

const localeForCurrency = (currency: string): string => {
  const map: Record<string, string> = {
    NGN: 'en-NG',
    USD: 'en-US',
    GBP: 'en-GB',
    EUR: 'de-DE'
  };
  return map[currency.toUpperCase()] || 'en-US';
};

export class ProfileController {
  private static passwordIsStrong(password: string) {
    return password.length >= 8 && /[A-Z]/.test(password) && /[a-z]/.test(password) && /\d/.test(password);
  }

  static async get(req: AuthenticatedRequest, res: Response) {
    try {
      const user = await User.findOne({ _id: req.user?.id, companyId: req.user?.companyId })
        .select('-passwordHash -passwordResetTokenHash -passwordResetExpires')
        .populate('employeeId');
      const company = await Company.findOne({ companyId: req.user?.companyId });
      res.json({ user, company });
    } catch (error: any) {
      res.status(500).json({ message: 'Error fetching profile', error: error.message });
    }
  }

  static async update(req: AuthenticatedRequest, res: Response) {
    try {
      const { name, phone, address, companyName, timezone, currency } = req.body;

      const user = await User.findOneAndUpdate(
        { _id: req.user?.id, companyId: req.user?.companyId },
        { ...(name ? { name } : {}), ...(phone !== undefined ? { phone } : {}) },
        { new: true }
      ).select('-passwordHash -passwordResetTokenHash -passwordResetExpires');

      let employee = null;
      if (req.user?.employeeId) {
        const employeeUpdate: Record<string, any> = {
          ...(name ? { name } : {}),
          ...(phone !== undefined ? { phone } : {}),
          ...(address !== undefined ? { address } : {})
        };

        // Keep Employee.name synced with User.name so HR directory views reflect profile updates.
        // Update sequentially with one retry on failure to handle non-replica-set MongoDB deployments.
        for (let attempt = 1; attempt <= 2; attempt++) {
          try {
            employee = await Employee.findOneAndUpdate(
              { _id: req.user.employeeId, companyId: req.user.companyId },
              employeeUpdate,
              { new: true }
            );
            break;
          } catch (syncError: any) {
            console.error(`[Profile Controller] Employee profile sync attempt ${attempt} failed:`, syncError.message);
            if (attempt === 2) throw syncError;
          }
        }
      }

      let company = null;
      if (req.user?.role === 'hr') {
        const companyUpdate: Record<string, string> = {};
        if (companyName) companyUpdate.name = companyName;
        if (timezone) companyUpdate['settings.timezone'] = timezone;
        if (currency) {
          companyUpdate['settings.currency'] = currency;
          companyUpdate['settings.locale'] = req.body.locale || localeForCurrency(currency);
        }

        company = await Company.findOneAndUpdate(
          { companyId: req.user.companyId },
          companyUpdate,
          { new: true }
        );
      }

      res.json({ message: 'Profile updated', user, employee, company });
    } catch (error: any) {
      handleControllerError(res, error, 'Error updating profile');
    }
  }

  static async changePassword(req: AuthenticatedRequest, res: Response) {
    try {
      const { currentPassword, newPassword } = req.body;
      if (!currentPassword || !newPassword) return res.status(400).json({ message: 'Current and new passwords are required' });
      if (!ProfileController.passwordIsStrong(newPassword)) {
        return res.status(400).json({ message: 'Password must be at least 8 characters and include uppercase, lowercase, and a number' });
      }

      const user = await User.findOne({ _id: req.user?.id, companyId: req.user?.companyId });
      if (!user) return res.status(404).json({ message: 'User not found' });

      const isMatch = await bcrypt.compare(currentPassword, user.passwordHash);
      if (!isMatch) return res.status(400).json({ message: 'Current password is incorrect' });

      user.passwordHash = await bcrypt.hash(newPassword, 10);
      user.tokenVersion = (user.tokenVersion ?? 0) + 1;
      await user.save();

      const secret = process.env.JWT_SECRET;
      const token = secret
        ? jwt.sign(
            {
              userId: user._id,
              id: user._id,
              name: user.name,
              email: user.email,
              companyId: user.companyId,
              role: user.role,
              employeeId: user.employeeId ? (user.employeeId as any)._id || user.employeeId : undefined,
              tokenVersion: user.tokenVersion
            },
            secret,
            { expiresIn: '7d' }
          )
        : undefined;

      res.json({ success: true, message: 'Password changed successfully', token });
    } catch (error: any) {
      handleControllerError(res, error, 'Error changing password');
    }
  }
}
