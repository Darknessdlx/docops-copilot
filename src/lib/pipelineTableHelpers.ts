import type { DocOpsAuditFinding, DocOpsDocument, DocOpsRiskLevel } from './types';

export type PipelineSortKey = 'date' | 'amount' | 'risk' | 'latency';

export type PipelineSortDirection = 'asc' | 'desc';

export interface DocumentOverchargeBadge {
  readonly impactUsd: number;
  readonly kind: 'OVERCHARGE' | 'DUPLICATE';
}

const RISK_LEVEL_RANK: Readonly<Record<DocOpsRiskLevel, number>> = {
  CRITICAL: 4,
  HIGH: 3,
  MEDIUM: 2,
  LOW: 1,
};

function roundUsd2(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 0;
  }
  const rounded = Math.round((value + Number.EPSILON) * 100) / 100;
  return rounded === 0 ? 0 : rounded;
}

function readPositiveFinite(value: number | null | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return 0;
  }
  return value;
}

function parseTimestampOrMissing(iso: string | null | undefined): number {
  if (typeof iso !== 'string' || iso.trim().length === 0) {
    return -1;
  }
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : -1;
}

function readRiskScoreOrMissing(doc: DocOpsDocument): number {
  if (typeof doc.riskScore === 'number' && Number.isFinite(doc.riskScore)) {
    return doc.riskScore;
  }
  return -1;
}

function readRiskLevelRank(level: DocOpsRiskLevel | null | undefined): number {
  if (!level) {
    return 0;
  }
  return RISK_LEVEL_RANK[level] ?? 0;
}

function readLatencyOrMissing(doc: DocOpsDocument): number {
  if (typeof doc.processingMs === 'number' && Number.isFinite(doc.processingMs) && doc.processingMs >= 0) {
    return doc.processingMs;
  }
  return -1;
}

/**
 * Resume el impacto económico de sobrecobro contractual o factura duplicada para mostrarlo
 * como señal directa en la fila de la bandeja de auditoría.
 */
export function summarizeDocumentOvercharge(
  doc: DocOpsDocument,
  docFindings: readonly DocOpsAuditFinding[],
): DocumentOverchargeBadge | null {
  let overchargeImpact = 0;
  let duplicateFindingImpact = 0;

  for (const finding of docFindings) {
    const impact = readPositiveFinite(finding.estimatedImpactUsd);
    if (impact <= 0) {
      continue;
    }

    if (finding.category === 'CONTRACT_OVERCHARGE') {
      overchargeImpact += impact;
    } else if (finding.category === 'DUPLICATE_INVOICE') {
      duplicateFindingImpact += impact;
    }
  }

  const roundedOvercharge = roundUsd2(overchargeImpact);
  if (roundedOvercharge > 0) {
    return {
      impactUsd: roundedOvercharge,
      kind: 'OVERCHARGE',
    };
  }

  if (doc.status === 'FLAGGED_DUPLICATE') {
    const fallbackDuplicate =
      duplicateFindingImpact > 0
        ? duplicateFindingImpact
        : readPositiveFinite(doc.totalAmount);
    const roundedDuplicate = roundUsd2(fallbackDuplicate);
    if (roundedDuplicate > 0) {
      return {
        impactUsd: roundedDuplicate,
        kind: 'DUPLICATE',
      };
    }
  }

  return null;
}

/**
 * Obtiene el monto comparable en USD del documento (priorizando `contractMonthlyCap` en contratos
 * cuando `totalAmount` es nulo). Retorna `-1` si aún no existe monto extraído.
 */
export function getDocumentComparableAmount(doc: DocOpsDocument): number {
  if (
    doc.documentType === 'CONTRACT' &&
    doc.totalAmount == null &&
    typeof doc.contractMonthlyCap === 'number' &&
    Number.isFinite(doc.contractMonthlyCap) &&
    doc.contractMonthlyCap >= 0
  ) {
    return doc.contractMonthlyCap;
  }

  if (typeof doc.totalAmount === 'number' && Number.isFinite(doc.totalAmount) && doc.totalAmount >= 0) {
    return doc.totalAmount;
  }

  if (
    typeof doc.contractMonthlyCap === 'number' &&
    Number.isFinite(doc.contractMonthlyCap) &&
    doc.contractMonthlyCap >= 0
  ) {
    return doc.contractMonthlyCap;
  }

  return -1;
}

/**
 * Ordena de forma pura e inmutable la lista de documentos por fecha, monto, riesgo o latencia.
 */
export function sortPipelineDocuments(
  documents: readonly DocOpsDocument[],
  sortKey: PipelineSortKey,
  direction: PipelineSortDirection = 'desc',
): readonly DocOpsDocument[] {
  const multiplier = direction === 'asc' ? 1 : -1;

  return documents.slice().sort((a, b) => {
    let comparison = 0;

    switch (sortKey) {
      case 'date': {
        const aTime = parseTimestampOrMissing(a.createdAt);
        const bTime = parseTimestampOrMissing(b.createdAt);
        comparison = aTime - bTime;
        break;
      }
      case 'amount': {
        const aAmount = getDocumentComparableAmount(a);
        const bAmount = getDocumentComparableAmount(b);
        comparison = aAmount - bAmount;
        break;
      }
      case 'risk': {
        const rankDiff = readRiskLevelRank(a.riskLevel) - readRiskLevelRank(b.riskLevel);
        if (rankDiff !== 0) {
          comparison = rankDiff;
        } else {
          comparison = readRiskScoreOrMissing(a) - readRiskScoreOrMissing(b);
        }
        break;
      }
      case 'latency': {
        comparison = readLatencyOrMissing(a) - readLatencyOrMissing(b);
        break;
      }
    }

    if (comparison !== 0) {
      return comparison * multiplier;
    }

    const fallbackDateDiff =
      parseTimestampOrMissing(b.createdAt) - parseTimestampOrMissing(a.createdAt);
    if (fallbackDateDiff !== 0) {
      return fallbackDateDiff;
    }

    return a.id.localeCompare(b.id);
  });
}
