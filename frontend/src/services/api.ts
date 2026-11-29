import axios from 'axios';

const API_URL = import.meta.env.VITE_API_URL || '/api';

export const apiClient = axios.create({
  baseURL: API_URL,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Interceptor to inject JWT from localStorage
apiClient.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('intellihr_token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// Response interceptor (M5):
// Uses window.location.assign('/login') for full-state session reset outside React Router context.
// Excludes /auth/* requests so failed logins or resets never cause a redirect loop.
apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error?.response?.status;
    const requestUrl = String(error?.config?.url || '');
    const isAuthPath = requestUrl.includes('/auth/');
    const message = String(error?.response?.data?.message || '');

    if (!isAuthPath) {
      const isInactive403 =
        status === 403 &&
        (message.toLowerCase().includes('not active') || message.toLowerCase().includes('suspended'));

      if (status === 401 || isInactive403) {
        localStorage.removeItem('intellihr_token');
        localStorage.removeItem('intellihr_user');
        if (typeof window !== 'undefined' && window.location.pathname !== '/login') {
          window.location.assign('/login');
        }
      } else if (status === 403 && typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('intellihr:toast', {
            detail: {
              type: 'error',
              title: 'Access denied',
              message: message || 'You do not have permission to perform this action.'
            }
          })
        );
      }
    }

    return Promise.reject(error);
  }
);

