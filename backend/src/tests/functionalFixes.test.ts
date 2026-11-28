import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import axios from 'axios';
import fs from 'fs';
import path from 'path';
import app from '../app';
import { Company } from '../models/Company';
import { User } from '../models/User';
import { Employee } from '../models/Employee';
import { Payroll } from '../models/Payroll';
import { LeaveType } from '../models/LeaveType';
import { LeaveRequest } from '../models/LeaveRequest';
import { Attendance } from '../models/Attendance';
import { N8nService } from '../services/n8nService';

process.env.JWT_SECRET = 'test-jwt-secret-for-functional-suite';

let mongoServer: MongoMemoryServer;
const createdFiles: string[] = [];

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
  while (createdFiles.length > 0) {
    const file = createdFiles.pop();
    if (file && fs.existsSync(file)) {
      fs.unlinkSync(file);
    }
  }
  await Promise.all([
    Company.deleteMany({}),
    User.deleteMany({}),
    Employee.deleteMany({}),
    Payroll.deleteMany({}),
    LeaveType.deleteMany({}),
    LeaveRequest.deleteMany({}),
    Attendance.deleteMany({})
  ]);
  jest.restoreAllMocks();
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

describe('High & Medium Functional Fixes (H4, M1, M2, M3, M4, M6, M7)', () => {
  const setupTenant = async (companyId: string, suffix: string) => {
    await Company.create({
      companyId,
      name: `Company ${suffix}`,
      settings: { timezone: 'Africa/Lagos', currency: 'NGN', highPerformerBonus: 50000, slackChannel: '#hr-alerts' }
    });
    const passwordHash = await bcrypt.hash('StrongPass1', 10);

    const hrUser = await User.create({
      name: `HR ${suffix}`,
      email: `hr-${suffix}@test.com`,
      companyId,
      passwordHash,
      role: 'hr',
      isActive: true,
      tokenVersion: 0
    });

    const empDoc = await Employee.create({
      companyId,
      name: `Emp ${suffix}`,
      email: `emp-${suffix}@test.com`,
      position: 'Engineer',
      department: 'Engineering',
      salary: 1000000,
      performanceRating: 5,
      status: 'active'
    });

    const empUser = await User.create({
      name: `Emp ${suffix}`,
      email: `emp-${suffix}@test.com`,
      companyId,
      passwordHash,
      role: 'employee',
      employeeId: empDoc._id,
      isActive: true,
      tokenVersion: 0
    });

    empDoc.userId = empUser._id;
    await empDoc.save();

    return { hrUser, hrToken: signToken(hrUser), empDoc, empUser, empToken: signToken(empUser) };
  };

  it('H4 & M6: sends X-Webhook-Secret header and all 9 n8n templates have an IF node after Webhook', async () => {
    process.env.N8N_WEBHOOK_SECRET = 'super-secret-value';
    const postSpy = jest.spyOn(axios, 'post').mockResolvedValue({ status: 200, data: { success: true } });

    await N8nService.triggerSlackNewEmployee({ name: 'Ada' }, '#people-ops');

    expect(postSpy).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ secret: 'super-secret-value', channel: '#people-ops' }),
      expect.objectContaining({
        headers: expect.objectContaining({ 'X-Webhook-Secret': 'super-secret-value' })
      })
    );

    const n8nDir = path.join(__dirname, '..', '..', '..', 'n8n');
    const files = fs.readdirSync(n8nDir).filter((f) => f.endsWith('.json'));
    expect(files.length).toBe(9);

    for (const file of files) {
      const parsed = JSON.parse(fs.readFileSync(path.join(n8nDir, file), 'utf8'));
      const webhookNode = parsed.nodes.find((n: any) => n.type === 'n8n-nodes-base.webhook');
      expect(webhookNode).toBeDefined();
      const firstTarget = parsed.connections[webhookNode.name]?.main?.[0]?.[0]?.node;
      const targetNode = parsed.nodes.find((n: any) => n.name === firstTarget);
      expect(targetNode?.type).toBe('n8n-nodes-base.if');
    }
  });

  it('M1: payroll run uses 50000 NGN bonus and streams a complete PDF payslip', async () => {
    const t = await setupTenant('co_m1', 'm1');
    jest.spyOn(N8nService, 'triggerPayroll').mockResolvedValue({ success: true });

    const runRes = await request(app)
      .post('/api/payroll/run')
      .set('Authorization', `Bearer ${t.hrToken}`)
      .send({ month: 5, year: 2026 });

    expect(runRes.status).toBe(200);
    expect(runRes.body.count).toBe(1);

    const record = await Payroll.findOne({ companyId: 'co_m1', employeeId: t.empDoc._id });
    expect(record).not.toBeNull();
    expect(record?.bonuses).toBe(50000);

    const payslipPath = path.join(__dirname, '..', '..', 'public', 'payslips', path.basename(record!.payslipUrl));
    createdFiles.push(payslipPath);

    const pdfRes = await request(app)
      .get(`/api/payroll/${record!._id}/payslip`)
      .set('Authorization', `Bearer ${t.empToken}`);

    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect(pdfRes.body.length).toBeGreaterThan(0);
  });

  it('M2: leave balance includes pending+approved, re-checks on approval (409), and blocks referenced LeaveType delete (409)', async () => {
    const t = await setupTenant('co_m2', 'm2');
    jest.spyOn(N8nService, 'triggerLeaveNotification').mockResolvedValue({ success: true });

    const leaveType = await LeaveType.create({
      companyId: 'co_m2',
      name: 'Annual Leave',
      allowedDays: 5,
      carryOver: false,
      requiresApproval: true
    });

    // Submit 4 days (ok)
    const req1 = await request(app)
      .post('/api/leave/request')
      .set('Authorization', `Bearer ${t.empToken}`)
      .send({ leaveTypeId: leaveType._id, startDate: '2026-06-01', endDate: '2026-06-04', reason: 'Trip 1' });
    expect(req1.status).toBe(201);

    // Submit 3 more days -> exceeds pending (4) + requested (3) > 5 -> 400
    const req2 = await request(app)
      .post('/api/leave/request')
      .set('Authorization', `Bearer ${t.empToken}`)
      .send({ leaveTypeId: leaveType._id, startDate: '2026-06-10', endDate: '2026-06-12', reason: 'Trip 2' });
    expect(req2.status).toBe(400);
    expect(req2.body.message).toBe('Insufficient leave balance');

    // Deleting referenced LeaveType -> 409
    const delRes = await request(app)
      .delete(`/api/leave-types/${leaveType._id}`)
      .set('Authorization', `Bearer ${t.hrToken}`);
    expect(delRes.status).toBe(409);
    expect(delRes.body.message).toBe('Leave type in use');

    // Simulate balance change before approval (reduce allowedDays to 2)
    leaveType.allowedDays = 2;
    await leaveType.save();

    const approveRes = await request(app)
      .put(`/api/leave/${req1.body.request._id}/approve`)
      .set('Authorization', `Bearer ${t.hrToken}`);
    expect(approveRes.status).toBe(409);
    expect(approveRes.body.message).toBe('Balance changed since submission');

    const stillPending = await LeaveRequest.findById(req1.body.request._id);
    expect(stillPending?.status).toBe('pending');
  });

  it('M3: checkIn at 08:30 UTC in Africa/Lagos (09:30 local) is marked late', async () => {
    const t = await setupTenant('co_m3', 'm3');
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    jest.setSystemTime(new Date('2026-05-15T08:30:00.000Z'));

    const res = await request(app)
      .post('/api/attendance/checkin')
      .set('Authorization', `Bearer ${t.empToken}`);

    expect(res.status).toBe(201);
    expect(res.body.attendance.status).toBe('late');
  });

  it('M4: payroll and leave summary endpoints return real tenant-scoped data', async () => {
    const t = await setupTenant('co_m4', 'm4');
    const now = new Date();
    await Payroll.create({
      companyId: 'co_m4',
      employeeId: t.empDoc._id,
      month: now.getMonth() + 1,
      year: now.getFullYear(),
      grossSalary: 1000000,
      deductions: { tax: 120000, pension: 80000, loan: 0 },
      bonuses: 50000,
      netSalary: 850000
    });

    const lt = await LeaveType.create({ companyId: 'co_m4', name: 'Sick Leave', allowedDays: 10 });
    await LeaveRequest.create({
      companyId: 'co_m4',
      employeeId: t.empDoc._id,
      leaveTypeId: lt._id,
      startDate: new Date('2026-05-01'),
      endDate: new Date('2026-05-02'),
      reason: 'Flu',
      status: 'approved'
    });

    const payrollSumRes = await request(app)
      .get('/api/payroll/summary?months=6')
      .set('Authorization', `Bearer ${t.hrToken}`);
    expect(payrollSumRes.status).toBe(200);
    expect(payrollSumRes.body.summary).toHaveLength(6);
    expect(payrollSumRes.body.summary[5].net).toBe(850000);

    // Employee forbidden from company payroll summary
    const empPayrollSumRes = await request(app)
      .get('/api/payroll/summary?months=6')
      .set('Authorization', `Bearer ${t.empToken}`);
    expect(empPayrollSumRes.status).toBe(403);

    const leaveSumRes = await request(app)
      .get('/api/leave/summary')
      .set('Authorization', `Bearer ${t.hrToken}`);
    expect(leaveSumRes.status).toBe(200);
    expect(leaveSumRes.body.summary).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: 'Sick Leave', count: 1 })])
    );
  });

  it('M7: blocks mass assignment (role), enforces dynamic suspension window, and syncs profile name', async () => {
    const t = await setupTenant('co_m7', 'm7');

    // Mass assignment rejected with 400
    const badUpdate = await request(app)
      .put(`/api/employees/${t.empDoc._id}`)
      .set('Authorization', `Bearer ${t.hrToken}`)
      .send({ role: 'admin' });
    expect(badUpdate.status).toBe(400);
    expect(badUpdate.body.message).toBe('Field role is not editable');

    // Profile name sync
    const profileRes = await request(app)
      .put('/api/profile')
      .set('Authorization', `Bearer ${t.empToken}`)
      .send({ name: 'Updated Employee Name' });
    expect(profileRes.status).toBe(200);
    const syncedEmp = await Employee.findById(t.empDoc._id);
    expect(syncedEmp?.name).toBe('Updated Employee Name');

    // Suspend for 3 days starting now
    const now = Date.now();
    const start = new Date(now - 60_000).toISOString();
    const end = new Date(now + 3 * 24 * 60 * 60 * 1000).toISOString();
    const suspRes = await request(app)
      .post(`/api/employees/${t.empDoc._id}/suspend`)
      .set('Authorization', `Bearer ${t.hrToken}`)
      .send({ startDate: start, endDate: end, reason: 'Review', paid: false });
    expect(suspRes.status).toBe(200);

    // Blocked immediately (403)
    const blockedRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${t.empToken}`);
    expect(blockedRes.status).toBe(403);

    // After suspension window ends (4 days later), employee can log in without manual DB touch
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    jest.setSystemTime(new Date(now + 4 * 24 * 60 * 60 * 1000));
    const loginAfterRes = await request(app)
      .post('/api/auth/login')
      .set('X-Forwarded-For', '198.51.100.22')
      .send({ email: t.empUser.email, password: 'StrongPass1' });
    expect(loginAfterRes.status).toBe(200);
  });
});
