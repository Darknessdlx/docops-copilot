import { describe, expect, it } from 'vitest';
import {
  MAX_APPROVAL_COMMENT_CHARS,
  buildOverchargeComparison,
  getActorRoleLabel,
  getApprovalPanelState,
  getAuditActionLabel,
  getFindingCategoryLabel,
  mapApprovalErrorToSpanish,
  parseExtractedJson,
  sortAuditEventsChronologically,
  validateApprovalComment,
  type AuditEventView,
} from '../../src/lib/documentDetail';
import type { DocOpsAuditFinding, DocOpsDocument } from '../../src/lib/types';

function makeDoc(overrides: Partial<DocOpsDocument> = {}): DocOpsDocument {
  return {
    id: 'doc-1',
    title: 'Documento Base',
    fileName: 'doc.png',
    s3Key: 'documents/doc-1/doc.png',
    mimeType: 'image/png',
    documentType: 'INVOICE',
    status: 'PENDING_APPROVAL',
    currency: 'USD',
    ...overrides,
  };
}

function makeFinding(overrides: Partial<DocOpsAuditFinding> = {}): DocOpsAuditFinding {
  return {
    id: 'finding-1',
    documentId: 'doc-1',
    category: 'CONTRACT_OVERCHARGE',
    severity: 'CRITICAL',
    title: 'Sobrecobro contractual detectado',
    explanation: 'Excede el tope mensual.',
    ...overrides,
  };
}

describe('parseExtractedJson', () => {
  it('parsea cadenas JSON validas y retorna objetos planos tal cual', () => {
    expect(parseExtractedJson('{"crossCheck":{"matchedContractId":"c-1"}}')).toEqual({
      crossCheck: { matchedContractId: 'c-1' },
    });

    const plain = { documentType: 'INVOICE', tokens: { inputTokens: 100 } };
    expect(parseExtractedJson(plain)).toBe(plain);
  });

  it('retorna null ante JSON invalido, arreglos, primitivos o nulos', () => {
    expect(parseExtractedJson(null)).toBeNull();
    expect(parseExtractedJson(undefined)).toBeNull();
    expect(parseExtractedJson('')).toBeNull();
    expect(parseExtractedJson('   ')).toBeNull();
    expect(parseExtractedJson('{invalido')).toBeNull();
    expect(parseExtractedJson('[1, 2, 3]')).toBeNull();
    expect(parseExtractedJson('"texto"')).toBeNull();
    expect(parseExtractedJson(123)).toBeNull();
    expect(parseExtractedJson(['a'])).toBeNull();
  });
});

