import { useCallback, useEffect, useState } from 'react';
import { getDataClient } from '../lib/amplifyClient';
import type {
  DocOpsAuditFinding,
  DocOpsDocument,
  DocOpsDocumentStatus,
  DocOpsDocumentType,
  DocOpsFindingCategory,
  DocOpsRiskLevel,
  DocOpsTelemetryMetric,
} from '../lib/types';

export interface DocOpsLiveDataState {
  readonly documents: DocOpsDocument[];
  readonly findings: DocOpsAuditFinding[];
  readonly telemetryMetrics: DocOpsTelemetryMetric[];
  readonly isSynced: boolean;
  readonly isLoading: boolean;
  readonly error: string | null;
  readonly retrySync: () => void;
}

interface RawObservedDocument {
  readonly id: string;
  readonly title: string;
  readonly fileName: string;
  readonly s3Key: string;
  readonly mimeType: string;
  readonly documentType?: string | null;
  readonly status?: string | null;
  readonly fileHash?: string | null;
  readonly cacheHit?: boolean | null;
  readonly duplicateOfDocumentId?: string | null;
  readonly vendorName?: string | null;
  readonly vendorNormalized?: string | null;
  readonly currency?: string | null;
  readonly totalAmount?: number | null;
  readonly taxAmount?: number | null;
  readonly invoiceNumber?: string | null;
  readonly issueDate?: string | null;
  readonly dueDate?: string | null;
  readonly renewalDate?: string | null;
  readonly contractMonthlyCap?: number | null;
  readonly riskScore?: number | null;
  readonly riskLevel?: string | null;
  readonly summary?: string | null;
  readonly extractedJson?: unknown;
  readonly rawTextPreview?: string | null;
  readonly extractionEngine?: string | null;
  readonly modelUsed?: string | null;
  readonly processingMs?: number | null;
  readonly estimatedAiCostUsd?: number | null;
  readonly uploadedByEmail?: string | null;
  readonly reviewedByEmail?: string | null;
  readonly reviewComment?: string | null;
  readonly reviewedAt?: string | null;
  readonly createdAt?: string | null;
  readonly updatedAt?: string | null;
}

interface RawObservedFinding {
  readonly id: string;
  readonly documentId: string;
  readonly category?: string | null;
  readonly severity?: string | null;
  readonly title: string;
  readonly explanation: string;
  readonly evidenceQuote?: string | null;
  readonly estimatedImpactUsd?: number | null;
  readonly relatedContractId?: string | null;
  readonly recommendedAction?: string | null;
  readonly createdAt?: string | null;
  readonly updatedAt?: string | null;
}

interface RawObservedTelemetryMetric {
  readonly id: string;
  readonly operation: string;
  readonly modelId: string;
  readonly latencyMs: number;
  readonly inputTokens?: number | null;
  readonly outputTokens?: number | null;
  readonly estimatedCostUsd?: number | null;
  readonly cacheSavedUsd?: number | null;
  readonly createdAt?: string | null;
  readonly updatedAt?: string | null;
}

interface ObserveSnapshot<TItem> {
  readonly items: readonly TItem[];
  readonly isSynced: boolean;
}

interface Unsubscribable {
  unsubscribe: () => void;
}

interface ObserveQuerySource<TItem> {
  observeQuery: () => {
    subscribe: (observer: {
      next: (snapshot: ObserveSnapshot<TItem>) => void;
      error: (err: unknown) => void;
    }) => Unsubscribable;
  };
}

function sanitizeDocumentType(value: string | null | undefined): DocOpsDocumentType | null {
  switch (value) {
    case 'INVOICE':
    case 'CONTRACT':
      return value;
    default:
      return null;
  }
}

function sanitizeDocumentStatus(value: string | null | undefined): DocOpsDocumentStatus | null {
  switch (value) {
    case 'UPLOADED':
    case 'HASH_CHECKING':
    case 'EXTRACTING_OCR':
    case 'AUDITING_AI':
    case 'PENDING_APPROVAL':
    case 'APPROVED':
    case 'REJECTED':
    case 'FLAGGED_DUPLICATE':
    case 'FAILED':
      return value;
    default:
      return null;
  }
}

function sanitizeRiskLevel(value: string | null | undefined): DocOpsRiskLevel | null {
  switch (value) {
    case 'LOW':
    case 'MEDIUM':
    case 'HIGH':
    case 'CRITICAL':
      return value;
    default:
      return null;
  }
}

