import { describe, expect, it } from 'vitest';
import {
  formatAiCostUsd,
  formatCompactNumber,
  formatCurrencyUsd,
  formatDateEs,
  formatDateTimeEs,
  formatLatencyMs,
  formatShortHash,
  formatTokenCount,
  getDocumentStatusLabel,
  getDocumentTypeLabel,
  getRiskLevelLabel,
  getRoleLabel,
} from '../../src/lib/formatters';
import { extractUserRoleFromGroups } from '../../src/lib/types';

describe('extractUserRoleFromGroups', () => {
  it('devuelve OPERATOR y lista vacia cuando rawGroups no es arreglo', () => {
    expect(extractUserRoleFromGroups(undefined)).toEqual({ role: 'OPERATOR', groups: [] });
    expect(extractUserRoleFromGroups(null)).toEqual({ role: 'OPERATOR', groups: [] });
    expect(extractUserRoleFromGroups('FINANCE_APPROVER')).toEqual({
      role: 'OPERATOR',
      groups: [],
    });
    expect(extractUserRoleFromGroups({ group: 'FINANCE_APPROVER' })).toEqual({
      role: 'OPERATOR',
      groups: [],
    });
  });

  it('normaliza, recorta espacios, deduplica e identifica FINANCE_APPROVER', () => {
    expect(
      extractUserRoleFromGroups([
        '  OPERATOR ',
        '',
        '   ',
        42,
        null,
        'OPERATOR',
        '  FINANCE_APPROVER  ',
        'FINANCE_APPROVER',
      ]),
    ).toEqual({
      role: 'FINANCE_APPROVER',
      groups: ['OPERATOR', 'FINANCE_APPROVER'],
    });
  });

  it('mantiene OPERATOR cuando FINANCE_APPROVER no esta presente', () => {
    expect(extractUserRoleFromGroups(['OPERATOR', 'AUDITOR_EXTERNO'])).toEqual({
      role: 'OPERATOR',
      groups: ['OPERATOR', 'AUDITOR_EXTERNO'],
    });
  });
});

describe('formatCurrencyUsd', () => {
  it('formatea montos USD por defecto y otras divisas con 2 decimales', () => {
    expect(formatCurrencyUsd(1550)).toBe('$1,550.00 USD');
    expect(formatCurrencyUsd(1550, null)).toBe('$1,550.00 USD');
    expect(formatCurrencyUsd(1550, ' usd ')).toBe('$1,550.00 USD');
    expect(formatCurrencyUsd(0)).toBe('$0.00 USD');
    expect(formatCurrencyUsd(-0)).toBe('$0.00 USD');
    expect(formatCurrencyUsd(-350.5, 'USD')).toBe('-$350.50 USD');
    expect(formatCurrencyUsd(1550, 'MXN')).toBe('1,550.00 MXN');
    expect(formatCurrencyUsd(2499.9, ' eur ')).toBe('2,499.90 EUR');
    expect(formatCurrencyUsd(-125, 'MXN')).toBe('-125.00 MXN');
  });

  it('retorna guion largo ante valores nulos o no finitos', () => {
    expect(formatCurrencyUsd(null)).toBe('—');
    expect(formatCurrencyUsd(undefined)).toBe('—');
    expect(formatCurrencyUsd(Number.NaN)).toBe('—');
    expect(formatCurrencyUsd(Number.POSITIVE_INFINITY)).toBe('—');
    expect(formatCurrencyUsd(Number.NEGATIVE_INFINITY)).toBe('—');
  });
});

describe('formatAiCostUsd', () => {
  it('formatea costos FinOps de IA a 4 decimales', () => {
    expect(formatAiCostUsd(0.014)).toBe('$0.0140 USD');
    expect(formatAiCostUsd(0.014007)).toBe('$0.0140 USD');
    expect(formatAiCostUsd(0.004054)).toBe('$0.0041 USD');
    expect(formatAiCostUsd(0)).toBe('$0.0000 USD');
    expect(formatAiCostUsd(-0)).toBe('$0.0000 USD');
    expect(formatAiCostUsd(-0.00001)).toBe('$0.0000 USD');
    expect(formatAiCostUsd(12.5)).toBe('$12.5000 USD');
  });

  it('retorna guion largo ante valores invalidos', () => {
    expect(formatAiCostUsd(null)).toBe('—');
    expect(formatAiCostUsd(undefined)).toBe('—');
    expect(formatAiCostUsd(Number.NaN)).toBe('—');
    expect(formatAiCostUsd(Number.POSITIVE_INFINITY)).toBe('—');
  });
});

