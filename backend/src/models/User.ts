import { Schema, Types, model } from 'mongoose';

export interface IUser {
  name: string;
  email: string;
  phone: string;
  companyId: string;
  passwordHash: string;
  passwordResetTokenHash: string;
  passwordResetExpires: Date | null;
  role: 'hr' | 'employee';
  profileCompleted: boolean;
  isActive: boolean;
  tokenVersion: number;
  employeeId: Types.ObjectId | null;
}

const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    phone: { type: String, default: '', trim: true },
    companyId: { type: String, required: true, index: true },
    passwordHash: { type: String, required: true },
    passwordResetTokenHash: { type: String, default: '' },
    passwordResetExpires: { type: Date, default: null },
    role: {
      type: String,
      enum: ['hr', 'employee'],
      default: 'employee'
    },
    profileCompleted: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },
    tokenVersion: { type: Number, default: 0 },
    employeeId: { type: Schema.Types.ObjectId, ref: 'Employee', default: null }
  },
  { timestamps: true }
);

export const User = model<IUser>('User', userSchema);
