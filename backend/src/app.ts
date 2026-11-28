import express from 'express';
import mongoose from 'mongoose';
import cors from 'cors';
import dotenv from 'dotenv';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import multer from 'multer';

// Route Imports
import authRoutes from './routes/authRoutes';
import employeeRoutes from './routes/employeeRoutes';
import attendanceRoutes from './routes/attendanceRoutes';
import leaveRoutes from './routes/leaveRoutes';
import payrollRoutes from './routes/payrollRoutes';
import aiRoutes from './routes/aiRoutes';
import leaveTypeRoutes from './routes/leaveTypeRoutes';
import profileRoutes from './routes/profileRoutes';

// Load variables
dotenv.config();

const app = express();
app.set('trust proxy', 1);
const PORT = process.env.PORT || 5000;
const isProduction = process.env.NODE_ENV === 'production';
const allowedOrigins = (process.env.CORS_ORIGIN || process.env.FRONTEND_URL || '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

if (isProduction) {
  ['JWT_SECRET', 'MONGODB_URI', 'FRONTEND_URL'].forEach((key) => {
    if (!process.env[key]) {
      throw new Error(`${key} is required in production`);
    }
  });

  if (allowedOrigins.length === 0) {
    throw new Error('CORS_ORIGIN or FRONTEND_URL is required in production');
  }
}

const writeStartupLog = (message: string) => {
  process.stdout.write(`${message}\n`);
};

const describeMongoUri = (uri: string) => {
  try {
    const parsed = new URL(uri);
    const database = parsed.pathname?.replace('/', '') || '(no database name)';
    return `${parsed.protocol}//${parsed.hostname}${parsed.port ? `:${parsed.port}` : ''}/${database}`;
  } catch {
    return '(invalid MongoDB URI format)';
  }
};

const getMongoDatabaseName = (uri: string) => {
  try {
    return new URL(uri).pathname.replace('/', '').trim();
  } catch {
    return '';
  }
};

if (isProduction && !getMongoDatabaseName(process.env.MONGODB_URI as string)) {
  throw new Error('MONGODB_URI must include a database name, for example mongodb+srv://USER:PASSWORD@cluster.mongodb.net/intellihr?retryWrites=true&w=majority');
}

// Security & Parsing Middleware
app.use(helmet());
app.use(cors({
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.length === 0 || allowedOrigins.includes(origin)) {
      return callback(null, true);
    }

    const corsError: any = new Error('Not allowed by CORS');
    corsError.status = 403;
    return callback(corsError);
  },
  credentials: true
}));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const isTest = process.env.NODE_ENV === 'test';

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many authentication attempts. Please try again later.' }
});

const inviteLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many invitation requests. Please try again later.' }
});

const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => isTest,
  message: { message: 'Too many requests. Please try again later.' }
});

app.use(globalLimiter);
app.use('/api/auth/login', authLimiter);
app.use('/api/auth/signup', authLimiter);
app.use('/api/auth/forgot-password', authLimiter);
app.use('/api/auth/reset-password', authLimiter);
app.use('/api/employees/invite', inviteLimiter);
app.use('/api/employees/invite/verify', inviteLimiter);

// Register Routes
app.use('/api/auth', authRoutes);
app.use('/api/employees', employeeRoutes);
app.use('/api/attendance', attendanceRoutes);
app.use('/api/leave', leaveRoutes);
app.use('/api/leave-types', leaveTypeRoutes);
app.use('/api/payroll', payrollRoutes);
app.use('/api/profile', profileRoutes);
app.use('/api/ai', aiRoutes);

// Root Endpoint
app.get('/', (req, res) => {
  res.json({
    message: 'Welcome to IntelliHR HR & Payroll Automation Platform API',
    status: 'online',
    version: '1.0.0'
  });
});

// Global JSON Error Handler
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  let status = err.status || err.statusCode || 500;
  let message = err.message || 'Internal server error';

  if (err instanceof multer.MulterError) {
    status = 400;
  } else if (err.name === 'ZodError') {
    status = 400;
    message = 'Validation failed';
  } else if (err.name === 'CastError') {
    status = 400;
    message = 'Invalid identifier format';
  }

  const body: Record<string, any> = {
    message: status >= 500 ? 'Internal server error' : message
  };
  if (process.env.NODE_ENV !== 'production') {
    body.stack = err.stack;
  }
  res.status(status).json(body);
});

// Database Connection & Server Startup
const MONGODB_URI = process.env.MONGODB_URI;

if (require.main === module) {
  writeStartupLog('[Database] Attempting connection to MongoDB.');
  writeStartupLog(`[Database] Target: ${describeMongoUri(MONGODB_URI as string)}`);
  mongoose
    .connect(MONGODB_URI as string, {
      serverSelectionTimeoutMS: 15000,
      connectTimeoutMS: 15000
    })
    .then(() => {
      writeStartupLog('[Database] MongoDB Connected Successfully.');
      app.listen(PORT, () => {
        writeStartupLog(`[Server] IntelliHR backend running on port ${PORT}`);
      });
    })
    .catch((err) => {
      writeStartupLog(`[Database] Connection Error: ${err.name || 'MongoConnectionError'}`);
      writeStartupLog(`[Database] Details: ${err.message}`);
      writeStartupLog('[Database] Check MONGODB_URI, Atlas Network Access, database user credentials, and URL-encoded password characters.');
      setTimeout(() => process.exit(1), 3000);
    });
}

export default app;