describe('buildOverchargeComparison', () => {
  const contract = makeDoc({
    id: 'contract-1',
    title: 'Contrato CloudHosting LATAM',
    documentType: 'CONTRACT',
    status: 'PENDING_APPROVAL',
    contractMonthlyCap: 1200,
    currency: 'USD',
  });

  it('calcula comparativa exacta usando relatedContractId del hallazgo', () => {
    const invoice = makeDoc({
      id: 'inv-1',
      totalAmount: 1550,
      currency: 'USD',
    });
    const findings: readonly DocOpsAuditFinding[] = [
      makeFinding({
        documentId: 'inv-1',
        category: 'CONTRACT_OVERCHARGE',
        relatedContractId: 'contract-1',
        estimatedImpactUsd: 350,
      }),
    ];

    expect(buildOverchargeComparison(invoice, findings, [contract, invoice])).toEqual({
      contractDocumentId: 'contract-1',
      contractTitle: 'Contrato CloudHosting LATAM',
      contractCapUsd: 1200,
      invoiceTotalUsd: 1550,
      differenceUsd: 350,
      differencePercent: 29.17,
      currency: 'USD',
    });
  });

  it('usa extractedJson.crossCheck.matchedContractId como respaldo cuando falta relatedContractId', () => {
    const invoice = makeDoc({
      id: 'inv-2',
      totalAmount: 1350.55,
      currency: 'usd',
      extractedJson: JSON.stringify({
        crossCheck: {
          matchedContractId: 'contract-1',
          overchargeAmountUsd: 150.55,
          overchargePercent: 12.55,
        },
      }),
    });
    const findings: readonly DocOpsAuditFinding[] = [
      makeFinding({
        documentId: 'inv-2',
        category: 'CONTRACT_OVERCHARGE',
        relatedContractId: null,
      }),
    ];

    expect(buildOverchargeComparison(invoice, findings, [contract, invoice])).toEqual({
      contractDocumentId: 'contract-1',
      contractTitle: 'Contrato CloudHosting LATAM',
      contractCapUsd: 1200,
      invoiceTotalUsd: 1350.55,
      differenceUsd: 150.55,
      differencePercent: 12.55,
      currency: 'USD',
    });
  });

  it('retorna null cuando no existe CONTRACT_OVERCHARGE o falta contrato/tope/monto', () => {
    const invoice = makeDoc({ id: 'inv-3', totalAmount: 1550 });
    expect(
      buildOverchargeComparison(
        invoice,
        [makeFinding({ documentId: 'inv-3', category: 'RISKY_CLAUSE', relatedContractId: 'contract-1' })],
        [contract, invoice],
      ),
    ).toBeNull();

    expect(
      buildOverchargeComparison(
        invoice,
        [makeFinding({ documentId: 'other-inv', category: 'CONTRACT_OVERCHARGE', relatedContractId: 'contract-1' })],
        [contract, invoice],
      ),
    ).toBeNull();

    expect(
      buildOverchargeComparison(
        invoice,
        [makeFinding({ documentId: 'inv-3', category: 'CONTRACT_OVERCHARGE', relatedContractId: 'missing' })],
        [contract, invoice],
      ),
    ).toBeNull();

    const contractWithoutCap = makeDoc({
      id: 'contract-nocap',
      documentType: 'CONTRACT',
      contractMonthlyCap: null,
    });
    expect(
      buildOverchargeComparison(
        invoice,
        [
          makeFinding({
            documentId: 'inv-3',
            category: 'CONTRACT_OVERCHARGE',
            relatedContractId: 'contract-nocap',
          }),
        ],
        [contractWithoutCap, invoice],
      ),
    ).toBeNull();
  });
});

describe('sortAuditEventsChronologically y traducciones', () => {
  it('ordena eventos cronologicamente ascendentes sin mutar la entrada', () => {
    const original: readonly AuditEventView[] = [
      {
        id: 'ev-3',
        action: 'DOCUMENT_REJECTED',
        actorEmail: 'finanzas@pyme.local',
        actorRole: 'FINANCE_APPROVER',
        createdAt: '2026-12-12T21:05:00.000Z',
      },
      {
        id: 'ev-invalid',
        action: 'PIPELINE_FAILED',
        actorEmail: 'system@docops.local',
        actorRole: 'SYSTEM_PIPELINE',
        createdAt: 'fecha-invalida',
      },
      {
        id: 'ev-1',
        action: 'AI_AUDIT_COMPLETED',
        actorEmail: 'system@docops.local',
        actorRole: 'SYSTEM_PIPELINE',
        createdAt: '2026-12-12T21:00:00.000Z',
      },
    ];

    const sorted = sortAuditEventsChronologically(original);
    expect(sorted.map((ev) => ev.id)).toEqual(['ev-1', 'ev-3', 'ev-invalid']);
    expect(original.map((ev) => ev.id)).toEqual(['ev-3', 'ev-invalid', 'ev-1']);
  });

  it('traduce acciones, roles y categorias de hallazgos al espanol', () => {
    expect(getAuditActionLabel('DUPLICATE_DETECTED')).toBe('Duplicado detectado por SHA-256');
    expect(getAuditActionLabel('AI_AUDIT_COMPLETED')).toBe('Auditoría IA completada');
    expect(getAuditActionLabel('DOCUMENT_APPROVED')).toBe('Documento aprobado');
    expect(getAuditActionLabel('DOCUMENT_REJECTED')).toBe('Documento rechazado');
    expect(getAuditActionLabel('PIPELINE_FAILED')).toBe('Error en pipeline de auditoría');
    expect(getAuditActionLabel(null)).toBe('Evento de auditoría');
    expect(getAuditActionLabel('CUSTOM_ACTION')).toBe('CUSTOM_ACTION');

    expect(getActorRoleLabel('FINANCE_APPROVER')).toBe('Director de Finanzas');
    expect(getActorRoleLabel('OPERATOR')).toBe('Operador');
    expect(getActorRoleLabel('SYSTEM_PIPELINE')).toBe('Pipeline AWS');
    expect(getActorRoleLabel('')).toBe('Sistema');

    expect(getFindingCategoryLabel('DUPLICATE_INVOICE')).toBe('Factura duplicada');
    expect(getFindingCategoryLabel('CONTRACT_OVERCHARGE')).toBe('Sobrecobro contractual');
    expect(getFindingCategoryLabel('RISKY_CLAUSE')).toBe('Cláusula riesgosa');
    expect(getFindingCategoryLabel('AUTO_RENEWAL')).toBe('Renovación automática');
    expect(getFindingCategoryLabel('TAX_MISMATCH')).toBe('Inconsistencia fiscal');
    expect(getFindingCategoryLabel('MISSING_DATA')).toBe('Datos faltantes');
    expect(getFindingCategoryLabel(undefined)).toBe('Observación general');
  });
});

