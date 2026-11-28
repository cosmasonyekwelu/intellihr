import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import fs from 'fs';
import path from 'path';
import app from '../app';
import { Company } from '../models/Company';
import { User } from '../models/User';
import { Employee } from '../models/Employee';
import { Attendance } from '../models/Attendance';
import { LeaveType } from '../models/LeaveType';
import { LeaveRequest } from '../models/LeaveRequest';
import { Payroll } from '../models/Payroll';
import { Conversation } from '../models/Conversation';
import { ResignationRequest } from '../models/ResignationRequest';
import { N8nService } from '../services/n8nService';
import { EmailService } from '../services/emailService';

process.env.JWT_SECRET = 'test-jwt-secret-for-integration-suite';

let mongoServer: MongoMemoryServer;
const uploadsDir = path.join(__dirname, '..', '..', 'public', 'uploads');
const payslipsDir = path.join(__dirname, '..', '..', 'public', 'payslips');

const cleanupRuntimeDirs = () => {
  for (const dir of [uploadsDir, payslipsDir]) {
    if (!fs.existsSync(dir)) continue;
    for (const entry of fs.readdirSync(dir)) {
      if (entry === '.gitkeep') continue;
      const fullPath = path.join(dir, entry);
      if (fs.statSync(fullPath).isFile()) fs.unlinkSync(fullPath);
    }
  }
};

const signToken = (user: any) =>
  jwt.sign(
    {
      userId: user._id.toString(),
      id: user._id.toString(),
      name: user.name,
      email: user.email,
      companyId: user.companyId,
      role: user.role,
      employeeId: user.employeeId ? user.employeeId.toString() : undefined,
      tokenVersion: user.tokenVersion ?? 0
    },
    process.env.JWT_SECRET as string,
    { expiresIn: '1h' }
  );

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
});

afterEach(async () => {
  jest.useRealTimers();
  cleanupRuntimeDirs();
  await Promise.all([
    Company.deleteMany({}),
    User.deleteMany({}),
    Employee.deleteMany({}),
    Attendance.deleteMany({}),
    LeaveType.deleteMany({}),
    LeaveRequest.deleteMany({}),
    Payroll.deleteMany({}),
    Conversation.deleteMany({}),
    ResignationRequest.deleteMany({})
  ]);
  jest.restoreAllMocks();
});

afterAll(async () => {
  cleanupRuntimeDirs();
  await mongoose.disconnect();
  await mongoServer.stop();
});

const createTenant = async (companyId: string, tag: string) => {
  await Company.create({
    companyId,
    name: `Company ${tag}`,
    settings: { timezone: 'Africa/Lagos', currency: 'NGN', locale: 'en-NG', highPerformerBonus: 50000, slackChannel: '#hr-alerts' }
  });
  const passwordHash = await bcrypt.hash('StrongPass1', 10);

  const hrUser = await User.create({
    name: `HR ${tag}`,
    email: `hr-${tag}@example.com`,
    companyId,
    passwordHash,
    role: 'hr',
    isActive: true,
    tokenVersion: 0
  });

  const empDoc = await Employee.create({
    companyId,
    name: `Emp ${tag}`,
    email: `emp-${tag}@example.com`,
    position: 'Developer',
    department: 'Engineering',
    salary: 600000,
    performanceRating: 4,
    status: 'active'
  });

  const empUser = await User.create({
    name: `Emp ${tag}`,
    email: `emp-${tag}@example.com`,
    companyId,
    passwordHash,
    role: 'employee',
    employeeId: empDoc._id,
    isActive: true,
    tokenVersion: 0
  });

  empDoc.userId = empUser._id;
  await empDoc.save();

  const leaveType = await LeaveType.create({
    companyId,
    name: 'Annual Leave',
    allowedDays: 10,
    carryOver: true,
    maxCarryOver: 5,
    requiresApproval: true
  });

  return {
    hrUser,
    hrToken: signToken(hrUser),
    empDoc,
    empUser,
    empToken: signToken(empUser),
    leaveType
  };
};

