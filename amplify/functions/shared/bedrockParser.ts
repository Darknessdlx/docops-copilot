import { normalizeVendorName } from './vendorNormalizer';

/**
 * Niveles de riesgo soportados en el modelo Document y AuditFinding de AppSync.
 */
export const RISK_LEVELS = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;
export type RiskLevel = (typeof RISK_LEVELS)[number];

/**
 * Categorias de hallazgos soportadas en el modelo AuditFinding de AppSync.
 */
export const FINDING_CATEGORIES = [
  'DUPLICATE_INVOICE',
  'CONTRACT_OVERCHARGE',
  'RISKY_CLAUSE',
  'AUTO_RENEWAL',
  'TAX_MISMATCH',
  'MISSING_DATA',
] as const;
export type FindingCategory = (typeof FINDING_CATEGORIES)[number];

/**
 * Hallazgo de auditoria normalizado y validado listo para persistirse en AppSync.
 */
export interface NormalizedAuditFinding {
  readonly category: FindingCategory;
  readonly severity: RiskLevel;
  readonly title: string;
  readonly explanation: string;
  readonly evidenceQuote?: string;
  readonly estimatedImpactUsd?: number;
  readonly relatedContractId?: string;
  readonly recommendedAction?: string;
}

/**
 * Resultado de la etapa rapida (Amazon Nova Lite) para normalizacion de metadatos documentales.
 */
export interface ParsedFastNormalizationResult {
  readonly vendorName?: string;
  readonly vendorNormalized?: string;
  readonly currency?: string;
  readonly totalAmount?: number;
  readonly taxAmount?: number;
  readonly invoiceNumber?: string;
  readonly issueDate?: string;
  readonly dueDate?: string;
  readonly renewalDate?: string;
  readonly contractMonthlyCap?: number;
  readonly summary?: string;
  readonly usedFallback: boolean;
}

/**
 * Resultado de la auditoria profunda (Amazon Nova Pro) parseado con defensas deterministas.
 */
export interface ParsedAuditResponse {
  readonly riskScore: number;
  readonly riskLevel: RiskLevel;
  readonly summary: string;
  readonly contractMonthlyCap?: number;
  readonly renewalDate?: string;
  readonly findings: readonly NormalizedAuditFinding[];
  readonly usedFallback: boolean;
}

/**
 * Referencia canonica de documento conocido para grounding de citas del Copiloto.
 */
export interface KnownDocumentReference {
  readonly id: string;
  readonly title: string;
}

/**
 * Cita documental validada devuelta por el Copiloto IA.
 */
export interface ParsedCopilotCitation {
  readonly documentId: string;
  readonly title: string;
  readonly excerpt: string;
}

/**
 * Respuesta estructurada del Copiloto IA con citas verificadas.
 */
export interface ParsedCopilotResponse {
  readonly answer: string;
  readonly citations: readonly ParsedCopilotCitation[];
  readonly usedFallback: boolean;
}

const RISK_LEVEL_RANK: Readonly<Record<RiskLevel, number>> = {
  LOW: 1,
  MEDIUM: 2,
  HIGH: 3,
  CRITICAL: 4,
};

const DEFAULT_SCORE_BY_RISK_LEVEL: Readonly<Record<RiskLevel, number>> = {
  LOW: 15,
  MEDIUM: 45,
  HIGH: 70,
  CRITICAL: 90,
};

const MIN_SCORE_BY_RISK_LEVEL: Readonly<Record<RiskLevel, number>> = {
  LOW: 0,
  MEDIUM: 30,
  HIGH: 60,
  CRITICAL: 80,
};

const RISK_LEVEL_ALIASES: Readonly<Record<string, RiskLevel>> = {
  LOW: 'LOW',
  BAJO: 'LOW',
  BAJA: 'LOW',
  MEDIUM: 'MEDIUM',
  MED: 'MEDIUM',
  MODERATE: 'MEDIUM',
  MEDIO: 'MEDIUM',
  MEDIA: 'MEDIUM',
  MODERADO: 'MEDIUM',
  MODERADA: 'MEDIUM',
  HIGH: 'HIGH',
  ALTO: 'HIGH',
  ALTA: 'HIGH',
  CRITICAL: 'CRITICAL',
  CRITICO: 'CRITICAL',
  CRITICA: 'CRITICAL',
};