describe('formatCompactNumber', () => {
  it('formatea magnitudes pequenas y grandes de manera compacta', () => {
    expect(formatCompactNumber(0)).toBe('0');
    expect(formatCompactNumber(-0)).toBe('0');
    expect(formatCompactNumber(950)).toBe('950');
    expect(formatCompactNumber(1_000)).toBe('1K');
    expect(formatCompactNumber(1_500)).toBe('1.5K');
    expect(formatCompactNumber(999_990)).toBe('1M');
    expect(formatCompactNumber(1_250_000)).toBe('1.3M');
    expect(formatCompactNumber(2_000_000_000)).toBe('2B');
    expect(formatCompactNumber(-3_500)).toBe('-3.5K');
  });

  it('retorna guion largo ante valores no finitos', () => {
    expect(formatCompactNumber(null)).toBe('—');
    expect(formatCompactNumber(undefined)).toBe('—');
    expect(formatCompactNumber(Number.NaN)).toBe('—');
    expect(formatCompactNumber(Number.POSITIVE_INFINITY)).toBe('—');
  });
});

describe('formatTokenCount', () => {
  it('formatea conteos enteros de tokens con separador de miles', () => {
    expect(formatTokenCount(0)).toBe('0');
    expect(formatTokenCount(3519)).toBe('3,519');
    expect(formatTokenCount(1_250_000.4)).toBe('1,250,000');
  });

  it('retorna guion largo ante valores negativos o no finitos', () => {
    expect(formatTokenCount(-1)).toBe('—');
    expect(formatTokenCount(null)).toBe('—');
    expect(formatTokenCount(undefined)).toBe('—');
    expect(formatTokenCount(Number.NaN)).toBe('—');
    expect(formatTokenCount(Number.POSITIVE_INFINITY)).toBe('—');
  });
});

describe('formatLatencyMs', () => {
  it('formatea milisegundos por debajo de 1000 y segundos con 2 decimales desde 1000', () => {
    expect(formatLatencyMs(0)).toBe('0 ms');
    expect(formatLatencyMs(302)).toBe('302 ms');
    expect(formatLatencyMs(999)).toBe('999 ms');
    expect(formatLatencyMs(1000)).toBe('1.00 s');
    expect(formatLatencyMs(6655)).toBe('6.66 s');
    expect(formatLatencyMs(7744)).toBe('7.74 s');
  });

  it('retorna guion largo ante latencias negativas o invalidas', () => {
    expect(formatLatencyMs(-5)).toBe('—');
    expect(formatLatencyMs(null)).toBe('—');
    expect(formatLatencyMs(undefined)).toBe('—');
    expect(formatLatencyMs(Number.NaN)).toBe('—');
    expect(formatLatencyMs(Number.POSITIVE_INFINITY)).toBe('—');
  });
});

describe('formatShortHash', () => {
  it('trunca hashes largos agregando elipsis y respeta hashes cortos sin truncar', () => {
    expect(formatShortHash('07EC748E1A3637F95DBD9DD6A1E9ECB1D773F9750F853A5ED0C872468A2B3546')).toBe(
      '07EC748E1A36…',
    );
    expect(formatShortHash('  07EC748E1A3637F9  ', 8)).toBe('07EC748E…');
    expect(formatShortHash('07EC748E1A36')).toBe('07EC748E1A36');
    expect(formatShortHash('abc', 12)).toBe('abc');
    expect(formatShortHash('07EC748E1A3637F9', -2)).toBe('07EC748E1A36…');
  });

  it('retorna guion largo ante hashes vacios o nulos', () => {
    expect(formatShortHash(null)).toBe('—');
    expect(formatShortHash(undefined)).toBe('—');
    expect(formatShortHash('')).toBe('—');
    expect(formatShortHash('   ')).toBe('—');
  });
});

