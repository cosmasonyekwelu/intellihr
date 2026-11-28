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
import { Payroll } from '../models/Payroll';
import { LeaveType } from '../models/LeaveType';
import { LeaveRequest } from '../models/LeaveRequest';
import { Conversation } from '../models/Conversation';
import { N8nService } from '../services/n8nService';

process.env.JWT_SECRET = 'test-jwt-secret-for-security-suite';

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
    Conversation.deleteMany({})
  ]);
  jest.restoreAllMocks();
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

describe('Security & Data-Correctness Fixes (C2, H1, H2, H3, H5, H6)', () => {
  const setupTenant = async (companyId: string, suffix: string) => {
    await Company.create({ companyId, name: `Company ${suffix}` });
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
      salary: 500000,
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

    return {
      hrUser,
      hrToken: signToken(hrUser),
      empDoc,
      empUser,
      empToken: signToken(empUser)
    };
  };

  it('C2: serves payslips & photos only via authenticated, tenant-scoped endpoints (cross-tenant -> 404)', async () => {
    const t1 = await setupTenant('co_t1', 't1');
    const t2 = await setupTenant('co_t2', 't2');

    const payslipsDir = path.join(__dirname, '..', '..', 'public', 'payslips');
    fs.mkdirSync(payslipsDir, { recursive: true });
    const pdfFilename = `payslip_test_${Date.now()}.pdf`;
    const pdfPath = path.join(payslipsDir, pdfFilename);
    fs.writeFileSync(pdfPath, '%PDF-1.4 test payslip');
    createdFiles.push(pdfPath);

    const payroll = await Payroll.create({
      companyId: 'co_t1',
      employeeId: t1.empDoc._id,
      month: 5,
      year: 2026,
      grossSalary: 500000,
      deductions: { tax: 60000, pension: 40000, loan: 0 },
      bonuses: 0,
      netSalary: 400000,
      payslipUrl: `/payslips/${pdfFilename}`
    });

    // Static /payslips route must not exist
    const staticRes = await request(app).get(`/payslips/${pdfFilename}`);
    expect(staticRes.status).toBe(404);

    // Unauthenticated API request -> 401
    const unauthRes = await request(app).get(`/api/payroll/${payroll._id}/payslip`);
    expect(unauthRes.status).toBe(401);

    // Same-tenant HR -> 200 PDF
    const hrRes = await request(app)
      .get(`/api/payroll/${payroll._id}/payslip`)
      .set('Authorization', `Bearer ${t1.hrToken}`);
    expect(hrRes.status).toBe(200);
    expect(hrRes.headers['content-type']).toContain('application/pdf');

    // Same-tenant owner employee -> 200 PDF
    const empRes = await request(app)
      .get(`/api/payroll/${payroll._id}/payslip`)
      .set('Authorization', `Bearer ${t1.empToken}`);
    expect(empRes.status).toBe(200);

    // Cross-tenant HR -> 404 (not 403)
    const crossRes = await request(app)
      .get(`/api/payroll/${payroll._id}/payslip`)
      .set('Authorization', `Bearer ${t2.hrToken}`);
    expect(crossRes.status).toBe(404);
  });

  it('H1: reject route rejects pending leave and rejects non-pending requests with 400', async () => {
    const t1 = await setupTenant('co_h1', 'h1');
    const leaveType = await LeaveType.create({
      companyId: 'co_h1',
      name: 'Annual Leave',
      allowedDays: 21,
      requiresApproval: true
    });
    const leaveReq = await LeaveRequest.create({
      companyId: 'co_h1',
      employeeId: t1.empDoc._id,
      leaveTypeId: leaveType._id,
      startDate: new Date('2026-06-01'),
      endDate: new Date('2026-06-03'),
      reason: 'Rest',
      status: 'pending'
    });

    const rejectRes = await request(app)
      .put(`/api/leave/${leaveReq._id}/reject`)
      .set('Authorization', `Bearer ${t1.hrToken}`);
    expect(rejectRes.status).toBe(200);
    expect(rejectRes.body.request.status).toBe('rejected');

    // Second attempt on non-pending request -> 400
    const repeatRes = await request(app)
      .put(`/api/leave/${leaveReq._id}/approve`)
      .set('Authorization', `Bearer ${t1.hrToken}`);
    expect(repeatRes.status).toBe(400);
  });

  it('H2: AI conversation history is scoped by { companyId, userId }', async () => {
    const t1 = await setupTenant('co_h2', 'h2');

    await Conversation.create({
      companyId: 'co_h2',
      userId: t1.hrUser._id,
      userQuestion: 'Confidential HR payroll question',
      aiAnswer: 'Confidential HR answer'
    });

    const copilotSpy = jest.spyOn(N8nService, 'triggerCopilot').mockResolvedValue({
      answer: 'Employee safe answer'
    });

    const res = await request(app)
      .post('/api/ai/ask')
      .set('Authorization', `Bearer ${t1.empToken}`)
      .send({ question: 'How do I check my leave balance?' });

    expect(res.status).toBe(200);
    expect(copilotSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        companyId: 'co_h2',
        recentHistory: []
      })
    );

    const saved = await Conversation.findOne({ companyId: 'co_h2', userId: t1.empUser._id });
    expect(saved).not.toBeNull();
    expect(saved?.userQuestion).toBe('How do I check my leave balance?');
  });

  it('H3: terminated user with existing JWT receives 401 and login returns 403', async () => {
    const t1 = await setupTenant('co_h3', 'h3');

    // Valid before termination
    const beforeRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${t1.empToken}`);
    expect(beforeRes.status).toBe(200);

    // HR terminates employee
    const termRes = await request(app)
      .post(`/api/employees/${t1.empDoc._id}/terminate`)
      .set('Authorization', `Bearer ${t1.hrToken}`)
      .send({ type: 'fired', reason: 'Policy violation' });
    expect(termRes.status).toBe(200);

    // Existing JWT is now rejected with 401
    const afterRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${t1.empToken}`);
    expect(afterRes.status).toBe(401);
    expect(afterRes.body.message).toBe('Account is not active');

    // Login attempt for inactive user returns 403
    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ email: t1.empUser.email, password: 'StrongPass1' });
    expect(loginRes.status).toBe(403);
    expect(loginRes.body.message).toBe('Account is not active');
  });

  it('H5: regex search input (((((((((( does not hang or 500, and SVG upload is rejected with 400', async () => {
    const t1 = await setupTenant('co_h5', 'h5');

    const searchRes = await request(app)
      .get('/api/employees')
      .query({ search: '((((((((((' })
      .set('Authorization', `Bearer ${t1.hrToken}`);
    expect(searchRes.status).toBe(200);
    expect(Array.isArray(searchRes.body.employees)).toBe(true);

    const svgPath = path.join(__dirname, 'malicious.svg');
    fs.writeFileSync(svgPath, '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    createdFiles.push(svgPath);

    const uploadRes = await request(app)
      .put(`/api/employees/${t1.empDoc._id}`)
      .set('Authorization', `Bearer ${t1.hrToken}`)
      .attach('photo', svgPath, { contentType: 'image/svg+xml' });
    expect(uploadRes.status).toBe(400);
    expect(uploadRes.headers['content-type']).toContain('application/json');
    expect(uploadRes.body.message).toContain('JPEG, PNG, and WebP');
  });

  it('H6: includes Helmet security headers and rate-limits /api/auth/login on the 11th request', async () => {
    const headerRes = await request(app).get('/');
    expect(headerRes.headers['x-content-type-options']).toBe('nosniff');
    expect(headerRes.headers['content-security-policy']).toBeDefined();

    let lastStatus = 0;
    for (let i = 0; i < 11; i++) {
      const res = await request(app)
        .post('/api/auth/login')
        .set('X-Forwarded-For', '203.0.113.55')
        .send({ email: 'nobody@test.com', password: 'WrongPassword1' });
      lastStatus = res.status;
    }
    expect(lastStatus).toBe(429);
  });
});
