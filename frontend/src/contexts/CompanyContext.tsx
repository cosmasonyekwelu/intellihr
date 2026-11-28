import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { api } from '../services/api';

interface CompanyContextValue {
  companyName: string;
  currency: string;
  locale: string;
  timezone: string;
  refreshCompany: () => Promise<void>;
}

const defaultCompany: CompanyContextValue = {
  companyName: '',
  currency: 'NGN',
  locale: 'en-NG',
  timezone: 'Africa/Lagos',
  refreshCompany: async () => {}
};

const CompanyContext = createContext<CompanyContextValue>(defaultCompany);

export const CompanyProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [companyName, setCompanyName] = useState('');
  const [currency, setCurrency] = useState('NGN');
  const [locale, setLocale] = useState('en-NG');
  const [timezone, setTimezone] = useState('Africa/Lagos');

  const refreshCompany = async () => {
    const token = localStorage.getItem('intellihr_token');
    if (!token) return;
    try {
      const data = await api.auth.getMe();
      const settings = data?.company?.settings;
      if (data?.company?.name) setCompanyName(data.company.name);
      if (settings?.currency) setCurrency(settings.currency);
      if (settings?.locale) {
        setLocale(settings.locale);
      } else if (settings?.currency) {
        setLocale(settings.currency === 'NGN' ? 'en-NG' : 'en-US');
      }
      if (settings?.timezone) setTimezone(settings.timezone);
    } catch {
      // Keep safe NGN/en-NG fallback
    }
  };

  useEffect(() => {
    refreshCompany();
  }, []);

  const value = useMemo(
    () => ({ companyName, currency, locale, timezone, refreshCompany }),
    [companyName, currency, locale, timezone]
  );

  return <CompanyContext.Provider value={value}>{children}</CompanyContext.Provider>;
};

export const useCompany = () => useContext(CompanyContext);