// API Mappings
export const api = {
  // Auth
  auth: {
    login: async (credentials: any) => {
      const response = await apiClient.post('/auth/login', credentials);
      return response.data;
    },
    signup: async (data: any) => {
      const response = await apiClient.post('/auth/signup', data);
      return response.data;
    },
    getMe: async () => {
      const response = await apiClient.get('/auth/me');
      return response.data;
    },
  },

  // Employees
  employees: {
    list: async (filters: { search?: string; department?: string; status?: string; page?: number; limit?: number }) => {
      const response = await apiClient.get('/employees', { params: filters });
      return response.data;
    },
    get: async (id: string) => {
      const response = await apiClient.get(`/employees/${id}`);
      return response.data;
    },
    create: async (formData: FormData) => {
      const response = await apiClient.post('/employees', formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      return response.data;
    },
    update: async (id: string, formData: FormData) => {
      const response = await apiClient.put(`/employees/${id}`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      return response.data;
    },
    delete: async (id: string) => {
      const response = await apiClient.delete(`/employees/${id}`);
      return response.data;
    },
    invite: async (data: { name: string; email: string; phone?: string; position: string; department: string; salary?: number }) => {
      const response = await apiClient.post('/employees/invite', data);
      return response.data;
    },
    verifyInvite: async (token: string) => {
      const response = await apiClient.get('/employees/invite/verify', { params: { token } });
      return response.data;
    },
    promote: async (id: string, data: { toPosition: string; date?: string; reason: string }) => {
      const response = await apiClient.post(`/employees/${id}/promote`, data);
      return response.data;
    },
    transfer: async (id: string, data: { toDept: string; date?: string; reason: string }) => {
      const response = await apiClient.post(`/employees/${id}/transfer`, data);
      return response.data;
    },
    warn: async (id: string, data: { type: 'verbal' | 'written' | 'final'; date?: string; reason: string }) => {
      const response = await apiClient.post(`/employees/${id}/warning`, data);
      return response.data;
    },
    suspend: async (id: string, data: { startDate: string; endDate: string; reason: string; paid: boolean }) => {
      const response = await apiClient.post(`/employees/${id}/suspend`, data);
      return response.data;
    },
    terminate: async (id: string, data: { type: 'layoff' | 'fired'; reason: string; date?: string }) => {
      const response = await apiClient.post(`/employees/${id}/terminate`, data);
      return response.data;
    },
    resign: async (data: { reason: string; lastWorkingDay: string }) => {
      const response = await apiClient.post('/employees/resign', data);
      return response.data;
    },
    resignations: async () => {
      const response = await apiClient.get('/employees/resignations');
      return response.data;
    },
    reviewResignation: async (id: string, status: 'approved' | 'rejected') => {
      const response = await apiClient.put(`/employees/resignations/${id}/review`, { status });
      return response.data;
    },
    getPhoto: async (id: string): Promise<Blob> => {
      const response = await apiClient.get(`/employees/${id}/photo`, { responseType: 'blob' });
      return response.data;
    },
    departments: async (): Promise<{ departments: string[] }> => {
      const response = await apiClient.get('/employees/departments');
      return response.data;
    },
    downloadOfferLetter: async (id: string): Promise<Blob> => {
      const response = await apiClient.get(`/employees/${id}/offer-letter`, { responseType: 'blob' });
      return response.data;
    },
    downloadContract: async (id: string): Promise<Blob> => {
      const response = await apiClient.get(`/employees/${id}/contract`, { responseType: 'blob' });
      return response.data;
    },
  },

  leaveTypes: {
    list: async () => {
      const response = await apiClient.get('/leave-types');
      return response.data;
    },
    create: async (data: { name: string; allowedDays: number; carryOver: boolean; requiresApproval: boolean }) => {
      const response = await apiClient.post('/leave-types', data);
      return response.data;
    },
    update: async (id: string, data: { name: string; allowedDays: number; carryOver: boolean; requiresApproval: boolean }) => {
      const response = await apiClient.put(`/leave-types/${id}`, data);
      return response.data;
    },
    delete: async (id: string, soft: boolean = false) => {
      const response = await apiClient.delete(`/leave-types/${id}`, {
        params: soft ? { soft: 'true' } : undefined
      });
      return response.data;
    },
  },

  // Attendance
  attendance: {
    checkIn: async () => {
      const response = await apiClient.post('/attendance/checkin');
      return response.data;
    },
    checkOut: async () => {
      const response = await apiClient.post('/attendance/checkout');
      return response.data;
    },
    getReport: async (params: { month: number; year: number; employeeId?: string }) => {
      const response = await apiClient.get('/attendance/report', { params });
      return response.data;
    },
  },

  // Leaves
  leaves: {
    list: async (params?: { status?: string; employeeId?: string }) => {
      const response = await apiClient.get('/leave', { params });
      return response.data;
    },
    submit: async (data: { leaveTypeId: string; startDate: string; endDate: string; reason: string }) => {
      const response = await apiClient.post('/leave/request', data);
      return response.data;
    },
    approve: async (id: string) => {
      const response = await apiClient.put(`/leave/${id}/approve`);
      return response.data;
    },
    reject: async (id: string) => {
      const response = await apiClient.put(`/leave/${id}/reject`);
      return response.data;
    },
    summary: async () => {
      const response = await apiClient.get('/leave/summary');
      return response.data;
    },
  },

  // Payroll
  payroll: {
    list: async (params: { month: number; year: number }) => {
      const response = await apiClient.get('/payroll', { params });
      return response.data;
    },
    summary: async (months: number = 6) => {
      const response = await apiClient.get('/payroll/summary', { params: { months } });
      return response.data;
    },
    run: async (data: { month: number; year: number }) => {
      const response = await apiClient.post('/payroll/run', data);
      return response.data;
    },
    downloadPayslip: async (id: string): Promise<Blob> => {
      const response = await apiClient.get(`/payroll/${id}/payslip`, { responseType: 'blob' });
      return response.data;
    },
  },

  // AI Agent
  ai: {
    ask: async (question: string) => {
      const response = await apiClient.post('/ai/ask', { question });
      return response.data;
    },
  },

  profile: {
    get: async () => {
      const response = await apiClient.get('/profile');
      return response.data;
    },
    update: async (data: any) => {
      const response = await apiClient.put('/profile', data);
      return response.data;
    },
    changePassword: async (data: { currentPassword: string; newPassword: string }) => {
      const response = await apiClient.post('/profile/change-password', data);
      return response.data;
    },
  },
};
