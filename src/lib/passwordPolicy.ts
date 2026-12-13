export const MIN_COGNITO_PASSWORD_LENGTH = 8;

export interface PasswordPolicyStatus {
  readonly minLength: boolean;
  readonly hasUpperAndLower: boolean;
  readonly hasNumber: boolean;
  readonly hasSymbol: boolean;
  readonly satisfiedCount: number;
  readonly isValid: boolean;
}

const UPPERCASE_REGEX = /[A-Z]/;
const LOWERCASE_REGEX = /[a-z]/;
const DIGIT_REGEX = /\d/;
const SYMBOL_REGEX = /[^A-Za-z0-9\s]/;

/**
 * Evalúa en tiempo real si una contraseña cumple la política configurada en Amazon Cognito
 * (mínimo 8 caracteres, mayúsculas y minúsculas, número y símbolo).
 */
export function evaluateCognitoPassword(password: string): PasswordPolicyStatus {
  const safePassword = typeof password === 'string' ? password : '';

  const minLength = safePassword.length >= MIN_COGNITO_PASSWORD_LENGTH;
  const hasUpperAndLower =
    UPPERCASE_REGEX.test(safePassword) && LOWERCASE_REGEX.test(safePassword);
  const hasNumber = DIGIT_REGEX.test(safePassword);
  const hasSymbol = SYMBOL_REGEX.test(safePassword);

  const satisfiedCount =
    (minLength ? 1 : 0) +
    (hasUpperAndLower ? 1 : 0) +
    (hasNumber ? 1 : 0) +
    (hasSymbol ? 1 : 0);

  return {
    minLength,
    hasUpperAndLower,
    hasNumber,
    hasSymbol,
    satisfiedCount,
    isValid: satisfiedCount === 4,
  };
}
