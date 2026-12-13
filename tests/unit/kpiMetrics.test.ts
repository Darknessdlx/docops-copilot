import { describe, expect, it } from 'vitest';
import { computeFinOpsKpis } from '../../src/lib/kpiMetrics';
import type {
  DocOpsAuditFinding,
  DocOpsDocument,
  DocOpsTelemetryMetric,
} from '../../src/lib/types';

function makeDocument(overrides: Partial<DocOpsDocument> = {}): DocOpsDocument {
  return {
    id: 'doc-1',
    title: 'Documento Demo',
    fileName: 'documento.png',
    s3Key: 'documents/doc-1/documento.png',
    mimeType: 'image/png',
    documentType: 'INVOICE',
    status: 'PENDING_APPROVAL',
    ...overrides,
  };
}

function makeFinding(overrides: Partial<DocOpsAuditFinding> = {}): DocOpsAuditFinding {
  return {
    id: 'finding-1',
    documentId: 'doc-1',
    category: 'CONTRACT_OVERCHARGE',
    severity: 'CRITICAL',
    title: 'Sobrecobro detectado',
    explanation: 'El monto excede el tope mensual pactado.',
    ...overrides,
  };
}

function makeTelemetry(overrides: Partial<DocOpsTelemetryMetric> = {}): DocOpsTelemetryMetric {
  return {
    id: 'metric-1',
    operation: 'DOCUMENT_AUDIT',
    modelId: 'us.amazon.nova-pro-v1:0',
    latencyMs: 2500,
    inputTokens: 1000,
    outputTokens: 300,
    estimatedCostUsd: 0.005,
    cacheSavedUsd: 0,
    ...overrides,
  };
}