describe('getApprovalPanelState, validateApprovalComment y mapApprovalErrorToSpanish', () => {
  it('bloquea OPERATOR con locked_rbac replicando restriccion del servidor', () => {
    const state = getApprovalPanelState('OPERATOR', 'PENDING_APPROVAL');
    expect(state.kind).toBe('locked_rbac');
    expect(state.allowApprove).toBe(false);
    expect(state.allowReject).toBe(false);
    if (state.kind === 'locked_rbac') {
      expect(state.reason).toContain('OPERATOR');
      expect(state.reason).toContain('FINANCE_APPROVER');
    }
  });

  it('habilita aprobar/rechazar segun transiciones validas para FINANCE_APPROVER', () => {
    expect(getApprovalPanelState('FINANCE_APPROVER', 'PENDING_APPROVAL')).toEqual({
      kind: 'ready',
      allowApprove: true,
      allowReject: true,
    });

    const dup = getApprovalPanelState('FINANCE_APPROVER', 'FLAGGED_DUPLICATE');
    expect(dup.kind).toBe('ready');
    expect(dup.allowApprove).toBe(true);
    expect(dup.allowReject).toBe(true);

    const failed = getApprovalPanelState('FINANCE_APPROVER', 'FAILED');
    expect(failed.kind).toBe('ready');
    expect(failed.allowApprove).toBe(false);
    expect(failed.allowReject).toBe(true);

    for (const status of [
      'UPLOADED',
      'HASH_CHECKING',
      'EXTRACTING_OCR',
      'AUDITING_AI',
      'APPROVED',
      'REJECTED',
      null,
    ] as const) {
      const state = getApprovalPanelState('FINANCE_APPROVER', status);
      expect(state.kind).toBe('not_allowed');
      expect(state.allowApprove).toBe(false);
      expect(state.allowReject).toBe(false);
    }
  });

  it('valida comentario obligatorio tras trim y limite de 1000 caracteres', () => {
    expect(MAX_APPROVAL_COMMENT_CHARS).toBe(1000);

    const empty = validateApprovalComment('   ');
    expect(empty.ok).toBe(false);

    const valid = validateApprovalComment('  Aprobado tras validar presupuesto.  ');
    expect(valid).toEqual({
      ok: true,
      comment: 'Aprobado tras validar presupuesto.',
    });

    const atLimit = validateApprovalComment('x'.repeat(1000));
    expect(atLimit.ok).toBe(true);

    const overLimit = validateApprovalComment('x'.repeat(1001));
    expect(overLimit.ok).toBe(false);
    if (!overLimit.ok) {
      expect(overLimit.reason).toContain('1000');
    }
  });

  it('traduce errores de AppSync, Cognito y red al espanol', () => {
    expect(
      mapApprovalErrorToSpanish('Not Authorized to access decideDocumentApproval on type Mutation'),
    ).toContain('FINANCE_APPROVER');

    expect(mapApprovalErrorToSpanish('Token expired')).toContain('Amazon Cognito');
    expect(mapApprovalErrorToSpanish('Network Error: Failed to fetch')).toContain('AWS AppSync');
    expect(
      mapApprovalErrorToSpanish(
        'No se puede aprobar un documento en estado FAILED; solo se permite rechazarlo.',
      ),
    ).toContain('FAILED');
    expect(mapApprovalErrorToSpanish('')).toContain('No se pudo registrar');
  });
});
