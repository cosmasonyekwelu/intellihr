import test from 'node:test';
import assert from 'node:assert/strict';
import { formatCurrency } from '../utils/currency.ts';
import { isPasswordStrong, validatePassword } from '../lib/password.ts';

test('formatCurrency defaults to NGN (₦100,000.00) and supports USD ($)', () => {
  const ngn = formatCurrency(100000);
  assert.ok(ngn.includes('₦') && ngn.includes('100,000.00'), `Expected NGN format, got: ${ngn}`);

  const usd = formatCurrency(100000, { currency: 'USD', locale: 'en-US' });
  assert.ok(usd.includes('$') && usd.includes('100,000.00'), `Expected USD format, got: ${usd}`);
});

test('password validator matches backend complexity rules (upper, lower, digit, >=8)', () => {
  assert.equal(isPasswordStrong('StrongPass1'), true);
  assert.equal(validatePassword('StrongPass1'), '');
  // Missing digit must fail even if it has a special char
  assert.equal(isPasswordStrong('Abcdefg!'), false);
  assert.notEqual(validatePassword('Abcdefg!'), '');
});