const FINDING_CATEGORY_ALIASES: Readonly<Record<string, FindingCategory>> = {
  DUPLICATE_INVOICE: 'DUPLICATE_INVOICE',
  DUPLICATE: 'DUPLICATE_INVOICE',
  DUPLICATED: 'DUPLICATE_INVOICE',
  DUPLICATED_INVOICE: 'DUPLICATE_INVOICE',
  FACTURA_DUPLICADA: 'DUPLICATE_INVOICE',
  PAGO_DUPLICADO: 'DUPLICATE_INVOICE',
  CONTRACT_OVERCHARGE: 'CONTRACT_OVERCHARGE',
  OVERCHARGE: 'CONTRACT_OVERCHARGE',
  OVER_CHARGE: 'CONTRACT_OVERCHARGE',
  OVERBILLING: 'CONTRACT_OVERCHARGE',
  SOBRECOBRO: 'CONTRACT_OVERCHARGE',
  EXCESO_CONTRATO: 'CONTRACT_OVERCHARGE',
  RISKY_CLAUSE: 'RISKY_CLAUSE',
  CLAUSE: 'RISKY_CLAUSE',
  CONTRACT_CLAUSE: 'RISKY_CLAUSE',
  CLAUSULA_RIESGOSA: 'RISKY_CLAUSE',
  AUTO_RENEWAL: 'AUTO_RENEWAL',
  AUTORENEWAL: 'AUTO_RENEWAL',
  RENEWAL: 'AUTO_RENEWAL',
  RENOVACION_AUTOMATICA: 'AUTO_RENEWAL',
  TAX_MISMATCH: 'TAX_MISMATCH',
  TAX: 'TAX_MISMATCH',
  TAX_ERROR: 'TAX_MISMATCH',
  IVA_MISMATCH: 'TAX_MISMATCH',
  IMPUESTOS: 'TAX_MISMATCH',
  MISSING_DATA: 'MISSING_DATA',
  MISSING: 'MISSING_DATA',
  MISSING_INFO: 'MISSING_DATA',
  MISSING_FIELD: 'MISSING_DATA',
  DATOS_FALTANTES: 'MISSING_DATA',
};

const CURRENCY_SYMBOL_ALIASES: Readonly<Record<string, string>> = {
  $: 'USD',
  US$: 'USD',
  U$S: 'USD',
  USD$: 'USD',
  DOLAR: 'USD',
  DOLARES: 'USD',
  'US DOLLAR': 'USD',
  'US DOLLARS': 'USD',
  DOLLAR: 'USD',
  DOLLARS: 'USD',
  '€': 'EUR',
  EURO: 'EUR',
  EUROS: 'EUR',
  '£': 'GBP',
  MX$: 'MXN',
  MN: 'MXN',
  'M.N.': 'MXN',
  PESO: 'MXN',
  PESOS: 'MXN',
  'PESOS MEXICANOS': 'MXN',
};

const NON_CURRENCY_WORDS = new Set([
  'NOT',
  'SIN',
  'CON',
  'DEL',
  'LAS',
  'LOS',
  'POR',
  'THE',
  'AND',
  'FOR',
  'UNA',
  'UNO',
  'N/A',
]);

const DEFAULT_AUDIT_FALLBACK_SUMMARY =
  'No fue posible estructurar automáticamente la respuesta de auditoría; se requiere revisión manual del documento.';

const DEFAULT_COPILOT_FALLBACK_ANSWER =
  'No fue posible generar una respuesta estructurada del Copiloto para esta consulta.';

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function roundToTwoDecimals(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function stripAccents(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function readOptionalString(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function tryParseJsonContainer(candidate: string): unknown | null {
  const trimmed = candidate.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) {
    return null;
  }

  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (typeof parsed === 'object' && parsed !== null) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function findBalancedJsonEnd(text: string, startIndex: number): number {
  const stack: string[] = [];
  let inString = false;
  let escaped = false;

  for (let i = startIndex; i < text.length; i += 1) {
    const ch = text[i];

    if (inString) {
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        escaped = true;
        continue;
      }
      if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      continue;
    }

    if (ch === '{') {
      stack.push('}');
    } else if (ch === '[') {
      stack.push(']');
    } else if (ch === '}' || ch === ']') {
      if (stack.length === 0 || stack[stack.length - 1] !== ch) {
        return -1;
      }
      stack.pop();
      if (stack.length === 0) {
        return i;
      }
    }
  }

  return -1;
}

function scanBalancedJson(text: string): unknown | null {
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch !== '{' && ch !== '[') {
      continue;
    }

    const endIndex = findBalancedJsonEnd(text, i);
    if (endIndex === -1) {
      continue;
    }

    const candidate = text.slice(i, endIndex + 1);
    const parsed = tryParseJsonContainer(candidate);
    if (parsed !== null) {
      return parsed;
    }
  }

  return null;
}

