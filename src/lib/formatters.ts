import type {
  DocOpsDocumentStatus,
  DocOpsDocumentType,
  DocOpsRiskLevel,
  DocOpsRole,
} from './types';

const MISSING_VALUE_FALLBACK = '—';
const DEFAULT_SHORT_HASH_CHARS = 12;

const USD_FORMATTER = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const AI_COST_FORMATTER = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 4,
  maximumFractionDigits: 4,
});

const INTEGER_FORMATTER = new Intl.NumberFormat('en-US', {
  maximumFractionDigits: 0,
});

const COMPACT_DECIMAL_FORMATTER = new Intl.NumberFormat('en-US', {
  maximumFractionDigits: 1,
});

const DATE_UTC_FORMATTER = new Intl.DateTimeFormat('es-MX', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

const DATE_LOCAL_FORMATTER = new Intl.DateTimeFormat('es-MX', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
});

const DATE_TIME_UTC_FORMATTER = new Intl.DateTimeFormat('es-MX', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  timeZone: 'UTC',
});

const DATE_TIME_LOCAL_FORMATTER = new Intl.DateTimeFormat('es-MX', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const DOCUMENT_STATUS_LABELS: Readonly<Record<DocOpsDocumentStatus, string>> = {
  UPLOADED: 'Subido',
  HASH_CHECKING: 'Verificando hash',
  EXTRACTING_OCR: 'Extrayendo OCR',
  AUDITING_AI: 'Auditoría IA',
  PENDING_APPROVAL: 'Pendiente de aprobación',
  APPROVED: 'Aprobado',
  REJECTED: 'Rechazado',
  FLAGGED_DUPLICATE: 'Duplicado detectado',
  FAILED: 'Error de procesamiento',
};

const RISK_LEVEL_LABELS: Readonly<Record<DocOpsRiskLevel, string>> = {
  LOW: 'Bajo',
  MEDIUM: 'Medio',
  HIGH: 'Alto',
  CRITICAL: 'Crítico',
};

const DOCUMENT_TYPE_LABELS: Readonly<Record<DocOpsDocumentType, string>> = {
  INVOICE: 'Factura',
  CONTRACT: 'Contrato',
};

const ROLE_LABELS: Readonly<Record<DocOpsRole, string>> = {
  FINANCE_APPROVER: 'Director de Finanzas',
  OPERATOR: 'Operador',
};

const DATE_ONLY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_OR_DATE_LIKE_PATTERN = /^\d{4}-\d{2}-\d{2}(?:[T\s].*)?$/;
const NUMERIC_ONLY_PATTERN = /^[+-]?\d+(?:\.\d+)?$/;

function parseDateOnlyUtc(value: string): Date | null {
  const match = DATE_ONLY_PATTERN.exec(value);
  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utcDate = new Date(Date.UTC(year, month - 1, day));

  if (
    utcDate.getUTCFullYear() !== year ||
    utcDate.getUTCMonth() !== month - 1 ||
    utcDate.getUTCDate() !== day
  ) {
    return null;
  }

  return utcDate;
}

function parseTimestampDate(value: string): Date | null {
  if (NUMERIC_ONLY_PATTERN.test(value)) {
    return null;
  }

  const hasValidPrefix = ISO_OR_DATE_LIKE_PATTERN.test(value) || /[a-zA-Z]/.test(value);
  if (!hasValidPrefix) {
    return null;
  }

  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function normalizeCurrency(currency?: string | null): string {
  if (typeof currency !== 'string') {
    return 'USD';
  }
  const trimmed = currency.trim().toUpperCase();
  return trimmed.length > 0 ? trimmed : 'USD';
}

function lookupLabel<T extends string>(
  value: string | null | undefined,
  labels: Readonly<Record<T, string>>,
  emptyFallback: string,
): string {
  if (typeof value !== 'string') {
    return emptyFallback;
  }

  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return emptyFallback;
  }

  const normalized = trimmed.toUpperCase();
  if (Object.prototype.hasOwnProperty.call(labels, normalized)) {
    return labels[normalized as T];
  }

  return trimmed;
}

/**
 * Formatea montos monetarios con divisa explicita (`$1,550.00 USD` o `1,550.00 MXN`).
 */
export function formatCurrencyUsd(
  amount: number | null | undefined,
  currency?: string | null,
): string {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) {
    return MISSING_VALUE_FALLBACK;
  }

  const resolvedCurrency = normalizeCurrency(currency);
  const roundedZeroSafe = Math.round((amount + Number.EPSILON) * 100) / 100 === 0 ? 0 : amount;
  const isNegative = roundedZeroSafe < 0;
  const formattedAbs = USD_FORMATTER.format(Math.abs(roundedZeroSafe));

  if (resolvedCurrency === 'USD') {
    return isNegative ? `-$${formattedAbs} USD` : `$${formattedAbs} USD`;
  }

  return isNegative ? `-${formattedAbs} ${resolvedCurrency}` : `${formattedAbs} ${resolvedCurrency}`;
}

