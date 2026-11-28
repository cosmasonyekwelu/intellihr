import React, { Suspense, lazy } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { PrivateRoute } from './components/PrivateRoute';
import { DashboardLayout } from './layouts/DashboardLayout';
import { ToastProvider } from './components/ui/Toast';
import { CompanyProvider } from './contexts/CompanyContext';

// Public Pages (eager)
import { Landing } from './pages/Landing';
import { Login } from './pages/Login';
import { Signup } from './pages/Signup';
import { ResetPassword } from './pages/ResetPassword';
import { ForgotPassword } from './pages/ForgotPassword';
import { EmployeeRegister } from './pages/EmployeeRegister';

// Protected Pages (route-level code splitting)
const Dashboard = lazy(() => import('./pages/Dashboard').then((m) => ({ default: m.Dashboard })));
const Employees = lazy(() => import('./pages/Employees').then((m) => ({ default: m.Employees })));
const Attendance = lazy(() => import('./pages/Attendance').then((m) => ({ default: m.Attendance })));
const LeaveRequests = lazy(() => import('./pages/LeaveRequests').then((m) => ({ default: m.LeaveRequests })));
const Payroll = lazy(() => import('./pages/Payroll').then((m) => ({ default: m.Payroll })));
const LeaveTypes = lazy(() => import('./pages/LeaveTypes').then((m) => ({ default: m.LeaveTypes })));
const Profile = lazy(() => import('./pages/Profile').then((m) => ({ default: m.Profile })));
const Resignations = lazy(() => import('./pages/Resignations').then((m) => ({ default: m.Resignations })));

const PageFallback = () => (
  <div className="flex min-h-[240px] items-center justify-center text-sm font-medium text-slate-500">
    Loading workspace...
  </div>
);

export const App: React.FC = () => {
  return (
    <ToastProvider>
      <CompanyProvider>
        <Router>
          <Suspense fallback={<PageFallback />}>
            <Routes>
              <Route path="/" element={<Landing />} />
              <Route path="/login" element={<Login />} />
              <Route path="/signup" element={<Signup />} />
              <Route path="/forgot-password" element={<ForgotPassword />} />
              <Route path="/reset-password" element={<ResetPassword />} />
              <Route path="/register/employee" element={<EmployeeRegister />} />

              <Route
                path="/dashboard"
                element={
                  <PrivateRoute>
                    <DashboardLayout>
                      <Dashboard />
                    </DashboardLayout>
                  </PrivateRoute>
                }
              />
              <Route
                path="/employees"
                element={
                  <PrivateRoute allowedRoles={['hr']}>
                    <DashboardLayout>
                      <Employees />
                    </DashboardLayout>
                  </PrivateRoute>
                }
              />
              <Route
                path="/attendance"
                element={
                  <PrivateRoute>
                    <DashboardLayout>
                      <Attendance />
                    </DashboardLayout>
                  </PrivateRoute>
                }
              />
              <Route
                path="/leaves"
                element={
                  <PrivateRoute>
                    <DashboardLayout>
                      <LeaveRequests />
                    </DashboardLayout>
                  </PrivateRoute>
                }
              />
              <Route
                path="/leave-types"
                element={
                  <PrivateRoute allowedRoles={['hr']}>
                    <DashboardLayout>
                      <LeaveTypes />
                    </DashboardLayout>
                  </PrivateRoute>
                }
              />
              <Route
                path="/payroll"
                element={
                  <PrivateRoute>
                    <DashboardLayout>
                      <Payroll />
                    </DashboardLayout>
                  </PrivateRoute>
                }
              />
              <Route
                path="/resignations"
                element={
                  <PrivateRoute allowedRoles={['hr']}>
                    <DashboardLayout>
                      <Resignations />
                    </DashboardLayout>
                  </PrivateRoute>
                }
              />
              <Route
                path="/profile"
                element={
                  <PrivateRoute>
                    <DashboardLayout>
                      <Profile />
                    </DashboardLayout>
                  </PrivateRoute>
                }
              />

              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </Router>
      </CompanyProvider>
    </ToastProvider>
  );
};

export default App;