/**
 * Extrae un objeto o arreglo JSON desde texto crudo, bloques markdown o prosa envolvente.
 */
export function extractJsonPayload(rawText: string): unknown | null {
  if (typeof rawText !== 'string') {
    return null;
  }

  const trimmed = rawText.trim();
  if (trimmed.length === 0) {
    return null;
  }

  const directParsed = tryParseJsonContainer(trimmed);
  if (directParsed !== null) {
    return directParsed;
  }

  const fenceRegex = /```(?:json)?\s*([\s\S]*?)```/gi;
  for (const match of trimmed.matchAll(fenceRegex)) {
    const block = match[1]?.trim();
    if (!block) {
      continue;
    }
    const blockDirect = tryParseJsonContainer(block);
    if (blockDirect !== null) {
      return blockDirect;
    }
    const blockScanned = scanBalancedJson(block);
    if (blockScanned !== null) {
      return blockScanned;
    }
  }

  return scanBalancedJson(trimmed);
}

/**
 * Redondea y acota un puntaje de riesgo al rango entero 0..100.
 */
export function clampRiskScore(value: unknown, fallback = 0): number {
  const safeFallback =
    typeof fallback === 'number' && Number.isFinite(fallback)
      ? Math.min(100, Math.max(0, Math.round(fallback)))
      : 0;

  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      return safeFallback;
    }
    return Math.min(100, Math.max(0, Math.round(value)));
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed.length === 0) {
      return safeFallback;
    }
    const numeric = Number(trimmed);
    if (!Number.isFinite(numeric)) {
      return safeFallback;
    }
    return Math.min(100, Math.max(0, Math.round(numeric)));
  }

  return safeFallback;
}

/**
 * Deriva el nivel de riesgo canonico a partir de un puntaje 0..100.
 */
export function riskLevelFromScore(score: number): RiskLevel {
  if (!Number.isFinite(score)) {
    return 'LOW';
  }
  if (score >= 80) {
    return 'CRITICAL';
  }
  if (score >= 60) {
    return 'HIGH';
  }
  if (score >= 30) {
    return 'MEDIUM';
  }
  return 'LOW';
}

function tryParseRiskLevel(value: unknown): RiskLevel | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }

  const normalized = stripAccents(value).trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (normalized.length === 0) {
    return undefined;
  }

  return RISK_LEVEL_ALIASES[normalized];
}

/**
 * Sanea una etiqueta de nivel de riesgo (variantes en ingles y espanol) con fallback opcional por puntaje.
 */
export function sanitizeRiskLevel(value: unknown, fallbackScore?: number): RiskLevel {
  const parsed = tryParseRiskLevel(value);
  if (parsed !== undefined) {
    return parsed;
  }

  if (fallbackScore !== undefined && Number.isFinite(fallbackScore)) {
    return riskLevelFromScore(clampRiskScore(fallbackScore));
  }

  return 'MEDIUM';
}

/**
 * Normaliza categorias de hallazgos (incluyendo espacios, guiones y alias frecuentes).
 */
export function sanitizeFindingCategory(value: unknown): FindingCategory {
  if (typeof value !== 'string') {
    return 'RISKY_CLAUSE';
  }

  const cleaned = stripAccents(value)
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_')
    .replace(/[^A-Z0-9_]/g, '')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');

  if (cleaned.length === 0) {
    return 'RISKY_CLAUSE';
  }

  const direct = FINDING_CATEGORY_ALIASES[cleaned];
  if (direct !== undefined) {
    return direct;
  }

  if (cleaned.includes('DUPLICAT')) {
    return 'DUPLICATE_INVOICE';
  }
  if (cleaned.includes('OVERCHARG') || cleaned.includes('OVERBILL') || cleaned.includes('SOBRECOBRO')) {
    return 'CONTRACT_OVERCHARGE';
  }
  if (cleaned.includes('RENEWAL') || cleaned.includes('RENOVACION')) {
    return 'AUTO_RENEWAL';
  }
  if (cleaned.includes('TAX') || cleaned.includes('IMPUESTO') || cleaned.includes('IVA')) {
    return 'TAX_MISMATCH';
  }
  if (cleaned.includes('MISSING') || cleaned.includes('FALTANT')) {
    return 'MISSING_DATA';
  }

  return 'RISKY_CLAUSE';
}

