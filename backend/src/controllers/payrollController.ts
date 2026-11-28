import { Response } from 'express';
import path from 'path';
import PDFDocument from 'pdfkit';
import { Company } from '../models/Company';
import { Payroll } from '../models/Payroll';
import { Employee } from '../models/Employee';
import { AuthenticatedRequest } from '../middleware/auth';
import { N8nService } from '../services/n8nService';
import { getStorageService } from '../services/storageService';

const formatMoney = (amount: number, currency: string) => {
  const code = (currency || 'NGN').toUpperCase();
  const locale = code === 'NGN' ? 'en-NG' : 'en-US';
  const formatted = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: code,
    maximumFractionDigits: 0
  }).format(Number(amount) || 0);
  return code === 'NGN' ? `${formatted} (NGN)` : formatted;
};

const renderPayslipPdfBuffer = (params: {
  companyName: string;
  currency: string;
  employee: any;
  month: number;
  year: number;
  grossSalary: number;
  bonuses: number;
  tax: number;
  pension: number;
  loan: number;
  netSalary: number;
}): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 50 });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const fmt = (val: number) => formatMoney(val, params.currency);

    doc.fillColor('#1e293b').fontSize(24).text(`${params.companyName.toUpperCase()} PAYSLIP`, { align: 'center' });
    doc.moveDown();
    doc.fontSize(10).fillColor('#64748b').text(`Date Generated: ${new Date().toLocaleDateString()}`, { align: 'right' });
    doc.text(`Period: ${params.month}/${params.year}`, { align: 'right' });
    doc.text(`Currency: ${params.currency}`, { align: 'right' });
    doc.moveDown();

    doc.strokeColor('#cbd5e1').lineWidth(1).moveTo(50, doc.y).lineTo(550, doc.y).stroke();
    doc.moveDown();

    doc.fillColor('#0f172a').fontSize(12).text('Employee Details', { underline: true });
    doc.fontSize(10).fillColor('#334155');
    doc.text(`Name: ${params.employee.name}`);
    doc.text(`Position: ${params.employee.position}`);
    doc.text(`Department: ${params.employee.department}`);
    doc.text(`Email: ${params.employee.email}`);
    doc.moveDown();

    doc.strokeColor('#cbd5e1').lineWidth(1).moveTo(50, doc.y).lineTo(550, doc.y).stroke();
    doc.moveDown();

    doc.fillColor('#0f172a').fontSize(12).text('Salary Computation', { underline: true });
    doc.fontSize(10).fillColor('#334155');
    doc.text(`(+) Gross Salary: ${fmt(params.grossSalary)}`);
    doc.text(`(+) Performance Bonus: ${fmt(params.bonuses)}`);
    doc.text(`(-) Tax Deduction (12%): ${fmt(params.tax)}`);
    doc.text(`(-) Pension Deduction (8%): ${fmt(params.pension)}`);
    doc.text(`(-) Loan Recovery: ${fmt(params.loan)}`);
    doc.moveDown();

    doc.strokeColor('#0f172a').lineWidth(2).moveTo(50, doc.y).lineTo(550, doc.y).stroke();
    doc.moveDown();

    doc.font('Helvetica-Bold').fontSize(14).fillColor('#0f172a').text(`NET TAKE HOME: ${fmt(params.netSalary)}`);
    doc.end();
  });

export class PayrollController {
  static async getPayroll(req: AuthenticatedRequest, res: Response) {
    try {
      const { month, year } = req.query;

      if (!month || !year) {
        return res.status(400).json({ message: 'Month and year are required.' });
      }

      const targetMonth = parseInt(month as string, 10);
      const targetYear = parseInt(year as string, 10);

      const query: any = {
        companyId: req.user?.companyId,
        month: targetMonth,
        year: targetYear
      };

      if (req.user && req.user.role === 'employee') {
        query.employeeId = req.user.employeeId;
      }

      const records = await Payroll.find(query)
        .populate('employeeId', 'name email position department salary')
        .sort({ netSalary: -1 });

      res.json({ records });
    } catch (error: any) {
      res.status(500).json({ message: 'Error fetching payroll', error: error.message });
    }
  }

