import { describe, expect, it } from 'vitest';
import {
  getDocumentComparableAmount,
  sortPipelineDocuments,
  summarizeDocumentOvercharge,
} from '../../src/lib/pipelineTableHelpers';
import type { DocOpsAuditFinding, DocOpsDocument } from '../../src/lib/types';

function makeDoc(overrides: Partial<DocOpsDocument> = {}): DocOpsDocument {
  return {
    id: 'doc-1',
    title: 'Documento Demo',
    fileName: 'doc.png',
    s3Key: 'documents/doc-1/doc.png',
    mimeType: 'image/png',
    documentType: 'INVOICE',
    status: 'PENDING_APPROVAL',
    createdAt: '2026-12-13T10:00:00.000Z',
    ...overrides,
  };
}

function makeFinding(overrides: Partial<DocOpsAuditFinding> = {}): DocOpsAuditFinding {
  return {
    id: 'finding-1',
    documentId: 'doc-1',
    category: 'CONTRACT_OVERCHARGE',
    severity: 'CRITICAL',
    title: 'Sobrecobro',
    explanation: 'Excede tope.',
    ...overrides,
  };
}

describe('summarizeDocumentOvercharge', () => {
  it('suma hallazgos CONTRACT_OVERCHARGE con impacto positivo', () => {
    const doc = makeDoc({ totalAmount: 1550 });
    const findings: readonly DocOpsAuditFinding[] = [
      makeFinding({ category: 'CONTRACT_OVERCHARGE', estimatedImpactUsd: 350 }),
      makeFinding({ id: 'f-2', category: 'RISKY_CLAUSE', estimatedImpactUsd: 500 }),
    ];

    expect(summarizeDocumentOvercharge(doc, findings)).toEqual({
      impactUsd: 350,
      kind: 'OVERCHARGE',
    });
  });

  it('usa el impacto o totalAmount cuando el documento es FLAGGED_DUPLICATE sin sobrecobro', () => {
    const doc = makeDoc({
      status: 'FLAGGED_DUPLICATE',
      totalAmount: 1550,
    });

    expect(summarizeDocumentOvercharge(doc, [])).toEqual({
      impactUsd: 1550,
      kind: 'DUPLICATE',
    });

    const withFinding = summarizeDocumentOvercharge(doc, [
      makeFinding({ category: 'DUPLICATE_INVOICE', estimatedImpactUsd: 1550 }),
    ]);
    expect(withFinding).toEqual({
      impactUsd: 1550,
      kind: 'DUPLICATE',
    });
  });

  it('retorna null cuando no hay sobrecobro ni duplicado con monto', () => {
    const doc = makeDoc({ status: 'APPROVED', totalAmount: 1200 });
    expect(
      summarizeDocumentOvercharge(doc, [
        makeFinding({ category: 'RISKY_CLAUSE', estimatedImpactUsd: 0 }),
      ]),
    ).toBeNull();
  });
});

describe('getDocumentComparableAmount', () => {
  it('usa contractMonthlyCap en contratos cuando totalAmount es nulo', () => {
    const contract = makeDoc({
      documentType: 'CONTRACT',
      totalAmount: null,
      contractMonthlyCap: 1200,
    });
    expect(getDocumentComparableAmount(contract)).toBe(1200);
  });

  it('retorna -1 cuando no existe monto ni tope válido', () => {
    const empty = makeDoc({ totalAmount: null, contractMonthlyCap: null });
    expect(getDocumentComparableAmount(empty)).toBe(-1);
  });
});

describe('sortPipelineDocuments', () => {
  const docA = makeDoc({
    id: 'a',
    title: 'Contrato',
    documentType: 'CONTRACT',
    totalAmount: null,
    contractMonthlyCap: 1200,
    riskLevel: 'HIGH',
    riskScore: 75,
    processingMs: 6500,
    createdAt: '2026-12-13T10:00:00.000Z',
  });
  const docB = makeDoc({
    id: 'b',
    title: 'Factura Sobrecobro',
    totalAmount: 1550,
    riskLevel: 'CRITICAL',
    riskScore: 90,
    processingMs: 7700,
    createdAt: '2026-12-13T10:02:00.000Z',
  });
  const docC = makeDoc({
    id: 'c',
    title: 'Duplicado',
    status: 'FLAGGED_DUPLICATE',
    totalAmount: 1550,
    riskLevel: 'HIGH',
    riskScore: 80,
    processingMs: 310,
    createdAt: '2026-12-13T10:04:00.000Z',
  });

  it('ordena por fecha descendente sin mutar el arreglo original', () => {
    const source = [docA, docB, docC];
    const sorted = sortPipelineDocuments(source, 'date', 'desc');
    expect(sorted.map((d) => d.id)).toEqual(['c', 'b', 'a']);
    expect(source.map((d) => d.id)).toEqual(['a', 'b', 'c']);
  });

  it('ordena por monto considerando contractMonthlyCap en contratos', () => {
    const sortedAsc = sortPipelineDocuments([docB, docA], 'amount', 'asc');
    expect(sortedAsc.map((d) => d.id)).toEqual(['a', 'b']);

    const sortedDesc = sortPipelineDocuments([docA, docB], 'amount', 'desc');
    expect(sortedDesc.map((d) => d.id)).toEqual(['b', 'a']);
  });

  it('ordena por nivel y puntaje de riesgo', () => {
    const sorted = sortPipelineDocuments([docA, docC, docB], 'risk', 'desc');
    expect(sorted.map((d) => d.id)).toEqual(['b', 'c', 'a']);
  });

  it('ordena por latencia ascendente y descendente', () => {
    const sortedAsc = sortPipelineDocuments([docA, docB, docC], 'latency', 'asc');
    expect(sortedAsc.map((d) => d.id)).toEqual(['c', 'a', 'b']);
  });
});