/**
 * Parsea numeros finitos y cadenas monetarias como "$1,550.00" o "USD 1,200.50".
 */
export function parseOptionalFiniteNumber(value: unknown): number | undefined {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : undefined;
  }

  if (typeof value !== 'string') {
    return undefined;
  }

  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return undefined;
  }

  const withoutCurrency = trimmed
    .replace(/(?:USD\$?|US\$|U\$S|MX\$|MXN|EUR|CAD|GBP|ARS|COP|CLP|PEN|BRL|\$|€|£)/gi, '')
    .trim()
    .replace(/^([+-])\s+/, '$1');

  if (!/^[+-]?\d[\d.,]*$/.test(withoutCurrency)) {
    return undefined;
  }

  if (/[.,]{2}/.test(withoutCurrency)) {
    return undefined;
  }

  const hasComma = withoutCurrency.includes(',');
  const hasDot = withoutCurrency.includes('.');
  let normalized = withoutCurrency;

  if (hasComma && hasDot) {
    if (withoutCurrency.lastIndexOf(',') > withoutCurrency.lastIndexOf('.')) {
      normalized = withoutCurrency.replace(/\./g, '').replace(',', '.');
    } else {
      normalized = withoutCurrency.replace(/,/g, '');
    }
  } else if (hasComma) {
    const commaCount = (withoutCurrency.match(/,/g) ?? []).length;
    if (commaCount > 1 || /,\d{3}$/.test(withoutCurrency)) {
      normalized = withoutCurrency.replace(/,/g, '');
    } else if (/^[+-]?\d+,\d{1,2}$/.test(withoutCurrency)) {
      normalized = withoutCurrency.replace(',', '.');
    } else {
      normalized = withoutCurrency.replace(/,/g, '');
    }
  } else if (hasDot) {
    const dotCount = (withoutCurrency.match(/\./g) ?? []).length;
    if (dotCount > 1) {
      normalized = withoutCurrency.replace(/\./g, '');
    }
  }

  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/**
 * Extrae y normaliza un codigo de divisa ISO de 3 letras en mayusculas.
 */
export function normalizeCurrencyCode(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }

  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return undefined;
  }

  const upperNoAccents = stripAccents(trimmed).toUpperCase();
  const aliasMatch = CURRENCY_SYMBOL_ALIASES[upperNoAccents];
  if (aliasMatch !== undefined) {
    return aliasMatch;
  }

  const compactAlpha = upperNoAccents.replace(/[$€£\s.:-]/g, '');
  if (/^[A-Z]{3}$/.test(compactAlpha) && !NON_CURRENCY_WORDS.has(compactAlpha)) {
    return compactAlpha;
  }

  const tokenMatches = upperNoAccents.matchAll(/(?:^|[^A-Z])([A-Z]{3})(?:$|[^A-Z])/g);
  for (const match of tokenMatches) {
    const code = match[1];
    if (code && !NON_CURRENCY_WORDS.has(code)) {
      return code;
    }
  }

  return undefined;
}

function maxRiskLevel(a: RiskLevel, b: RiskLevel): RiskLevel {
  return RISK_LEVEL_RANK[a] >= RISK_LEVEL_RANK[b] ? a : b;
}

function ensureScoreMeetsLevel(score: number, level: RiskLevel): number {
  return Math.max(score, MIN_SCORE_BY_RISK_LEVEL[level]);
}

