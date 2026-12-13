import type {
  DocOpsAuditFinding,
  DocOpsDocument,
  DocOpsDocumentStatus,
  DocOpsTelemetryMetric,
} from './types';

export interface FinOpsKpiInput {
  readonly documents: readonly DocOpsDocument[];
  readonly findings: readonly DocOpsAuditFinding[];
  readonly telemetryMetrics: readonly DocOpsTelemetryMetric[];
}

export interface FinOpsKpiSummary {
  readonly totalAuditedAmountUsd: number;
  readonly auditedDocumentCount: number;
  readonly invoiceCount: number;
  readonly contractCount: number;
  readonly excludedDuplicateCount: number;
  readonly excludedFailedCount: number;
  readonly totalRiskImpactUsd: number;
  readonly overchargeImpactUsd: number;
  readonly overchargeCount: number;
  readonly duplicateImpactUsd: number;
  readonly highOrCriticalDocumentCount: number;
  readonly pendingApprovalCount: number;
  readonly flaggedDuplicateCount: number;
  readonly inProgressCount: number;
  readonly totalCacheSavedUsd: number;
  readonly totalAiCostUsd: number;
  readonly cacheHitCount: number;
  readonly totalTokensUsed: number;
}

const IN_PROGRESS_STATUSES: ReadonlySet<DocOpsDocumentStatus> = new Set([
  'UPLOADED',
  'HASH_CHECKING',
  'EXTRACTING_OCR',
  'AUDITING_AI',
]);

function readPositiveFinite(value: number | null | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return 0;
  }
  return value;
}

function readNonNegativeTokens(value: number | null | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return 0;
  }
  return Math.round(value);
}

function roundUsd6(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 0;
  }
  const rounded = Math.round((value + Number.EPSILON) * 1_000_000) / 1_000_000;
  return rounded === 0 ? 0 : rounded;
}

/**
 * Calcula los KPIs ejecutivos FinOps y de riesgo a partir de documentos, hallazgos y telemetria real.
 */
export function computeFinOpsKpis(input: FinOpsKpiInput): FinOpsKpiSummary {
  let rawAuditedAmountUsd = 0;
  let auditedDocumentCount = 0;
  let invoiceCount = 0;
  let contractCount = 0;
  let excludedDuplicateCount = 0;
  let excludedFailedCount = 0;
  let highOrCriticalDocumentCount = 0;
  let pendingApprovalCount = 0;
  let flaggedDuplicateCount = 0;
  let inProgressCount = 0;
  let fallbackAiCostUsd = 0;
  let fallbackCacheHitCount = 0;

  for (const doc of input.documents) {
    const status = doc.status;

    if (status === 'FLAGGED_DUPLICATE') {
      excludedDuplicateCount += 1;
      flaggedDuplicateCount += 1;
    } else if (status === 'FAILED') {
      excludedFailedCount += 1;
    } else {
      auditedDocumentCount += 1;
      rawAuditedAmountUsd += readPositiveFinite(doc.totalAmount);

      if (doc.documentType === 'INVOICE') {
        invoiceCount += 1;
      } else if (doc.documentType === 'CONTRACT') {
        contractCount += 1;
      }
    }

    if (status === 'PENDING_APPROVAL') {
      pendingApprovalCount += 1;
    } else if (status != null && IN_PROGRESS_STATUSES.has(status)) {
      inProgressCount += 1;
    }

    if (doc.riskLevel === 'HIGH' || doc.riskLevel === 'CRITICAL') {
      highOrCriticalDocumentCount += 1;
    }

    fallbackAiCostUsd += readPositiveFinite(doc.estimatedAiCostUsd);
    if (doc.cacheHit === true) {
      fallbackCacheHitCount += 1;
    }
  }

  let rawTotalRiskImpactUsd = 0;
  let rawOverchargeImpactUsd = 0;
  let overchargeCount = 0;
  let rawDuplicateImpactUsd = 0;

  for (const finding of input.findings) {
    const impact = readPositiveFinite(finding.estimatedImpactUsd);
    rawTotalRiskImpactUsd += impact;

    if (finding.category === 'CONTRACT_OVERCHARGE') {
      overchargeCount += 1;
      rawOverchargeImpactUsd += impact;
    } else if (finding.category === 'DUPLICATE_INVOICE') {
      rawDuplicateImpactUsd += impact;
    }
  }

  let rawCacheSavedUsd = 0;
  let rawTelemetryAiCostUsd = 0;
  let telemetryCacheHitCount = 0;
  let totalTokensUsed = 0;

  for (const metric of input.telemetryMetrics) {
    rawCacheSavedUsd += readPositiveFinite(metric.cacheSavedUsd);
    rawTelemetryAiCostUsd += readPositiveFinite(metric.estimatedCostUsd);

    if (metric.operation === 'CACHE_DEDUP' || metric.modelId === 'SHA256_CACHE') {
      telemetryCacheHitCount += 1;
    }

    totalTokensUsed +=
      readNonNegativeTokens(metric.inputTokens) + readNonNegativeTokens(metric.outputTokens);
  }

  const hasTelemetry = input.telemetryMetrics.length > 0;

  return {
    totalAuditedAmountUsd: roundUsd6(rawAuditedAmountUsd),
    auditedDocumentCount,
    invoiceCount,
    contractCount,
    excludedDuplicateCount,
    excludedFailedCount,
    totalRiskImpactUsd: roundUsd6(rawTotalRiskImpactUsd),
    overchargeImpactUsd: roundUsd6(rawOverchargeImpactUsd),
    overchargeCount,
    duplicateImpactUsd: roundUsd6(rawDuplicateImpactUsd),
    highOrCriticalDocumentCount,
    pendingApprovalCount,
    flaggedDuplicateCount,
    inProgressCount,
    totalCacheSavedUsd: roundUsd6(rawCacheSavedUsd),
    totalAiCostUsd: roundUsd6(hasTelemetry ? rawTelemetryAiCostUsd : fallbackAiCostUsd),
    cacheHitCount: hasTelemetry ? telemetryCacheHitCount : fallbackCacheHitCount,
    totalTokensUsed,
  };
}