/**
 * Formatea costos FinOps de IA a 4 decimales (`$0.0140 USD`, `$0.0000 USD` para 0).
 */
export function formatAiCostUsd(costUsd: number | null | undefined): string {
  if (typeof costUsd !== 'number' || !Number.isFinite(costUsd)) {
    return MISSING_VALUE_FALLBACK;
  }

  const roundedCents4 = Math.round((costUsd + Number.EPSILON) * 10_000) / 10_000;
  const zeroSafe = roundedCents4 === 0 ? 0 : costUsd;
  const isNegative = zeroSafe < 0;
  const formattedAbs = AI_COST_FORMATTER.format(Math.abs(zeroSafe));

  return isNegative ? `-$${formattedAbs} USD` : `$${formattedAbs} USD`;
}

/**
 * Formatea numeros en notacion compacta (`950`, `1.5K`, `2.3M`, `1.1B`).
 */
export function formatCompactNumber(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return MISSING_VALUE_FALLBACK;
  }

  const zeroSafe = Object.is(value, -0) || value === 0 ? 0 : value;
  const abs = Math.abs(zeroSafe);
  const sign = zeroSafe < 0 ? '-' : '';

  if (abs < 1_000) {
    return `${sign}${COMPACT_DECIMAL_FORMATTER.format(abs)}`;
  }

  const units: readonly { readonly threshold: number; readonly suffix: string }[] = [
    { threshold: 1_000_000_000_000, suffix: 'T' },
    { threshold: 1_000_000_000, suffix: 'B' },
    { threshold: 1_000_000, suffix: 'M' },
    { threshold: 1_000, suffix: 'K' },
  ];

  for (let index = 0; index < units.length; index += 1) {
    const unit = units[index];
    if (unit && abs >= unit.threshold) {
      const scaled = Math.round((abs / unit.threshold + Number.EPSILON) * 10) / 10;
      if (scaled >= 1_000 && index > 0) {
        const nextUnit = units[index - 1];
        if (nextUnit) {
          const nextScaled = Math.round((abs / nextUnit.threshold + Number.EPSILON) * 10) / 10;
          return `${sign}${COMPACT_DECIMAL_FORMATTER.format(nextScaled)}${nextUnit.suffix}`;
        }
      }
      return `${sign}${COMPACT_DECIMAL_FORMATTER.format(scaled)}${unit.suffix}`;
    }
  }

  return `${sign}${COMPACT_DECIMAL_FORMATTER.format(abs)}`;
}

/**
 * Formatea conteos enteros de tokens con separador de miles (`3,519`).
 */
export function formatTokenCount(tokens: number | null | undefined): string {
  if (typeof tokens !== 'number' || !Number.isFinite(tokens) || tokens < 0) {
    return MISSING_VALUE_FALLBACK;
  }

  const rounded = Math.round(tokens);
  return INTEGER_FORMATTER.format(rounded === 0 ? 0 : rounded);
}

/**
 * Formatea latencias en milisegundos (`302 ms`) o segundos (`6.66 s`).
 */
