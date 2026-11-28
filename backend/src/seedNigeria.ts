import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { Company } from './models/Company';
import { User } from './models/User';
import { Employee } from './models/Employee';
import { Attendance } from './models/Attendance';
import { Payroll } from './models/Payroll';
import { LeaveRequest } from './models/LeaveRequest';
import { LeavePolicyService } from './services/leavePolicyService';

dotenv.config();

const companyId = process.env.SEED_COMPANY_ID || 'co_ng_demo';
const companyName = process.env.SEED_COMPANY_NAME || 'Kinetic People Solutions Ltd';
const hrPassword = process.env.SEED_HR_PASSWORD || 'HrDemo123!';
const employeePassword = process.env.SEED_EMPLOYEE_PASSWORD || 'Employee123!';

const employees = [
  {
    name: 'Tunde Adebayo',
    email: 'tunde.adebayo@kineticpeople.ng',
    phone: '+2348012340101',
    address: 'Lekki Phase 1, Lagos',
    position: 'Senior Software Engineer',
    department: 'Engineering',
    salary: 1450000,
    performanceRating: 4
  },
  {
    name: 'Amaka Nwosu',
    email: 'amaka.nwosu@kineticpeople.ng',
    phone: '+2348012340102',
    address: 'Garki, Abuja',
    position: 'HR Business Partner',
    department: 'People Operations',
    salary: 950000,
    performanceRating: 5
  },
  {
    name: 'Chinedu Eze',
    email: 'chinedu.eze@kineticpeople.ng',
    phone: '+2348012340103',
    address: 'Independence Layout, Enugu',
    position: 'Payroll Analyst',
    department: 'Finance',
    salary: 780000,
    performanceRating: 4
  },
  {
    name: 'Fatima Bello',
    email: 'fatima.bello@kineticpeople.ng',
    phone: '+2348012340104',
    address: 'Wuse 2, Abuja',
    position: 'Customer Success Lead',
    department: 'Customer Success',
    salary: 840000,
    performanceRating: 4
  },
  {
    name: 'Musa Abdullahi',
    email: 'musa.abdullahi@kineticpeople.ng',
    phone: '+2348012340105',
    address: 'Nassarawa GRA, Kano',
    position: 'Operations Manager',
    department: 'Operations',
    salary: 1020000,
    performanceRating: 3
  },
  {
    name: 'Ifeoma Okafor',
    email: 'ifeoma.okafor@kineticpeople.ng',
    phone: '+2348012340106',
    address: 'Trans Amadi, Port Harcourt',
    position: 'Product Manager',
    department: 'Product',
    salary: 1200000,
    performanceRating: 5
  },
  {
    name: 'Segun Olawale',
    email: 'segun.olawale@kineticpeople.ng',
    phone: '+2348012340107',
    address: 'Bodija, Ibadan',
    position: 'Sales Executive',
    department: 'Sales',
    salary: 620000,
    performanceRating: 3
  },
  {
    name: 'Aisha Balogun',
    email: 'aisha.balogun@kineticpeople.ng',
    phone: '+2348012340108',
    address: 'Ikeja GRA, Lagos',
    position: 'Legal Officer',
    department: 'Legal',
    salary: 890000,
    performanceRating: 4
  },
  {
    name: 'Emeka Obi',
    email: 'emeka.obi@kineticpeople.ng',
    phone: '+2348012340109',
    address: 'Awka Road, Onitsha',
    position: 'UX Designer',
    department: 'Design',
    salary: 710000,
    performanceRating: 3
  },
  {
    name: 'Zainab Yusuf',
    email: 'zainab.yusuf@kineticpeople.ng',
    phone: '+2348012340110',
    address: 'Barnawa, Kaduna',
    position: 'Data Analyst',
    department: 'Analytics',
    salary: 760000,
    performanceRating: 4
  },
  {
    name: 'Kunle Ajayi',
    email: 'kunle.ajayi@kineticpeople.ng',
    phone: '+2348012340111',
    address: 'Surulere, Lagos',
    position: 'Facilities Coordinator',
    department: 'Operations',
    salary: 480000,
    performanceRating: 3
  },
  {
    name: 'Blessing Udo',
    email: 'blessing.udo@kineticpeople.ng',
    phone: '+2348012340112',
    address: 'Uyo Central, Akwa Ibom',
    position: 'Recruitment Specialist',
    department: 'People Operations',
    salary: 690000,
    performanceRating: 4
  }
];

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());

const recentWeekdays = (count: number) => {
  const days: Date[] = [];
  const cursor = new Date();

  while (days.length < count) {
    const day = cursor.getDay();
    if (day !== 0 && day !== 6) {
      days.push(startOfDay(new Date(cursor)));
    }
    cursor.setDate(cursor.getDate() - 1);
  }

  return days.reverse();
};

const netPay = (salary: number, performanceRating: number) => {
  const tax = Math.round(salary * 0.12);
  const pension = Math.round(salary * 0.08);
  const loan = 0;
  const bonuses = performanceRating >= 4 ? 50000 : 0;
  return {
    grossSalary: salary,
    deductions: { tax, pension, loan },
    bonuses,
    netSalary: salary - tax - pension - loan + bonuses
  };
};