describe('computeFinOpsKpis', () => {
  it('retorna todos los indicadores en cero cuando no hay datos', () => {
    expect(
      computeFinOpsKpis({
        documents: [],
        findings: [],
        telemetryMetrics: [],
      }),
    ).toEqual({
      totalAuditedAmountUsd: 0,
      auditedDocumentCount: 0,
      invoiceCount: 0,
      contractCount: 0,
      excludedDuplicateCount: 0,
      excludedFailedCount: 0,
      totalRiskImpactUsd: 0,
      overchargeImpactUsd: 0,
      overchargeCount: 0,
      duplicateImpactUsd: 0,
      highOrCriticalDocumentCount: 0,
      pendingApprovalCount: 0,
      flaggedDuplicateCount: 0,
      inProgressCount: 0,
      totalCacheSavedUsd: 0,
      totalAiCostUsd: 0,
      cacheHitCount: 0,
      totalTokensUsed: 0,
    });
  });

  it('calcula KPIs reales excluyendo duplicados y fallidos del monto y conteo auditado', () => {
    const documents: readonly DocOpsDocument[] = [
      makeDocument({
        id: 'doc-contract',
        documentType: 'CONTRACT',
        status: 'APPROVED',
        totalAmount: 1200,
        contractMonthlyCap: 1200,
        riskLevel: 'HIGH',
        estimatedAiCostUsd: 0.004054,
      }),
      makeDocument({
        id: 'doc-invoice-overcharge',
        documentType: 'INVOICE',
        status: 'PENDING_APPROVAL',
        totalAmount: 1550,
        riskLevel: 'CRITICAL',
        estimatedAiCostUsd: 0.014007,
      }),
      makeDocument({
        id: 'doc-invoice-duplicate',
        documentType: 'INVOICE',
        status: 'FLAGGED_DUPLICATE',
        totalAmount: 1550,
        riskLevel: 'CRITICAL',
        cacheHit: true,
        estimatedAiCostUsd: 0,
      }),
      makeDocument({
        id: 'doc-failed',
        documentType: 'INVOICE',
        status: 'FAILED',
        totalAmount: 999,
        riskLevel: 'LOW',
        estimatedAiCostUsd: 0.001,
      }),
    ];

    const findings: readonly DocOpsAuditFinding[] = [
      makeFinding({
        id: 'f-1',
        documentId: 'doc-invoice-overcharge',
        category: 'CONTRACT_OVERCHARGE',
        severity: 'CRITICAL',
        estimatedImpactUsd: 350,
      }),
      makeFinding({
        id: 'f-2',
        documentId: 'doc-invoice-duplicate',
        category: 'DUPLICATE_INVOICE',
        severity: 'CRITICAL',
        estimatedImpactUsd: 1550,
      }),
      makeFinding({
        id: 'f-3',
        documentId: 'doc-contract',
        category: 'AUTO_RENEWAL',
        severity: 'HIGH',
        estimatedImpactUsd: 100,
      }),
    ];

    const telemetryMetrics: readonly DocOpsTelemetryMetric[] = [
      makeTelemetry({
        id: 'm-1',
        operation: 'DOCUMENT_NORMALIZE',
        modelId: 'us.amazon.nova-lite-v1:0',
        inputTokens: 400,
        outputTokens: 150,
        estimatedCostUsd: 0.00006,
        cacheSavedUsd: 0,
      }),
      makeTelemetry({
        id: 'm-2',
        operation: 'DOCUMENT_AUDIT',
        modelId: 'us.amazon.nova-pro-v1:0',
        inputTokens: 3261,
        outputTokens: 258,
        estimatedCostUsd: 0.013947,
        cacheSavedUsd: 0,
      }),
      makeTelemetry({
        id: 'm-3',
        operation: 'CACHE_DEDUP',
        modelId: 'SHA256_CACHE',
        inputTokens: 0,
        outputTokens: 0,
        estimatedCostUsd: 0,
        cacheSavedUsd: 0.012,
      }),
      makeTelemetry({
        id: 'm-4',
        operation: 'COPILOT_CHAT',
        modelId: 'us.amazon.nova-pro-v1:0',
        inputTokens: 2000,
        outputTokens: 200,
        estimatedCostUsd: 0.003434,
        cacheSavedUsd: 0,
      }),
    ];

    const summary = computeFinOpsKpis({
      documents,
      findings,
      telemetryMetrics,
    });

    expect(summary).toEqual({
      totalAuditedAmountUsd: 2750,
      auditedDocumentCount: 2,
      invoiceCount: 1,
      contractCount: 1,
      excludedDuplicateCount: 1,
      excludedFailedCount: 1,
      totalRiskImpactUsd: 2000,
      overchargeImpactUsd: 350,
      overchargeCount: 1,
      duplicateImpactUsd: 1550,
      highOrCriticalDocumentCount: 3,
      pendingApprovalCount: 1,
      flaggedDuplicateCount: 1,
      inProgressCount: 0,
      totalCacheSavedUsd: 0.012,
      totalAiCostUsd: 0.017441,
      cacheHitCount: 1,
      totalTokensUsed: 6269,
    });
  });

  it('contabiliza correctamente documentos en procesamiento y fallback cuando no hay telemetria', () => {
    const documents: readonly DocOpsDocument[] = [
      makeDocument({ id: 'd-1', status: 'UPLOADED', totalAmount: 100, estimatedAiCostUsd: 0.004054 }),
      makeDocument({ id: 'd-2', status: 'HASH_CHECKING', totalAmount: 200, estimatedAiCostUsd: 0.014007 }),
      makeDocument({ id: 'd-3', status: 'EXTRACTING_OCR', totalAmount: 300, estimatedAiCostUsd: 0.003434 }),
      makeDocument({ id: 'd-4', status: 'AUDITING_AI', documentType: 'CONTRACT', totalAmount: 400 }),
      makeDocument({
        id: 'd-5',
        status: 'FLAGGED_DUPLICATE',
        cacheHit: true,
        totalAmount: 500,
        estimatedAiCostUsd: 0,
      }),
      makeDocument({
        id: 'd-6',
        status: 'APPROVED',
        cacheHit: true,
        totalAmount: 50,
        estimatedAiCostUsd: 0,
      }),
    ];

    const summary = computeFinOpsKpis({
      documents,
      findings: [],
      telemetryMetrics: [],
    });

    expect(summary.totalAuditedAmountUsd).toBe(1050);
    expect(summary.auditedDocumentCount).toBe(5);
    expect(summary.invoiceCount).toBe(4);
    expect(summary.contractCount).toBe(1);
    expect(summary.inProgressCount).toBe(4);
    expect(summary.flaggedDuplicateCount).toBe(1);
    expect(summary.totalCacheSavedUsd).toBe(0);
    expect(summary.totalAiCostUsd).toBe(0.021495);
    expect(summary.cacheHitCount).toBe(2);
    expect(summary.totalTokensUsed).toBe(0);
  });

  it('detecta cache hits por operation o modelId sin doble conteo y sanea numeros no validos', () => {
    const documents: readonly DocOpsDocument[] = [
      makeDocument({
        id: 'd-bad-num',
        status: 'PENDING_APPROVAL',
        totalAmount: Number.NaN,
        riskLevel: 'LOW',
      }),
      makeDocument({
        id: 'd-neg',
        status: 'APPROVED',
        totalAmount: -500,
      }),
      makeDocument({
        id: 'd-inf',
        status: 'APPROVED',
        totalAmount: Number.POSITIVE_INFINITY,
      }),
    ];

    const findings: readonly DocOpsAuditFinding[] = [
      makeFinding({
        id: 'f-neg',
        category: 'CONTRACT_OVERCHARGE',
        estimatedImpactUsd: -120,
      }),
      makeFinding({
        id: 'f-nan',
        category: 'DUPLICATE_INVOICE',
        estimatedImpactUsd: Number.NaN,
      }),
      makeFinding({
        id: 'f-valid',
        category: 'CONTRACT_OVERCHARGE',
        estimatedImpactUsd: 125.5,
      }),
    ];

    const telemetryMetrics: readonly DocOpsTelemetryMetric[] = [
      makeTelemetry({
        id: 'm-op-only',
        operation: 'CACHE_DEDUP',
        modelId: 'custom-cache',
        inputTokens: null,
        outputTokens: -10,
        estimatedCostUsd: Number.NaN,
        cacheSavedUsd: 0.012,
      }),
      makeTelemetry({
        id: 'm-model-only',
        operation: 'DEDUP_FAST',
        modelId: 'SHA256_CACHE',
        inputTokens: undefined,
        outputTokens: Number.POSITIVE_INFINITY,
        estimatedCostUsd: -1,
        cacheSavedUsd: 0.0035,
      }),
    ];

    const summary = computeFinOpsKpis({
      documents,
      findings,
      telemetryMetrics,
    });

    expect(summary.totalAuditedAmountUsd).toBe(0);
    expect(summary.totalRiskImpactUsd).toBe(125.5);
    expect(summary.overchargeImpactUsd).toBe(125.5);
    expect(summary.overchargeCount).toBe(2);
    expect(summary.duplicateImpactUsd).toBe(0);
    expect(summary.totalCacheSavedUsd).toBe(0.0155);
    expect(summary.totalAiCostUsd).toBe(0);
    expect(summary.cacheHitCount).toBe(2);
    expect(summary.totalTokensUsed).toBe(0);
  });
});
