import { Router } from 'express';
import { PayrollController } from '../controllers/payrollController';
import { authenticateJWT, requireRoles } from '../middleware/auth';

const router = Router();

router.get('/', authenticateJWT as any, PayrollController.getPayroll as any);
router.get('/summary', authenticateJWT as any, requireRoles(['hr']) as any, PayrollController.getSummary as any);
router.post('/run', authenticateJWT as any, requireRoles(['hr']) as any, PayrollController.runPayroll as any);
router.get('/:id/payslip', authenticateJWT as any, requireRoles(['hr', 'employee']) as any, PayrollController.downloadPayslip as any);

export default router;