function sanitizeFindingCategory(value: string | null | undefined): DocOpsFindingCategory | null {
  switch (value) {
    case 'DUPLICATE_INVOICE':
    case 'CONTRACT_OVERCHARGE':
    case 'RISKY_CLAUSE':
    case 'AUTO_RENEWAL':
    case 'TAX_MISMATCH':
    case 'MISSING_DATA':
      return value;
    default:
      return null;
  }
}

function normalizeNumber(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function mapObservedDocument(item: RawObservedDocument): DocOpsDocument {
  return {
    id: item.id,
    title: item.title,
    fileName: item.fileName,
    s3Key: item.s3Key,
    mimeType: item.mimeType,
    documentType: sanitizeDocumentType(item.documentType),
    status: sanitizeDocumentStatus(item.status),
    fileHash: item.fileHash ?? null,
    cacheHit: typeof item.cacheHit === 'boolean' ? item.cacheHit : null,
    duplicateOfDocumentId: item.duplicateOfDocumentId ?? null,
    vendorName: item.vendorName ?? null,
    vendorNormalized: item.vendorNormalized ?? null,
    currency: item.currency ?? null,
    totalAmount: normalizeNumber(item.totalAmount),
    taxAmount: normalizeNumber(item.taxAmount),
    invoiceNumber: item.invoiceNumber ?? null,
    issueDate: item.issueDate ?? null,
    dueDate: item.dueDate ?? null,
    renewalDate: item.renewalDate ?? null,
    contractMonthlyCap: normalizeNumber(item.contractMonthlyCap),
    riskScore: normalizeNumber(item.riskScore),
    riskLevel: sanitizeRiskLevel(item.riskLevel),
    summary: item.summary ?? null,
    extractedJson: item.extractedJson ?? null,
    rawTextPreview: item.rawTextPreview ?? null,
    extractionEngine: item.extractionEngine ?? null,
    modelUsed: item.modelUsed ?? null,
    processingMs: normalizeNumber(item.processingMs),
    estimatedAiCostUsd: normalizeNumber(item.estimatedAiCostUsd),
    uploadedByEmail: item.uploadedByEmail ?? null,
    reviewedByEmail: item.reviewedByEmail ?? null,
    reviewComment: item.reviewComment ?? null,
    reviewedAt: item.reviewedAt ?? null,
    createdAt: item.createdAt ?? '',
    updatedAt: item.updatedAt ?? '',
  };
}

function mapObservedFinding(item: RawObservedFinding): DocOpsAuditFinding {
  return {
    id: item.id,
    documentId: item.documentId,
    category: sanitizeFindingCategory(item.category),
    severity: sanitizeRiskLevel(item.severity),
    title: item.title,
    explanation: item.explanation,
    evidenceQuote: item.evidenceQuote ?? null,
    estimatedImpactUsd: normalizeNumber(item.estimatedImpactUsd),
    relatedContractId: item.relatedContractId ?? null,
    recommendedAction: item.recommendedAction ?? null,
    createdAt: item.createdAt ?? '',
    updatedAt: item.updatedAt ?? '',
  };
}

function mapObservedTelemetryMetric(item: RawObservedTelemetryMetric): DocOpsTelemetryMetric {
  return {
    id: item.id,
    operation: item.operation,
    modelId: item.modelId,
    latencyMs: Number.isFinite(item.latencyMs) ? item.latencyMs : 0,
    inputTokens: normalizeNumber(item.inputTokens),
    outputTokens: normalizeNumber(item.outputTokens),
    estimatedCostUsd: normalizeNumber(item.estimatedCostUsd),
    cacheSavedUsd: normalizeNumber(item.cacheSavedUsd),
    createdAt: item.createdAt ?? '',
    updatedAt: item.updatedAt ?? '',
  };
}

function sortDocumentsDesc(documents: DocOpsDocument[]): DocOpsDocument[] {
  return [...documents].sort((a, b) => {
    const timeA = a.createdAt ? Date.parse(a.createdAt) : Number.NaN;
    const timeB = b.createdAt ? Date.parse(b.createdAt) : Number.NaN;
    const validA = Number.isFinite(timeA);
    const validB = Number.isFinite(timeB);

    if (validA && validB && timeB !== timeA) {
      return timeB - timeA;
    }
    if (validA !== validB) {
      return validB ? 1 : -1;
    }
    return b.id.localeCompare(a.id);
  });
}

function extractErrorDetails(err: unknown, depth = 0): string | null {
  if (depth > 3 || err === null || err === undefined) {
    return null;
  }
  if (typeof err === 'string') {
    const trimmed = err.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (err instanceof Error) {
    const trimmed = err.message.trim();
    return trimmed.length > 0 ? trimmed : err.name;
  }
  if (typeof err === 'object') {
    if ('message' in err && typeof err.message === 'string') {
      const trimmed = err.message.trim();
      if (trimmed.length > 0) {
        return trimmed;
      }
    }
    if ('error' in err) {
      const nested = extractErrorDetails(err.error, depth + 1);
      if (nested) {
        return nested;
      }
    }
  }
  return null;
}

function formatSyncError(modelLabel: string, err: unknown): string {
  const detail = extractErrorDetails(err);
  if (detail) {
    return `Error en suscripción en vivo de ${modelLabel} (AppSync): ${detail}`;
  }
  return `No se pudo sincronizar ${modelLabel} con AWS AppSync. Intenta reconectar.`;
}

/**
 * Suscribe el frontend en tiempo real a Document, AuditFinding y TelemetryMetric vía AppSync observeQuery().
 */
export function useDocOpsData(enabled: boolean): DocOpsLiveDataState {
  const [documents, setDocuments] = useState<DocOpsDocument[]>([]);
  const [findings, setFindings] = useState<DocOpsAuditFinding[]>([]);
  const [telemetryMetrics, setTelemetryMetrics] = useState<DocOpsTelemetryMetric[]>([]);
  const [isSynced, setIsSynced] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryCounter, setRetryCounter] = useState(0);

  const retrySync = useCallback(() => {
    setRetryCounter((prev) => prev + 1);
  }, []);

  useEffect(() => {
    if (!enabled) {
      setDocuments([]);
      setFindings([]);
      setTelemetryMetrics([]);
      setIsSynced(false);
      setIsLoading(false);
      setError(null);
      return;
    }

    let active = true;
    let docsSnapshotReceived = false;
    let findingsSnapshotReceived = false;
    let telemetrySnapshotReceived = false;

    setIsLoading(true);
    setIsSynced(false);
    setError(null);

    const markSyncedIfReady = () => {
      if (docsSnapshotReceived && findingsSnapshotReceived && telemetrySnapshotReceived) {
        setIsSynced(true);
        setIsLoading(false);
        setError(null);
      }
    };

    let documentSubscription: Unsubscribable | null = null;
    let findingSubscription: Unsubscribable | null = null;
    let telemetrySubscription: Unsubscribable | null = null;

    try {
      const client = getDataClient();
      const documentModel: ObserveQuerySource<RawObservedDocument> = client.models.Document;
      const findingModel: ObserveQuerySource<RawObservedFinding> = client.models.AuditFinding;
      const telemetryModel: ObserveQuerySource<RawObservedTelemetryMetric> =
        client.models.TelemetryMetric;

      documentSubscription = documentModel.observeQuery().subscribe({
        next: ({ items }) => {
          if (!active) {
            return;
          }
          docsSnapshotReceived = true;
          setDocuments(sortDocumentsDesc(items.map(mapObservedDocument)));
          markSyncedIfReady();
        },
        error: (err: unknown) => {
          if (!active) {
            return;
          }
          setError(formatSyncError('documentos', err));
          setIsLoading(false);
          setIsSynced(false);
        },
      });

      findingSubscription = findingModel.observeQuery().subscribe({
        next: ({ items }) => {
          if (!active) {
            return;
          }
          findingsSnapshotReceived = true;
          setFindings(items.map(mapObservedFinding));
          markSyncedIfReady();
        },
        error: (err: unknown) => {
          if (!active) {
            return;
          }
          setError(formatSyncError('hallazgos de auditoría', err));
          setIsLoading(false);
          setIsSynced(false);
        },
      });

      telemetrySubscription = telemetryModel.observeQuery().subscribe({
        next: ({ items }) => {
          if (!active) {
            return;
          }
          telemetrySnapshotReceived = true;
          setTelemetryMetrics(items.map(mapObservedTelemetryMetric));
          markSyncedIfReady();
        },
        error: (err: unknown) => {
          if (!active) {
            return;
          }
          setError(formatSyncError('telemetría FinOps', err));
          setIsLoading(false);
          setIsSynced(false);
        },
      });
    } catch (err: unknown) {
      if (active) {
        setError(formatSyncError('AppSync', err));
        setIsLoading(false);
        setIsSynced(false);
      }
    }

    return () => {
      active = false;
      documentSubscription?.unsubscribe();
      findingSubscription?.unsubscribe();
      telemetrySubscription?.unsubscribe();
    };
  }, [enabled, retryCounter]);

  return {
    documents,
    findings,
    telemetryMetrics,
    isSynced,
    isLoading,
    error,
    retrySync,
  };
}