describe('IntelliHR Full Integration Suite (M8, L3, L5)', () => {
  it('Auth: signup, login, /auth/me, forgot-password, reset-password, change-password', async () => {
    let capturedResetToken = '';
    jest.spyOn(EmailService, 'sendPasswordReset').mockImplementation(async (payload) => {
      capturedResetToken = payload.resetToken;
      return { success: true };
    });

    const signupRes = await request(app)
      .post('/api/auth/signup')
      .send({
        name: 'Founder HR',
        email: 'founder@newco.ng',
        company: 'NewCo Nigeria',
        password: 'StrongPassword1'
      });
    expect(signupRes.status).toBe(201);
    expect(signupRes.body.token).toBeDefined();
    expect(signupRes.body.user.role).toBe('hr');
    expect(signupRes.body.user.companyId).toMatch(/^co_/);

    const decoded: any = jwt.verify(signupRes.body.token, process.env.JWT_SECRET as string);
    expect(decoded.userId).toBeDefined();
    expect(decoded.companyId).toBe(signupRes.body.user.companyId);
    expect(decoded.role).toBe('hr');

    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${signupRes.body.token}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.company.settings.currency).toBe('NGN');
    expect(meRes.body.company.settings.locale).toBe('en-NG');

    const forgotRes = await request(app)
      .post('/api/auth/forgot-password')
      .send({ email: 'founder@newco.ng' });
    expect(forgotRes.status).toBe(200);
    expect(capturedResetToken.length).toBeGreaterThan(10);

    const resetRes = await request(app)
      .post('/api/auth/reset-password')
      .send({ email: 'founder@newco.ng', token: capturedResetToken, password: 'NewPassword2' });
    expect(resetRes.status).toBe(200);
    expect(resetRes.body.token).toBeDefined();

    const changeRes = await request(app)
      .post('/api/auth/change-password')
      .set('Authorization', `Bearer ${resetRes.body.token}`)
      .send({ currentPassword: 'NewPassword2', newPassword: 'FinalPassword3' });
    expect(changeRes.status).toBe(200);
  });

  it('Multi-tenant isolation: Company B HR gets 404 on Company A employee, leave, payroll, attendance, and isolated conversations', async () => {
    const a = await createTenant('co_alpha', 'alpha');
    const b = await createTenant('co_beta', 'beta');
    jest.spyOn(N8nService, 'triggerLeaveNotification').mockResolvedValue({ success: true });
    jest.spyOn(N8nService, 'triggerPayroll').mockResolvedValue({ success: true });

    const leaveA = await LeaveRequest.create({
      companyId: 'co_alpha',
      employeeId: a.empDoc._id,
      leaveTypeId: a.leaveType._id,
      startDate: new Date('2026-06-01'),
      endDate: new Date('2026-06-02'),
      reason: 'Vacation',
      status: 'pending'
    });

    const payrollA = await Payroll.create({
      companyId: 'co_alpha',
      employeeId: a.empDoc._id,
      month: 5,
      year: 2026,
      grossSalary: 600000,
      deductions: { tax: 72000, pension: 48000, loan: 0 },
      bonuses: 50000,
      netSalary: 530000,
      payslipUrl: '/payslips/nonexistent.pdf'
    });

    await Attendance.create({
      companyId: 'co_alpha',
      employeeId: a.empDoc._id,
      date: '2026-05-15',
      checkIn: new Date('2026-05-15T08:00:00Z'),
      status: 'present'
    });

    await Conversation.create({
      companyId: 'co_alpha',
      userId: a.hrUser._id,
      userQuestion: 'Alpha secret',
      aiAnswer: 'Alpha answer'
    });

    // Company B HR cannot GET, PUT, or DELETE Company A's employee
    expect((await request(app).get(`/api/employees/${a.empDoc._id}`).set('Authorization', `Bearer ${b.hrToken}`)).status).toBe(404);
    expect((await request(app).put(`/api/employees/${a.empDoc._id}`).set('Authorization', `Bearer ${b.hrToken}`).send({ position: 'Hacked' })).status).toBe(404);
    expect((await request(app).delete(`/api/employees/${a.empDoc._id}`).set('Authorization', `Bearer ${b.hrToken}`)).status).toBe(404);

    // Company B HR cannot approve/reject Company A's leave request
    expect((await request(app).put(`/api/leave/${leaveA._id}/approve`).set('Authorization', `Bearer ${b.hrToken}`)).status).toBe(404);
    expect((await request(app).put(`/api/leave/${leaveA._id}/reject`).set('Authorization', `Bearer ${b.hrToken}`)).status).toBe(404);

    // Company B HR cannot access Company A's payslip or attendance logs
    expect((await request(app).get(`/api/payroll/${payrollA._id}/payslip`).set('Authorization', `Bearer ${b.hrToken}`)).status).toBe(404);
    const attB = await request(app).get('/api/attendance/report?month=5&year=2026').set('Authorization', `Bearer ${b.hrToken}`);
    expect(attB.status).toBe(200);
    expect(attB.body.logs).toHaveLength(0);

    // Company B HR Copilot does not receive Company A's conversation history
    const copilotSpy = jest.spyOn(N8nService, 'triggerCopilot').mockResolvedValue({ answer: 'Beta answer' });
    const aiRes = await request(app).post('/api/ai/ask').set('Authorization', `Bearer ${b.hrToken}`).send({ question: 'Summary?' });
    expect(aiRes.status).toBe(200);
    expect(copilotSpy).toHaveBeenCalledWith(expect.objectContaining({ companyId: 'co_beta', recentHistory: [] }));
  });

  it('RBAC: employee blocked from HR routes (403); HR blocked from employee-only resign (403)', async () => {
    const a = await createTenant('co_rbac', 'rbac');

    expect((await request(app).post('/api/employees/invite').set('Authorization', `Bearer ${a.empToken}`).send({})).status).toBe(403);
    expect((await request(app).post('/api/payroll/run').set('Authorization', `Bearer ${a.empToken}`).send({ month: 5, year: 2026 })).status).toBe(403);
    expect((await request(app).post('/api/leave-types').set('Authorization', `Bearer ${a.empToken}`).send({ name: 'X' })).status).toBe(403);
    expect((await request(app).get('/api/employees/resignations').set('Authorization', `Bearer ${a.empToken}`)).status).toBe(403);

    // HR blocked from employee-only resign endpoint
    expect((await request(app).post('/api/employees/resign').set('Authorization', `Bearer ${a.hrToken}`).send({ reason: 'Leaving', lastWorkingDay: '2026-07-01' })).status).toBe(403);
  });

  it('L3: duplicate payroll run returns 409, duplicate check-in returns 409, pagination clamped, and departments returned', async () => {
    const a = await createTenant('co_l3', 'l3');
    jest.spyOn(N8nService, 'triggerPayroll').mockResolvedValue({ success: true });

    // Payroll run #1 -> 200, duplicate #2 -> 409
    const pay1 = await request(app).post('/api/payroll/run').set('Authorization', `Bearer ${a.hrToken}`).send({ month: 6, year: 2026 });
    expect(pay1.status).toBe(200);
    const pay2 = await request(app).post('/api/payroll/run').set('Authorization', `Bearer ${a.hrToken}`).send({ month: 6, year: 2026 });
    expect(pay2.status).toBe(409);

    // Attendance check-in #1 -> 201, duplicate same day -> 409, check-out -> 200
    const ci1 = await request(app).post('/api/attendance/checkin').set('Authorization', `Bearer ${a.empToken}`);
    expect(ci1.status).toBe(201);
    const ci2 = await request(app).post('/api/attendance/checkin').set('Authorization', `Bearer ${a.empToken}`);
    expect(ci2.status).toBe(409);
    const co1 = await request(app).post('/api/attendance/checkout').set('Authorization', `Bearer ${a.empToken}`);
    expect(co1.status).toBe(200);

    // Pagination clamping
    const pageRes = await request(app).get('/api/employees?page=0&limit=999999').set('Authorization', `Bearer ${a.hrToken}`);
    expect(pageRes.status).toBe(200);
    expect(pageRes.body.page).toBe(1);
    expect(pageRes.body.limit).toBe(100);

    // Distinct departments
    const deptRes = await request(app).get('/api/employees/departments').set('Authorization', `Bearer ${a.hrToken}`);
    expect(deptRes.status).toBe(200);
    expect(deptRes.body.departments).toContain('Engineering');
  });

  it('Lifecycle, Invite/Register, Leave carry-over, Resignations, and Profile flows', async () => {
    const a = await createTenant('co_flow', 'flow');
    jest.spyOn(EmailService, 'sendEmployeeInvitation').mockResolvedValue({ success: true });
    jest.spyOn(N8nService, 'triggerLeaveNotification').mockResolvedValue({ success: true });

    // Invite -> Verify -> Register
    const inviteRes = await request(app)
      .post('/api/employees/invite')
      .set('Authorization', `Bearer ${a.hrToken}`)
      .send({ name: 'New Hire', email: 'newhire@example.com', position: 'Analyst', department: 'Finance', salary: 400000 });
    expect(inviteRes.status).toBe(201);
    const inviteToken = inviteRes.body.employee.invitationToken;

    const verifyRes = await request(app).get(`/api/employees/invite/verify?token=${inviteToken}`);
    expect(verifyRes.status).toBe(200);

    const regRes = await request(app)
      .post('/api/employees/register')
      .send({ token: inviteToken, password: 'StrongPass1', acceptTerms: true });
    expect(regRes.status).toBe(201);

    // Promote, transfer, warn, reactivate
    expect((await request(app).post(`/api/employees/${a.empDoc._id}/promote`).set('Authorization', `Bearer ${a.hrToken}`).send({ toPosition: 'Lead', reason: 'Impact' })).status).toBe(200);
    expect((await request(app).post(`/api/employees/${a.empDoc._id}/transfer`).set('Authorization', `Bearer ${a.hrToken}`).send({ toDept: 'Product', reason: 'Reorg' })).status).toBe(200);
    expect((await request(app).post(`/api/employees/${a.empDoc._id}/warning`).set('Authorization', `Bearer ${a.hrToken}`).send({ type: 'verbal', reason: 'Late' })).status).toBe(200);
    expect((await request(app).post(`/api/employees/${a.empDoc._id}/reactivate`).set('Authorization', `Bearer ${a.hrToken}`)).status).toBe(200);

    // Leave carry-over math: prior year used 6 of 10 -> 4 carried over (capped by maxCarryOver=5) -> 14 available this year
    await LeaveRequest.create({
      companyId: 'co_flow',
      employeeId: a.empDoc._id,
      leaveTypeId: a.leaveType._id,
      startDate: new Date('2025-05-01'),
      endDate: new Date('2025-05-06'),
      reason: 'Last year',
      status: 'approved'
    });
    const carryReq = await request(app)
      .post('/api/leave/request')
      .set('Authorization', `Bearer ${a.empToken}`)
      .send({ leaveTypeId: a.leaveType._id, startDate: '2026-07-01', endDate: '2026-07-12', reason: '12 days using carryover' });
    expect(carryReq.status).toBe(201);

    // Resignation submit & HR review
    const resignRes = await request(app)
      .post('/api/employees/resign')
      .set('Authorization', `Bearer ${a.empToken}`)
      .send({ reason: 'Relocating', lastWorkingDay: '2026-08-31' });
    expect(resignRes.status).toBe(201);

    const listResign = await request(app).get('/api/employees/resignations').set('Authorization', `Bearer ${a.hrToken}`);
    expect(listResign.status).toBe(200);
    expect(listResign.body.requests).toHaveLength(1);

    const reviewRes = await request(app)
      .put(`/api/employees/resignations/${resignRes.body.request._id}/review`)
      .set('Authorization', `Bearer ${a.hrToken}`)
      .send({ status: 'approved' });
    expect(reviewRes.status).toBe(200);

    // Profile get & company settings update by HR
    expect((await request(app).get('/api/profile').set('Authorization', `Bearer ${a.hrToken}`)).status).toBe(200);
    expect((await request(app).put('/api/profile').set('Authorization', `Bearer ${a.hrToken}`).send({ name: 'HR Updated', companyName: 'Flow Co' })).status).toBe(200);
    expect((await request(app).post('/api/profile/change-password').set('Authorization', `Bearer ${a.hrToken}`).send({ currentPassword: 'StrongPass1', newPassword: 'ChangedPass2' })).status).toBe(200);
  });
});
