import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { User } from '../models/User';
import { Employee } from '../models/Employee';

export interface AuthenticatedRequest extends Request {
  file?: any;
  user?: {
    id: string;
    userId: string;
    name: string;
    email: string;
    companyId: string;
    role: 'hr' | 'employee';
    employeeId?: string;
    tokenVersion?: number;
  };
}

export const authenticateJWT = (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ message: 'Unauthorized: Missing authorization header' });
  }

  const token = authHeader.split(' ')[1];
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    return res.status(500).json({ message: 'Server authentication is not configured' });
  }

  jwt.verify(token, secret, async (err, decoded: any) => {
    if (err) {
      return res.status(401).json({ message: 'Unauthorized: Invalid or expired token' });
    }

    if (!decoded.companyId || !decoded.role || !['hr', 'employee'].includes(decoded.role)) {
      return res.status(403).json({ message: 'Forbidden: Invalid tenant session' });
    }

    const userId = decoded.userId || decoded.id;
    if (!userId) {
      return res.status(403).json({ message: 'Forbidden: Invalid tenant session' });
    }

    try {
      const user = await User.findOne({ _id: userId, companyId: decoded.companyId }).select('isActive tokenVersion');
      if (!user || !user.isActive) {
        return res.status(401).json({ message: 'Account is not active' });
      }

      const currentVersion = user.tokenVersion ?? 0;
      const tokenVersion = typeof decoded.tokenVersion === 'number' ? decoded.tokenVersion : 0;
      if (tokenVersion !== currentVersion) {
        return res.status(401).json({ message: 'Account is not active' });
      }

      if (decoded.employeeId) {
        const now = new Date();
        const employee = await Employee.findOne({
          _id: decoded.employeeId,
          companyId: decoded.companyId
        }).select('suspensions');
        const activeSuspension = employee?.suspensions?.find(
          (s: any) =>
            s.startDate &&
            new Date(s.startDate) <= now &&
            (!s.endDate || new Date(s.endDate) >= now)
        );
        if (activeSuspension) {
          return res.status(403).json({ message: 'Account is currently suspended' });
        }
      }

      req.user = {
        id: userId,
        userId,
        name: decoded.name,
        email: decoded.email,
        companyId: decoded.companyId,
        role: decoded.role,
        employeeId: decoded.employeeId,
        tokenVersion: currentVersion
      };
      next();
    } catch (dbErr) {
      next(dbErr);
    }
  });
};

export const requireRoles = (roles: Array<'hr' | 'employee'>) => {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ message: 'Forbidden: Insufficient permissions' });
    }

    next();
  };
};
