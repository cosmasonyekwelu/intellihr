import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import path from 'path';
import fs from 'fs';
import app from '../app';
import { Company } from '../models/Company';
import { User } from '../models/User';
import { Employee } from '../models/Employee';

process.env.JWT_SECRET = 'test-jwt-secret-for-api-tests';

let mongoServer: MongoMemoryServer;

const uploadsDir = path.join(__dirname, '..', '..', 'public', 'uploads');
const payslipsDir = path.join(__dirname, '..', '..', 'public', 'payslips');

const cleanupRuntimeDirs = () => {
  for (const dir of [uploadsDir, payslipsDir]) {
    if (!fs.existsSync(dir)) continue;
    for (const entry of fs.readdirSync(dir)) {
      if (entry === '.gitkeep') continue;
      const fullPath = path.join(dir, entry);
      if (fs.statSync(fullPath).isFile()) {
        fs.unlinkSync(fullPath);
      }
    }
  }
};

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
});

afterEach(async () => {
  cleanupRuntimeDirs();
  await Promise.all([
    Company.deleteMany({}),
    User.deleteMany({}),
    Employee.deleteMany({})
  ]);
});

afterAll(async () => {
  cleanupRuntimeDirs();
  await mongoose.disconnect();
  await mongoServer.stop();
});

describe('Employee Documents & Photo Upload API (Real JWT)', () => {
  let employeeId: string;
  let hrToken: string;

  beforeEach(async () => {
    await Company.create({ companyId: 'test-company', name: 'Acme Nigeria Ltd' });
    const hrUser = await User.create({
      name: 'HR Tester',
      email: 'hr-doc@test.com',
      companyId: 'test-company',
      passwordHash: await bcrypt.hash('StrongPass1', 10),
      role: 'hr',
      isActive: true,
      tokenVersion: 0
    });
    hrToken = jwt.sign(
      {
        userId: hrUser._id.toString(),
        id: hrUser._id.toString(),
        name: hrUser.name,
        email: hrUser.email,
        companyId: hrUser.companyId,
        role: hrUser.role,
        tokenVersion: 0
      },
      process.env.JWT_SECRET as string,
      { expiresIn: '1h' }
    );

    const emp = await Employee.create({
      companyId: 'test-company',
      name: 'Test Employee',
      email: 'test@example.com',
      phone: '1234567890',
      position: 'Developer',
      department: 'Engineering',
      salary: 500000,
      hireDate: new Date(),
      status: 'active'
    });
    employeeId = emp._id.toString();
  });

  it('should generate an offer letter PDF with sanitized Content-Disposition', async () => {
    const res = await request(app)
      .get(`/api/employees/${employeeId}/offer-letter`)
      .set('Authorization', `Bearer ${hrToken}`);

    expect(res.status).toBe(200);
    expect(res.header['content-type']).toBe('application/pdf');
    expect(res.header['content-disposition']).toBe('attachment; filename="offer_letter_Test_Employee.pdf"');
  });

  it('should generate a contract PDF with sanitized Content-Disposition', async () => {
    const res = await request(app)
      .get(`/api/employees/${employeeId}/contract`)
      .set('Authorization', `Bearer ${hrToken}`);

    expect(res.status).toBe(200);
    expect(res.header['content-type']).toBe('application/pdf');
    expect(res.header['content-disposition']).toBe('attachment; filename="contract_Test_Employee.pdf"');
  });

  it('should upload an employee photo and stream it via authenticated photo endpoint', async () => {
    const testFilePath = path.join(__dirname, 'test-image.png');
    fs.writeFileSync(testFilePath, 'dummy png bytes');

    try {
      const res = await request(app)
        .put(`/api/employees/${employeeId}`)
        .set('Authorization', `Bearer ${hrToken}`)
        .attach('photo', testFilePath, { contentType: 'image/png' });

      expect(res.status).toBe(200);
      expect(res.body.employee.photoUrl).toContain('/uploads/photo-');

      const photoRes = await request(app)
        .get(`/api/employees/${employeeId}/photo`)
        .set('Authorization', `Bearer ${hrToken}`);
      expect(photoRes.status).toBe(200);
      expect(photoRes.header['content-type']).toBe('image/png');
    } finally {
      if (fs.existsSync(testFilePath)) fs.unlinkSync(testFilePath);
    }
  });
});