function parseAuditFindingsArray(rawFindings: unknown): readonly NormalizedAuditFinding[] {
  if (!Array.isArray(rawFindings)) {
    return [];
  }

  const findings: NormalizedAuditFinding[] = [];

  for (const item of rawFindings) {
    if (!isPlainRecord(item)) {
      continue;
    }

    const title = readOptionalString(item.title);
    const explanation = readOptionalString(item.explanation);
    if (!title || !explanation) {
      continue;
    }

    const evidenceQuote = readOptionalString(item.evidenceQuote);
    const relatedContractId = readOptionalString(item.relatedContractId);
    const recommendedAction = readOptionalString(item.recommendedAction);
    const rawImpact = parseOptionalFiniteNumber(item.estimatedImpactUsd);
    const estimatedImpactUsd =
      rawImpact !== undefined && rawImpact >= 0 ? roundToTwoDecimals(rawImpact) : undefined;

    findings.push({
      category: sanitizeFindingCategory(item.category),
      severity: sanitizeRiskLevel(item.severity),
      title,
      explanation,
      ...(evidenceQuote !== undefined ? { evidenceQuote } : {}),
      ...(estimatedImpactUsd !== undefined ? { estimatedImpactUsd } : {}),
      ...(relatedContractId !== undefined ? { relatedContractId } : {}),
      ...(recommendedAction !== undefined ? { recommendedAction } : {}),
    });
  }

  return findings;
}

function sanitizePlainCopilotText(rawText: string): string {
  const trimmed = rawText.trim();
  if (trimmed.length === 0) {
    return DEFAULT_COPILOT_FALLBACK_ANSWER;
  }

  const unwrapped = trimmed.replace(/^```(?:markdown|md|text)?\s*([\s\S]*?)\s*```$/i, '$1').trim();
  const collapsed = unwrapped.replace(/\n{3,}/g, '\n\n').trim();
  return collapsed.length > 0 ? collapsed : DEFAULT_COPILOT_FALLBACK_ANSWER;
}

/**
 * Parsea la salida de Amazon Nova Lite para normalizacion rapida de campos documentales.
 */
export function parseFastNormalizationResponse(rawText: string): ParsedFastNormalizationResult {
  const payload = extractJsonPayload(rawText);
  if (!isPlainRecord(payload)) {
    return { usedFallback: true };
  }

  const vendorName = readOptionalString(payload.vendorName);
  const normalizedFromVendor = vendorName ? normalizeVendorName(vendorName) : '';
  const fallbackNormalized = readOptionalString(payload.vendorNormalized);
  const resolvedVendorNormalized =
    normalizedFromVendor || (fallbackNormalized ? normalizeVendorName(fallbackNormalized) : '');

  const currency = normalizeCurrencyCode(payload.currency);
  const totalAmount = parseOptionalFiniteNumber(payload.totalAmount);
  const taxAmount = parseOptionalFiniteNumber(payload.taxAmount);
  const invoiceNumber = readOptionalString(payload.invoiceNumber);
  const issueDate = readOptionalString(payload.issueDate);
  const dueDate = readOptionalString(payload.dueDate);
  const renewalDate = readOptionalString(payload.renewalDate);
  const rawMonthlyCap = parseOptionalFiniteNumber(payload.contractMonthlyCap);
  const contractMonthlyCap =
    rawMonthlyCap !== undefined && rawMonthlyCap > 0 ? roundToTwoDecimals(rawMonthlyCap) : undefined;
  const summary = readOptionalString(payload.summary);

  return {
    ...(vendorName !== undefined ? { vendorName } : {}),
    ...(resolvedVendorNormalized.length > 0 ? { vendorNormalized: resolvedVendorNormalized } : {}),
    ...(currency !== undefined ? { currency } : {}),
    ...(totalAmount !== undefined ? { totalAmount } : {}),
    ...(taxAmount !== undefined ? { taxAmount } : {}),
    ...(invoiceNumber !== undefined ? { invoiceNumber } : {}),
    ...(issueDate !== undefined ? { issueDate } : {}),
    ...(dueDate !== undefined ? { dueDate } : {}),
    ...(renewalDate !== undefined ? { renewalDate } : {}),
    ...(contractMonthlyCap !== undefined ? { contractMonthlyCap } : {}),
    ...(summary !== undefined ? { summary } : {}),
    usedFallback: false,
  };
}

/**
 * Parsea la respuesta de auditoria profunda de Amazon Nova Pro y reconcilia score, nivel y hallazgos.
 */