export function formatLatencyMs(ms: number | null | undefined): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) {
    return MISSING_VALUE_FALLBACK;
  }

  const roundedMs = Math.round(ms);
  if (roundedMs < 1_000) {
    return `${roundedMs} ms`;
  }

  const seconds = Math.round(((ms / 1_000) + Number.EPSILON) * 100) / 100;
  return `${seconds.toFixed(2)} s`;
}

/**
 * Acorta hashes SHA-256 agregando `…` solo cuando exceden `visibleChars`.
 */
export function formatShortHash(
  hash: string | null | undefined,
  visibleChars = DEFAULT_SHORT_HASH_CHARS,
): string {
  if (typeof hash !== 'string') {
    return MISSING_VALUE_FALLBACK;
  }

  const trimmed = hash.trim();
  if (trimmed.length === 0) {
    return MISSING_VALUE_FALLBACK;
  }

  const limit =
    typeof visibleChars === 'number' && Number.isFinite(visibleChars) && visibleChars > 0
      ? Math.floor(visibleChars)
      : DEFAULT_SHORT_HASH_CHARS;

  if (trimmed.length <= limit) {
    return trimmed;
  }

  return `${trimmed.slice(0, limit)}…`;
}

/**
 * Formatea fechas en espanol soportando `YYYY-MM-DD` sin desfase de dia por zona horaria UTC.
 */
export function formatDateEs(dateStr: string | null | undefined): string {
  if (typeof dateStr !== 'string') {
    return MISSING_VALUE_FALLBACK;
  }

  const trimmed = dateStr.trim();
  if (trimmed.length === 0) {
    return MISSING_VALUE_FALLBACK;
  }

  const dateOnly = parseDateOnlyUtc(trimmed);
  if (dateOnly !== null) {
    return DATE_UTC_FORMATTER.format(dateOnly);
  }

  if (DATE_ONLY_PATTERN.test(trimmed)) {
    return MISSING_VALUE_FALLBACK;
  }

  const parsed = parseTimestampDate(trimmed);
  if (parsed === null) {
    return MISSING_VALUE_FALLBACK;
  }

  return DATE_LOCAL_FORMATTER.format(parsed);
}

/**
 * Formatea fechas con hora en espanol para bitacoras y marcas ISO.
 */
export function formatDateTimeEs(isoDate: string | null | undefined): string {
  if (typeof isoDate !== 'string') {
    return MISSING_VALUE_FALLBACK;
  }

  const trimmed = isoDate.trim();
  if (trimmed.length === 0) {
    return MISSING_VALUE_FALLBACK;
  }

  const dateOnly = parseDateOnlyUtc(trimmed);
  if (dateOnly !== null) {
    return DATE_TIME_UTC_FORMATTER.format(dateOnly);
  }

  if (DATE_ONLY_PATTERN.test(trimmed)) {
    return MISSING_VALUE_FALLBACK;
  }

  const parsed = parseTimestampDate(trimmed);
  if (parsed === null) {
    return MISSING_VALUE_FALLBACK;
  }

  return DATE_TIME_LOCAL_FORMATTER.format(parsed);
}

/**
 * Traduce estados del pipeline documental al espanol ejecutivo.
 */
export function getDocumentStatusLabel(
  status: DocOpsDocumentStatus | string | null | undefined,
): string {
  return lookupLabel(status, DOCUMENT_STATUS_LABELS, 'Sin estado');
}

/**
 * Traduce niveles de riesgo al espanol.
 */
export function getRiskLevelLabel(
  riskLevel: DocOpsRiskLevel | string | null | undefined,
): string {
  return lookupLabel(riskLevel, RISK_LEVEL_LABELS, 'Sin evaluar');
}

/**
 * Traduce tipos de documento al espanol.
 */
export function getDocumentTypeLabel(
  docType: DocOpsDocumentType | string | null | undefined,
): string {
  return lookupLabel(docType, DOCUMENT_TYPE_LABELS, 'Documento');
}

/**
 * Traduce el rol RBAC efectivo de Cognito al nombre visible en consola.
 */
export function getRoleLabel(role: DocOpsRole): string {
  return ROLE_LABELS[role];
}
