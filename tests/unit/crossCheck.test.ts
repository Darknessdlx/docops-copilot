import { describe, expect, it } from 'vitest';
import type { ParsedAuditResponse } from '../../amplify/functions/shared/bedrockParser';
import {
  CRITICAL_OVERCHARGE_PERCENT,
  CRITICAL_OVERCHARGE_USD,
  OVERCHARGE_TOLERANCE_USD,
  crossCheckInvoiceAgainstContracts,
  mergeAuditFindings,
  selectApplicableContract,
} from '../../amplify/functions/shared/crossCheck';

describe('constantes y escenario CloudHosting LATAM', () => {
  it('mantiene las constantes normativas de tolerancia y umbrales criticos', () => {
    expect(OVERCHARGE_TOLERANCE_USD).toBe(0.01);
    expect(CRITICAL_OVERCHARGE_USD).toBe(100);
    expect(CRITICAL_OVERCHARGE_PERCENT).toBe(10);
  });

  it('detecta el sobrecobro CloudHosting ($1,200 vs $1,550 -> +$350, +29.17%, CRITICAL)', () => {
    const result = crossCheckInvoiceAgainstContracts(
      {
        id: 'inv-ch-0891',
        title: 'Factura #CH-2026-0891',
        invoiceNumber: 'CH-2026-0891',
        vendorName: 'CloudHosting LATAM S.A. de C.V.',
        currency: 'USD',
        totalAmount: 1550,
        taxAmount: 213.79,
      },
      [
        {
          id: 'contract-ch-2026',
          title: 'Contrato Servicios Cloud LATAM',
          documentType: 'CONTRACT',
          status: 'APPROVED',
          vendorName: 'CloudHosting LATAM S.A.',
          currency: 'USD',
          contractMonthlyCap: 1200,
          updatedAt: '2026-03-01T10:00:00Z',
        },
      ],
    );

    expect(result.currencyMismatch).toBe(false);
    expect(result.matchedContract?.id).toBe('contract-ch-2026');
    expect(result.overchargeAmountUsd).toBe(350);
    expect(result.overchargePercent).toBe(29.17);
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0]).toMatchObject({
      category: 'CONTRACT_OVERCHARGE',
      severity: 'CRITICAL',
      estimatedImpactUsd: 350,
      relatedContractId: 'contract-ch-2026',
    });
    expect(result.findings[0]?.explanation).toContain('350.00');
    expect(result.findings[0]?.explanation).toContain('29.17%');
  });
});

describe('umbrales de sobrecobro y tolerancia', () => {
  it('clasifica sobrecobro moderado (< $100 y < 10%) como HIGH', () => {
    const result = crossCheckInvoiceAgainstContracts(
      {
        id: 'inv-mod',
        vendorName: 'Nube Empresarial SA',
        currency: 'USD',
        totalAmount: 2050,
      },
      [
        {
          id: 'contract-mod',
          status: 'APPROVED',
          vendorName: 'Nube Empresarial',
          currency: 'USD',
          contractMonthlyCap: 2000,
        },
      ],
    );

    expect(result.overchargeAmountUsd).toBe(50);
    expect(result.overchargePercent).toBe(2.5);
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0]?.severity).toBe('HIGH');
    expect(result.findings[0]?.category).toBe('CONTRACT_OVERCHARGE');
  });

  it('respeta la tolerancia de $0.01 USD incluso con imprecision IEEE-754', () => {
    const within100 = crossCheckInvoiceAgainstContracts(
      {
        vendorName: 'Proveedor Exacto',
        totalAmount: 100.01,
      },
      [
        {
          id: 'c-100',
          status: 'APPROVED',
          vendorName: 'Proveedor Exacto S.A.',
          contractMonthlyCap: 100,
        },
      ],
    );

    expect(within100.findings).toEqual([]);
    expect(within100.overchargeAmountUsd).toBeUndefined();

    const within1200 = crossCheckInvoiceAgainstContracts(
      {
        vendorName: 'Proveedor Exacto',
        totalAmount: 1200.01,
      },
      [
        {
          id: 'c-1200',
          status: 'APPROVED',
          vendorName: 'Proveedor Exacto S.A.',
          contractMonthlyCap: 1200,
        },
      ],
    );

    expect(within1200.findings).toEqual([]);

    const aboveTolerance = crossCheckInvoiceAgainstContracts(
      {
        vendorName: 'Proveedor Exacto',
        totalAmount: 1200.02,
      },
      [
        {
          id: 'c-1200',
          status: 'APPROVED',
          vendorName: 'Proveedor Exacto S.A.',
          contractMonthlyCap: 1200,
        },
      ],
    );

    expect(aboveTolerance.overchargeAmountUsd).toBe(0.02);
    expect(aboveTolerance.findings).toHaveLength(1);
    expect(aboveTolerance.findings[0]?.severity).toBe('HIGH');
  });

  it('no genera hallazgos cuando la factura esta dentro del tope contractual', () => {
    const result = crossCheckInvoiceAgainstContracts(
      {
        vendorName: 'CloudHosting LATAM',
        totalAmount: 1150,
        taxAmount: 158.62,
      },
      [
        {
          id: 'contract-ok',
          status: 'APPROVED',
          vendorName: 'CloudHosting LATAM S.A.',
          contractMonthlyCap: 1200,
        },
      ],
    );

    expect(result.matchedContract?.id).toBe('contract-ok');
    expect(result.findings).toEqual([]);
    expect(result.overchargeAmountUsd).toBeUndefined();
  });
});