export function parseAuditResponse(rawText: string): ParsedAuditResponse {
  const payload = extractJsonPayload(rawText);
  if (!isPlainRecord(payload)) {
    return {
      riskScore: 35,
      riskLevel: 'MEDIUM',
      summary: DEFAULT_AUDIT_FALLBACK_SUMMARY,
      findings: [],
      usedFallback: true,
    };
  }

  const findings = parseAuditFindingsArray(payload.findings);
  const rawScore = parseOptionalFiniteNumber(payload.riskScore);
  const parsedLevel = tryParseRiskLevel(payload.riskLevel);

  let riskScore: number;
  let riskLevel: RiskLevel;

  if (rawScore !== undefined && parsedLevel !== undefined) {
    const clampedScore = clampRiskScore(rawScore);
    riskLevel = maxRiskLevel(riskLevelFromScore(clampedScore), parsedLevel);
    riskScore = ensureScoreMeetsLevel(clampedScore, riskLevel);
  } else if (rawScore !== undefined) {
    riskScore = clampRiskScore(rawScore);
    riskLevel = riskLevelFromScore(riskScore);
  } else if (parsedLevel !== undefined) {
    riskLevel = parsedLevel;
    riskScore = DEFAULT_SCORE_BY_RISK_LEVEL[riskLevel];
  } else if (findings.length > 0) {
    let maxFindingLevel: RiskLevel = 'LOW';
    for (const finding of findings) {
      maxFindingLevel = maxRiskLevel(maxFindingLevel, finding.severity);
    }
    riskLevel = maxFindingLevel;
    riskScore = DEFAULT_SCORE_BY_RISK_LEVEL[riskLevel];
  } else {
    riskScore = 35;
    riskLevel = 'MEDIUM';
  }

  const rawCap = parseOptionalFiniteNumber(payload.contractMonthlyCap);
  const contractMonthlyCap =
    rawCap !== undefined && rawCap > 0 ? roundToTwoDecimals(rawCap) : undefined;
  const renewalDate = readOptionalString(payload.renewalDate);
  const summary =
    readOptionalString(payload.summary) ??
    (findings.length > 0
      ? `Auditoría completada con ${findings.length} hallazgo(s) detectado(s).`
      : 'Auditoría documental completada sin observaciones críticas.');

  return {
    riskScore,
    riskLevel,
    summary,
    ...(contractMonthlyCap !== undefined ? { contractMonthlyCap } : {}),
    ...(renewalDate !== undefined ? { renewalDate } : {}),
    findings,
    usedFallback: false,
  };
}

/**
 * Parsea la respuesta del Copiloto IA validando citas contra documentos conocidos y deduplicando por documentId.
 */
export function parseCopilotResponse(
  rawText: string,
  knownDocuments?: readonly KnownDocumentReference[],
): ParsedCopilotResponse {
  const payload = extractJsonPayload(rawText);
  const answer = isPlainRecord(payload) ? readOptionalString(payload.answer) : undefined;

  if (!isPlainRecord(payload) || !answer) {
    return {
      answer: sanitizePlainCopilotText(rawText),
      citations: [],
      usedFallback: true,
    };
  }

  const enforceKnownDocs = knownDocuments !== undefined;
  const knownDocsById = new Map<string, string>();
  if (knownDocuments !== undefined) {
    for (const doc of knownDocuments) {
      const id = doc.id.trim();
      const title = doc.title.trim();
      if (id.length > 0) {
        knownDocsById.set(id, title);
      }
    }
  }

  const citations: ParsedCopilotCitation[] = [];
  const seenDocumentIds = new Set<string>();

  if (Array.isArray(payload.citations)) {
    for (const rawCitation of payload.citations) {
      if (!isPlainRecord(rawCitation)) {
        continue;
      }

      const documentId = readOptionalString(rawCitation.documentId);
      if (!documentId || seenDocumentIds.has(documentId)) {
        continue;
      }

      if (enforceKnownDocs && !knownDocsById.has(documentId)) {
        continue;
      }

      const canonicalTitle = knownDocsById.get(documentId);
      const title =
        (canonicalTitle && canonicalTitle.length > 0 ? canonicalTitle : undefined) ??
        readOptionalString(rawCitation.title) ??
        documentId;
      const excerpt = readOptionalString(rawCitation.excerpt) ?? '';

      seenDocumentIds.add(documentId);
      citations.push({
        documentId,
        title,
        excerpt,
      });
    }
  }

  return {
    answer,
    citations,
    usedFallback: false,
  };
}