describe('formatDateEs y formatDateTimeEs', () => {
  it('formatea YYYY-MM-DD en espanol sin desfase de dia UTC', () => {
    const formatted = formatDateEs('2027-01-15');
    expect(formatted).toContain('15');
    expect(formatted.toLowerCase()).toContain('ene');
    expect(formatted).toContain('2027');

    const dateTime = formatDateTimeEs('2027-01-15');
    expect(dateTime).toContain('15');
    expect(dateTime.toLowerCase()).toContain('ene');
    expect(dateTime).toContain('2027');
    expect(dateTime).toContain('00:00');
  });

  it('formatea timestamps ISO completos y rechaza fechas invalidas', () => {
    const isoDate = formatDateEs('2026-12-12T15:30:00.000Z');
    expect(isoDate).toContain('2026');
    expect(isoDate.toLowerCase()).toContain('dic');

    const isoDateTime = formatDateTimeEs('2026-12-12T15:30:00.000Z');
    expect(isoDateTime).toContain('2026');
    expect(isoDateTime).toMatch(/\d{2}:\d{2}/);

    expect(formatDateEs('2026-02-30')).toBe('—');
    expect(formatDateEs('2026-13-01')).toBe('—');
    expect(formatDateEs('12345')).toBe('—');
    expect(formatDateEs('no-es-fecha')).toBe('—');
    expect(formatDateEs('')).toBe('—');
    expect(formatDateEs(null)).toBe('—');
    expect(formatDateTimeEs('2026-02-30')).toBe('—');
    expect(formatDateTimeEs('invalido')).toBe('—');
    expect(formatDateTimeEs(undefined)).toBe('—');
  });
});

describe('etiquetas semanticas en espanol', () => {
  it('traduce todos los estados documentales y maneja valores desconocidos', () => {
    expect(getDocumentStatusLabel('UPLOADED')).toBe('Subido');
    expect(getDocumentStatusLabel('HASH_CHECKING')).toBe('Verificando hash');
    expect(getDocumentStatusLabel('EXTRACTING_OCR')).toBe('Extrayendo OCR');
    expect(getDocumentStatusLabel('AUDITING_AI')).toBe('Auditoría IA');
    expect(getDocumentStatusLabel('PENDING_APPROVAL')).toBe('Pendiente de aprobación');
    expect(getDocumentStatusLabel('APPROVED')).toBe('Aprobado');
    expect(getDocumentStatusLabel('REJECTED')).toBe('Rechazado');
    expect(getDocumentStatusLabel('FLAGGED_DUPLICATE')).toBe('Duplicado detectado');
    expect(getDocumentStatusLabel('FAILED')).toBe('Error de procesamiento');
    expect(getDocumentStatusLabel(' pending_approval ')).toBe('Pendiente de aprobación');
    expect(getDocumentStatusLabel(null)).toBe('Sin estado');
    expect(getDocumentStatusLabel('CUSTOM_STATE')).toBe('CUSTOM_STATE');
  });

  it('traduce niveles de riesgo, tipos de documento y roles RBAC', () => {
    expect(getRiskLevelLabel('LOW')).toBe('Bajo');
    expect(getRiskLevelLabel('MEDIUM')).toBe('Medio');
    expect(getRiskLevelLabel('HIGH')).toBe('Alto');
    expect(getRiskLevelLabel('CRITICAL')).toBe('Crítico');
    expect(getRiskLevelLabel(undefined)).toBe('Sin evaluar');

    expect(getDocumentTypeLabel('INVOICE')).toBe('Factura');
    expect(getDocumentTypeLabel('CONTRACT')).toBe('Contrato');
    expect(getDocumentTypeLabel('')).toBe('Documento');

    expect(getRoleLabel('FINANCE_APPROVER')).toBe('Director de Finanzas');
    expect(getRoleLabel('OPERATOR')).toBe('Operador');
  });
});
