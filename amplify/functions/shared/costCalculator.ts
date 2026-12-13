/**
 * Tarifas referenciales FinOps en `us-east-1` para Amazon Bedrock y Amazon Textract.
 */
export const NOVA_LITE_PRICING = {
  inputUsdPer1M: 0.06,
  outputUsdPer1M: 0.24,
} as const;

export const NOVA_PRO_PRICING = {
  inputUsdPer1M: 0.80,
  outputUsdPer1M: 3.20,
} as const;

export const TEXTRACT_COST_PER_PAGE_USD = {
  ANALYZE_EXPENSE: 0.01,
  DETECT_DOCUMENT_TEXT: 0.0015,
  NONE: 0,
} as const;

export const CACHE_SAVED_USD_BY_DOCUMENT_TYPE = {
  INVOICE: 0.012,
  CONTRACT: 0.0035,
} as const;

export const DEFAULT_CACHE_SAVED_USD = 0.012;

export interface ModelPricing {
  readonly inputUsdPer1M: number;
  readonly outputUsdPer1M: number;
}

export interface BedrockTokenUsage {
  readonly modelId: string;
  readonly inputTokens?: number;
  readonly outputTokens?: number;
}

export type TextractOperationKind = keyof typeof TEXTRACT_COST_PER_PAGE_USD;

export interface DocumentAiCostInput {
  readonly bedrockCalls?: readonly BedrockTokenUsage[];
  readonly textractOperation?: TextractOperationKind;
  readonly textractPages?: number;
}

export interface DocumentAiCostBreakdown {
  readonly bedrockCostUsd: number;
  readonly textractCostUsd: number;
  readonly totalCostUsd: number;
  readonly totalInputTokens: number;
  readonly totalOutputTokens: number;
}

const ONE_MILLION = 1_000_000;

function sanitizeNonNegativeNumber(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return 0;
  }
  return value;
}

function roundUsd6(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 0;
  }
  const rounded = Math.round((value + Number.EPSILON) * ONE_MILLION) / ONE_MILLION;
  return rounded === 0 ? 0 : rounded;
}

function computeRawBedrockCallCostUsd(usage: BedrockTokenUsage): number {
  const inputTokens = sanitizeNonNegativeNumber(usage.inputTokens);
  const outputTokens = sanitizeNonNegativeNumber(usage.outputTokens);
  const pricing = resolveBedrockModelPricing(usage.modelId);

  return (
    (inputTokens / ONE_MILLION) * pricing.inputUsdPer1M +
    (outputTokens / ONE_MILLION) * pricing.outputUsdPer1M
  );
}

/**
 * Resuelve la tarifa FinOps por modelo Bedrock (insensible a mayusculas).
 * Cualquier modelo no reconocido usa `NOVA_PRO_PRICING` como cota conservadora.
 */
export function resolveBedrockModelPricing(modelId: string): ModelPricing {
  const normalized = typeof modelId === 'string' ? modelId.toLowerCase() : '';

  if (normalized.includes('nova-lite')) {
    return NOVA_LITE_PRICING;
  }

  if (normalized.includes('nova-pro')) {
    return NOVA_PRO_PRICING;
  }

  return NOVA_PRO_PRICING;
}

/**
 * Calcula el costo estimado en USD de una llamada Bedrock redondeado a 6 decimales.
 */
export function calculateBedrockCallCostUsd(usage: BedrockTokenUsage): number {
  return roundUsd6(computeRawBedrockCallCostUsd(usage));
}

/**
 * Calcula el costo estimado en USD de una operacion sincrona de Amazon Textract.
 */
export function calculateTextractCostUsd(
  operation: TextractOperationKind,
  pages?: number,
): number {
  if (operation === 'NONE') {
    return 0;
  }

  const resolvedPages = pages === undefined ? 1 : sanitizeNonNegativeNumber(pages);
  const ratePerPage = TEXTRACT_COST_PER_PAGE_USD[operation] ?? 0;

  return roundUsd6(resolvedPages * ratePerPage);
}

/**
 * Calcula el desglose completo de costos IA (Bedrock + Textract) y totales de tokens.
 */
export function calculateEstimatedAiCostUsd(
  input: DocumentAiCostInput,
): DocumentAiCostBreakdown {
  const calls = input.bedrockCalls ?? [];
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let rawBedrockCost = 0;

  for (const call of calls) {
    totalInputTokens += sanitizeNonNegativeNumber(call.inputTokens);
    totalOutputTokens += sanitizeNonNegativeNumber(call.outputTokens);
    rawBedrockCost += computeRawBedrockCallCostUsd(call);
  }

  const bedrockCostUsd = roundUsd6(rawBedrockCost);
  const textractCostUsd = calculateTextractCostUsd(
    input.textractOperation ?? 'NONE',
    input.textractPages,
  );
  const totalCostUsd = roundUsd6(bedrockCostUsd + textractCostUsd);

  return {
    bedrockCostUsd,
    textractCostUsd,
    totalCostUsd,
    totalInputTokens,
    totalOutputTokens,
  };
}

/**
 * Retorna el ahorro estimado en USD por evitar OCR + LLM mediante deduplicacion SHA-256.
 */
export function calculateCacheSavedUsd(
  documentType?: 'INVOICE' | 'CONTRACT' | null,
): number {
  if (documentType === 'CONTRACT') {
    return CACHE_SAVED_USD_BY_DOCUMENT_TYPE.CONTRACT;
  }
  if (documentType === 'INVOICE') {
    return CACHE_SAVED_USD_BY_DOCUMENT_TYPE.INVOICE;
  }
  return DEFAULT_CACHE_SAVED_USD;
}