const upsertUser = async (payload: {
  name: string;
  email: string;
  phone?: string;
  password: string;
  role: 'hr' | 'employee';
  employeeId?: mongoose.Types.ObjectId;
}) => {
  const passwordHash = await bcrypt.hash(payload.password, 10);
  return User.findOneAndUpdate(
    { email: payload.email.toLowerCase() },
    {
      name: payload.name,
      email: payload.email.toLowerCase(),
      phone: payload.phone || '',
      companyId,
      passwordHash,
      role: payload.role,
      employeeId: payload.employeeId || null,
      profileCompleted: true,
      isActive: true
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
};

const seed = async () => {
  const mongoUri = process.env.MONGODB_URI;
  if (!mongoUri) {
    throw new Error('MONGODB_URI is required to run the Nigerian demo seed.');
  }

  await mongoose.connect(mongoUri);

  await Company.findOneAndUpdate(
    { companyId },
    {
      companyId,
      name: companyName,
      settings: {
        timezone: 'Africa/Lagos',
        currency: 'NGN'
      }
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );

  const annualLeave = await LeavePolicyService.ensureAnnualLeave(companyId);

  const hrUser = await upsertUser({
    name: 'Adaeze Okonkwo',
    email: 'hr@kineticpeople.ng',
    phone: '+2348012340001',
    password: hrPassword,
    role: 'hr'
  });

  const current = new Date();
  const currentMonth = current.getMonth() + 1;
  const currentYear = current.getFullYear();
  const attendanceDays = recentWeekdays(12);

  const employeeDocs = [];

  for (const [index, employee] of employees.entries()) {
    const hireDate = new Date(currentYear - (index % 4), index % 12, 1 + index);
    const employeeDoc = await Employee.findOneAndUpdate(
      { companyId, email: employee.email.toLowerCase() },
      {
        ...employee,
        email: employee.email.toLowerCase(),
        companyId,
        hireDate,
        status: 'active',
        invitationToken: '',
        invitationExpires: null
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    const user = await upsertUser({
      name: employee.name,
      email: employee.email,
      phone: employee.phone,
      password: employeePassword,
      role: 'employee',
      employeeId: employeeDoc._id
    });

    employeeDoc.userId = user._id;
    await employeeDoc.save();
    employeeDocs.push(employeeDoc);

    for (const [dayIndex, date] of attendanceDays.entries()) {
      const status = (index + dayIndex) % 11 === 0 ? 'absent' : (index + dayIndex) % 7 === 0 ? 'late' : 'present';
      const checkIn = status === 'absent' ? null : new Date(date.getFullYear(), date.getMonth(), date.getDate(), status === 'late' ? 9 : 8, status === 'late' ? 45 : 15);
      const checkOut = status === 'absent' ? null : new Date(date.getFullYear(), date.getMonth(), date.getDate(), 17, 30);
      const dateStr = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

      await Attendance.findOneAndUpdate(
        { companyId, employeeId: employeeDoc._id, date: dateStr },
        { companyId, employeeId: employeeDoc._id, date: dateStr, status, checkIn, checkOut },
        { upsert: true, new: true }
      );
    }

    const payroll = netPay(employee.salary, employee.performanceRating);
    await Payroll.findOneAndUpdate(
      { companyId, employeeId: employeeDoc._id, month: currentMonth, year: currentYear },
      {
        companyId,
        employeeId: employeeDoc._id,
        month: currentMonth,
        year: currentYear,
        ...payroll,
        generatedAt: new Date()
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
  }

  if (annualLeave) {
    const leaveSamples = [
      { employee: employeeDocs[1], startOffset: 14, days: 5, status: 'approved', reason: 'Family holiday in Calabar' },
      { employee: employeeDocs[3], startOffset: 24, days: 3, status: 'pending', reason: 'Personal annual leave request' },
      { employee: employeeDocs[5], startOffset: 38, days: 7, status: 'approved', reason: 'Planned annual vacation' },
      { employee: employeeDocs[9], startOffset: 45, days: 2, status: 'pending', reason: 'Rest days after project delivery' }
    ];

    for (const sample of leaveSamples) {
      const startDate = startOfDay(new Date());
      startDate.setDate(startDate.getDate() + sample.startOffset);
      const endDate = startOfDay(startDate);
      endDate.setDate(startDate.getDate() + sample.days - 1);

      await LeaveRequest.findOneAndUpdate(
        {
          companyId,
          employeeId: sample.employee._id,
          leaveTypeId: annualLeave._id,
          startDate
        },
        {
          companyId,
          employeeId: sample.employee._id,
          leaveTypeId: annualLeave._id,
          startDate,
          endDate,
          reason: sample.reason,
          status: sample.status,
          approvedBy: sample.status === 'approved' ? hrUser._id : null
        },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );
    }
  }

  console.log('Nigerian demo data seeded successfully.');
  console.log(`Company: ${companyName} (${companyId})`);
  console.log(`HR login: hr@kineticpeople.ng / ${hrPassword}`);
  console.log(`Employee password for seeded staff: ${employeePassword}`);
  console.log(`Annual Leave: 21 days per staff, carry-over enabled.`);

  await mongoose.disconnect();
};

seed().catch(async (error) => {
  console.error('Nigerian demo seed failed:', error.message);
  await mongoose.disconnect();
  process.exit(1);
});
