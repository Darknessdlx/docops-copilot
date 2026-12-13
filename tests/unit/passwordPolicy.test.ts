import { describe, expect, it } from 'vitest';
import {
  MIN_COGNITO_PASSWORD_LENGTH,
  evaluateCognitoPassword,
} from '../../src/lib/passwordPolicy';

describe('evaluateCognitoPassword', () => {
  it('retorna 0 criterios satisfechos e inválido para cadena vacía', () => {
    expect(MIN_COGNITO_PASSWORD_LENGTH).toBe(8);
    expect(evaluateCognitoPassword('')).toEqual({
      minLength: false,
      hasUpperAndLower: false,
      hasNumber: false,
      hasSymbol: false,
      satisfiedCount: 0,
      isValid: false,
    });
  });

  it('detecta contraseñas cortas aunque tengan mezcla de caracteres', () => {
    expect(evaluateCognitoPassword('Ab1!')).toEqual({
      minLength: false,
      hasUpperAndLower: true,
      hasNumber: true,
      hasSymbol: true,
      satisfiedCount: 3,
      isValid: false,
    });
  });

  it('detecta contraseñas de solo letras sin número ni símbolo', () => {
    expect(evaluateCognitoPassword('SoloLetras')).toEqual({
      minLength: true,
      hasUpperAndLower: true,
      hasNumber: false,
      hasSymbol: false,
      satisfiedCount: 2,
      isValid: false,
    });
  });

  it('detecta falta de símbolo o falta de número de forma independiente', () => {
    const missingSymbol = evaluateCognitoPassword('ClaveSegura12');
    expect(missingSymbol.hasSymbol).toBe(false);
    expect(missingSymbol.hasNumber).toBe(true);
    expect(missingSymbol.satisfiedCount).toBe(3);
    expect(missingSymbol.isValid).toBe(false);

    const missingNumber = evaluateCognitoPassword('ClaveSegura!!');
    expect(missingNumber.hasNumber).toBe(false);
    expect(missingNumber.hasSymbol).toBe(true);
    expect(missingNumber.satisfiedCount).toBe(3);
    expect(missingNumber.isValid).toBe(false);
  });

  it('aprueba contraseñas que cumplen los 4 requisitos de Cognito', () => {
    expect(evaluateCognitoPassword('DocOps2026#Pro')).toEqual({
      minLength: true,
      hasUpperAndLower: true,
      hasNumber: true,
      hasSymbol: true,
      satisfiedCount: 4,
      isValid: true,
    });
  });
});
