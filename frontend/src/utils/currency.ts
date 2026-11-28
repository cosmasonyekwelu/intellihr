export interface CurrencyOptions {
  currency?: string;
  locale?: string;
  minimumFractionDigits?: number;
  maximumFractionDigits?: number;
}

export const formatCurrency = (
  amount: number,
  options: CurrencyOptions = {}
): string => {
  const {
    currency = 'NGN',
    locale = currency === 'NGN' ? 'en-NG' : 'en-US',
    minimumFractionDigits = 2,
    maximumFractionDigits = 2
  } = options;

  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits,
    maximumFractionDigits
  }).format(Number(amount) || 0);
};

export const formatNaira = (value: number, options?: CurrencyOptions) =>
  formatCurrency(value, {
    currency: 'NGN',
    locale: 'en-NG',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
    ...options
  });

export const formatCompactNaira = (value: number, options?: CurrencyOptions) => {
  const currency = options?.currency || 'NGN';
  const locale = options?.locale || (currency === 'NGN' ? 'en-NG' : 'en-US');
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    notation: 'compact',
    maximumFractionDigits: 1
  }).format(Number(value) || 0);
};