describe('selectApplicableContract y validaciones de divisa e impuestos', () => {
  it('excluye estados invalidos y ordena por APPROVED > PENDING_APPROVAL > fecha > menor tope', () => {
    const selection = selectApplicableContract(
      {
        id: 'inv-1',
        vendorName: 'DataCenter Norte S.A. de C.V.',
        currency: 'USD',
      },
      [
        {
          id: 'c-rejected',
          status: 'REJECTED',
          vendorName: 'DataCenter Norte',
          contractMonthlyCap: 500,
          updatedAt: '2026-03-10T00:00:00Z',
        },
        {
          id: 'c-duplicate',
          status: 'FLAGGED_DUPLICATE',
          vendorName: 'DataCenter Norte',
          contractMonthlyCap: 600,
          updatedAt: '2026-03-11T00:00:00Z',
        },
        {
          id: 'c-pending-new',
          status: 'PENDING_APPROVAL',
          vendorName: 'DataCenter Norte',
          contractMonthlyCap: 700,
          updatedAt: '2026-03-12T00:00:00Z',
        },
        {
          id: 'c-approved-old',
          status: 'APPROVED',
          vendorName: 'DataCenter Norte',
          contractMonthlyCap: 900,
          createdAt: '2026-01-01T00:00:00Z',
        },
        {
          id: 'c-approved-tie-higher-cap',
          status: 'APPROVED',
          vendorName: 'DataCenter Norte',
          contractMonthlyCap: 1100,
          updatedAt: '2026-03-05T00:00:00Z',
        },
        {
          id: 'c-approved-best',
          status: 'APPROVED',
          vendorName: 'DataCenter Norte',
          contractMonthlyCap: 950,
          updatedAt: '2026-03-05T00:00:00Z',
        },
      ],
    );

    expect(selection.currencyMismatch).toBe(false);
    expect(selection.contract?.id).toBe('c-approved-best');
  });

  it('bloquea el cruce cuando ningun contrato elegible coincide en divisa (MXN vs USD)', () => {
    const result = crossCheckInvoiceAgainstContracts(
      {
        vendorName: 'CloudHosting LATAM',
        currency: 'MXN',
        totalAmount: 25000,
      },
      [
        {
          id: 'c-usd',
          status: 'APPROVED',
          vendorName: 'CloudHosting LATAM S.A.',
          currency: 'USD',
          contractMonthlyCap: 1200,
        },
      ],
    );

    expect(result.matchedContract).toBeUndefined();
    expect(result.currencyMismatch).toBe(true);
    expect(result.findings).toEqual([]);
  });

  it('emite TAX_MISMATCH HIGH por impuesto negativo o superior al total', () => {
    const negativeTax = crossCheckInvoiceAgainstContracts(
      {
        vendorName: 'Proveedor Fiscal',
        totalAmount: 500,
        taxAmount: -25,
      },
      [],
    );

    expect(negativeTax.findings).toHaveLength(1);
    expect(negativeTax.findings[0]).toMatchObject({
      category: 'TAX_MISMATCH',
      severity: 'HIGH',
      estimatedImpactUsd: 25,
    });

    const excessiveTax = crossCheckInvoiceAgainstContracts(
      {
        vendorName: 'Proveedor Fiscal',
        totalAmount: 500,
        taxAmount: 650,
      },
      [],
    );

    expect(excessiveTax.findings).toHaveLength(1);
    expect(excessiveTax.findings[0]).toMatchObject({
      category: 'TAX_MISMATCH',
      severity: 'HIGH',
      estimatedImpactUsd: 150,
    });
  });
});