  static async runPayroll(req: AuthenticatedRequest, res: Response) {
    try {
      const { month, year } = req.body;

      if (!month || !year) {
        return res.status(400).json({ message: 'Month and year are required to run payroll.' });
      }

      console.log(`[Payroll Controller] Manual trigger initiated for ${month}/${year}`);

      const companyId = req.user?.companyId;
      if (!companyId) {
        return res.status(401).json({ message: 'Unauthorized tenant session' });
      }

      const company = await Company.findOne({ companyId });
      const currency = company?.settings?.currency || 'NGN';
      const highPerformerBonus =
        typeof company?.settings?.highPerformerBonus === 'number'
          ? company.settings.highPerformerBonus
          : 50000;
      const companyName = company?.name || 'IntelliHR';
      const storage = getStorageService();

      const employees = await Employee.find({ companyId, status: 'active' });
      const createdRecords: any[] = [];

      for (const employee of employees) {
        // Double-check if payroll already exists for this employee for this period
        const existing = await Payroll.findOne({
          employeeId: employee._id,
          companyId,
          month,
          year
        });

        if (existing) {
          createdRecords.push(existing);
          continue;
        }

        const grossSalary = employee.salary;
        const tax = Math.round(grossSalary * 0.12); // 12% tax
        const pension = Math.round(grossSalary * 0.08); // 8% pension
        const loan = 0; // Default loan
        const bonuses = employee.performanceRating >= 4 ? highPerformerBonus : 0;
        const netSalary = grossSalary - (tax + pension + loan) + bonuses;

        const payslipFilename = `payslip_${employee._id}_${month}_${year}.pdf`;
        const pdfBuffer = await renderPayslipPdfBuffer({
          companyName,
          currency,
          employee,
          month: Number(month),
          year: Number(year),
          grossSalary,
          bonuses,
          tax,
          pension,
          loan,
          netSalary
        });

        const payslipUrl = await storage.writeFile(`payslips/${payslipFilename}`, pdfBuffer);

        const payroll = await Payroll.create({
          employeeId: employee._id,
          companyId,
          month,
          year,
          grossSalary,
          deductions: { tax, pension, loan },
          bonuses,
          netSalary,
          payslipUrl,
          generatedAt: new Date()
        });

        createdRecords.push(payroll);
      }

      const webhookRecords = createdRecords.map((record: any) => {
        const employee = employees.find((item: any) => item._id.toString() === record.employeeId.toString());
        return {
          employeeId: record.employeeId,
          name: employee?.name,
          email: employee?.email,
          grossSalary: record.grossSalary,
          deductions: record.deductions,
          bonuses: record.bonuses,
          netSalary: record.netSalary
        };
      });

      const n8nResult = await N8nService.triggerPayroll(
        Number(month),
        Number(year),
        req.user?.companyId || '',
        webhookRecords
      );

      res.status(200).json({
        message: 'Payroll cycle processed successfully.',
        n8nWebhookResult: n8nResult,
        localCalculations: true,
        count: createdRecords.length
      });
    } catch (error: any) {
      res.status(500).json({ message: 'Error processing payroll cycle', error: error.message });
    }
  }

  static async downloadPayslip(req: AuthenticatedRequest, res: Response) {
    try {
      const companyId = req.user?.companyId;
      if (!companyId) {
        return res.status(401).json({ message: 'Unauthorized tenant session' });
      }

      const payroll = await Payroll.findOne({ _id: req.params.id, companyId });
      if (!payroll) {
        return res.status(404).json({ message: 'Payslip not found' });
      }

      if (req.user?.role === 'employee' && String(payroll.employeeId) !== String(req.user.employeeId)) {
        return res.status(404).json({ message: 'Payslip not found' });
      }

      const filename = path.basename(payroll.payslipUrl || '');
      if (!filename) {
        return res.status(404).json({ message: 'Payslip file not found' });
      }

      const storage = getStorageService();
      const storageKey = `payslips/${filename}`;
      if (!storage.exists(storageKey)) {
        return res.status(404).json({ message: 'Payslip file not found' });
      }

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Cache-Control', 'private, no-store');
      const stream = storage.readStream(storageKey);
      stream.on('error', (err) => {
        if (!res.headersSent) {
          res.status(500).json({ message: 'Error reading payslip file', error: err.message });
        }
      });
      stream.pipe(res);
    } catch (error: any) {
      res.status(500).json({ message: 'Error downloading payslip', error: error.message });
    }
  }

  static async getSummary(req: AuthenticatedRequest, res: Response) {
    try {
      const companyId = req.user?.companyId;
      if (!companyId) {
        return res.status(401).json({ message: 'Unauthorized tenant session' });
      }

      const requestedMonths = parseInt(String(req.query.months || '6'), 10);
      const months = Number.isFinite(requestedMonths) ? Math.min(Math.max(requestedMonths, 1), 24) : 6;

      const now = new Date();
      const periods: Array<{ month: number; year: number; label: string }> = [];
      for (let i = months - 1; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        periods.push({
          month: d.getMonth() + 1,
          year: d.getFullYear(),
          label: d.toLocaleString('en-US', { month: 'short' })
        });
      }

      const orFilters = periods.map((p) => ({ month: p.month, year: p.year }));
      const records = await Payroll.find({ companyId, $or: orFilters }).select('month year grossSalary netSalary').lean();

      const summary = periods.map((p) => {
        const matching = records.filter((r) => r.month === p.month && r.year === p.year);
        const gross = matching.reduce((sum, r) => sum + (r.grossSalary || 0), 0);
        const net = matching.reduce((sum, r) => sum + (r.netSalary || 0), 0);
        return { month: p.label, year: p.year, gross, net };
      });

      res.json({ summary });
    } catch (error: any) {
      res.status(500).json({ message: 'Error fetching payroll summary', error: error.message });
    }
  }
}
