export const PASSWORD_RULES_MESSAGE =
  'Password must be at least 8 characters and include uppercase, lowercase, and a number';

/**
 * Matches backend passwordIsStrong(): >= 8 chars, at least one uppercase letter,
 * one lowercase letter, and one digit.
 */
export const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/;

export const isPasswordStrong = (password: string): boolean => PASSWORD_REGEX.test(password);

export const validatePassword = (password: string): string =>
  isPasswordStrong(password) ? '' : PASSWORD_RULES_MESSAGE;