describe('mergeAuditFindings', () => {
  it('reemplaza sobrecobro/impuesto del LLM por el deterministico y escala riskLevel y riskScore', () => {
    const llmAudit: ParsedAuditResponse = {
      riskScore: 45,
      riskLevel: 'MEDIUM',
      summary: 'Auditoría base del LLM.',
      findings: [
        {
          category: 'CONTRACT_OVERCHARGE',
          severity: 'MEDIUM',
          title: 'Posible exceso aproximado',
          explanation: 'El LLM estimó un exceso sin cifra exacta.',
          estimatedImpactUsd: 300,
          relatedContractId: 'contract-ch-2026',
        },
        {
          category: 'CONTRACT_OVERCHARGE',
          severity: 'LOW',
          title: 'Exceso sin contrato vinculado',
          explanation: 'Debe deduplicarse al haber sobrecobro deterministico.',
        },
        {
          category: 'AUTO_RENEWAL',
          severity: 'MEDIUM',
          title: 'Renovación automática detectada',
          explanation: 'Renovación automática a 60 días.',
        },
      ],
      usedFallback: false,
    };

    const crossCheck = crossCheckInvoiceAgainstContracts(
      {
        id: 'inv-1',
        vendorName: 'CloudHosting LATAM',
        totalAmount: 1550,
      },
      [
        {
          id: 'contract-ch-2026',
          status: 'APPROVED',
          vendorName: 'CloudHosting LATAM S.A.',
          contractMonthlyCap: 1200,
        },
      ],
    );

    const merged = mergeAuditFindings(llmAudit, crossCheck.findings);

    expect(merged.riskLevel).toBe('CRITICAL');
    expect(merged.riskScore).toBeGreaterThanOrEqual(90);
    expect(merged.findings).toHaveLength(2);
    expect(merged.findings[0]?.category).toBe('CONTRACT_OVERCHARGE');
    expect(merged.findings[0]?.estimatedImpactUsd).toBe(350);
    expect(merged.findings[1]?.category).toBe('AUTO_RENEWAL');
  });

  it('escala piso minimo HIGH >= 70 y MEDIUM >= 40 sin degradar severidad existente', () => {
    const lowLlm: ParsedAuditResponse = {
      riskScore: 15,
      riskLevel: 'LOW',
      summary: 'Sin anomalías iniciales.',
      findings: [],
      usedFallback: false,
    };

    const withHigh = mergeAuditFindings(lowLlm, [
      {
        category: 'TAX_MISMATCH',
        severity: 'HIGH',
        title: 'Impuesto inconsistente',
        explanation: 'Impuesto mayor al total.',
      },
    ]);
    expect(withHigh.riskLevel).toBe('HIGH');
    expect(withHigh.riskScore).toBe(70);

    const withMedium = mergeAuditFindings(lowLlm, [
      {
        category: 'MISSING_DATA',
        severity: 'MEDIUM',
        title: 'Falta fecha de vencimiento',
        explanation: 'No se encontró fecha de pago.',
      },
    ]);
    expect(withMedium.riskLevel).toBe('MEDIUM');
    expect(withMedium.riskScore).toBe(40);
  });
});
