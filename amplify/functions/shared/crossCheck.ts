import { normalizeCurrencyCode, riskLevelFromScore } from './bedrockParser';
import type { NormalizedAuditFinding, ParsedAuditResponse, RiskLevel } from './bedrockParser';
import { areVendorsEquivalent } from './vendorNormalizer';

/**
 * Tolerancia maxima en USD para redondeos menores entre factura y contrato.
 */
export const OVERCHARGE_TOLERANCE_USD = 0.01;

/**
 * Umbral absoluto de sobrecobro en USD para escalar severidad a CRITICAL.
 */
export const CRITICAL_OVERCHARGE_USD = 100;

/**
 * Umbral porcentual de sobrecobro para escalar severidad a CRITICAL.
 */
export const CRITICAL_OVERCHARGE_PERCENT = 10;

const EXCLUDED_CONTRACT_STATUSES = new Set(['REJECTED', 'FAILED', 'FLAGGED_DUPLICATE']);

const CONTRACT_STATUS_PRIORITY: Readonly<Record<string, number>> = {
  APPROVED: 3,
  PENDING_APPROVAL: 2,
};

const SEVERITY_RANK: Readonly<Record<RiskLevel, number>> = {
  LOW: 1,
  MEDIUM: 2,
  HIGH: 3,
  CRITICAL: 4,
};

const SCORE_FLOOR_BY_LEVEL: Readonly<Record<RiskLevel, number>> = {
  LOW: 0,
  MEDIUM: 40,
  HIGH: 70,
  CRITICAL: 90,
};

/**
 * Datos de la factura requeridos para el cruce determinista contra contratos.
 */
export interface InvoiceCrossCheckInput {
  readonly id?: string;
  readonly title?: string | null;
  readonly invoiceNumber?: string | null;
  readonly vendorName?: string | null;
  readonly vendorNormalized?: string | null;
  readonly currency?: string | null;
  readonly totalAmount?: number | null;
  readonly taxAmount?: number | null;
}

/**
 * Contrato candidato recuperado desde DynamoDB/AppSync para evaluacion de tope mensual.
 */
export interface ContractCrossCheckCandidate {
  readonly id: string;
  readonly title?: string | null;
  readonly documentType?: string | null;
  readonly status?: string | null;
  readonly vendorName?: string | null;
  readonly vendorNormalized?: string | null;
  readonly currency?: string | null;
  readonly contractMonthlyCap?: number | null;
  readonly createdAt?: string | null;
  readonly updatedAt?: string | null;
}

/**
 * Resultado de seleccion del contrato aplicable para una factura.
 */
export interface ContractSelectionResult {
  readonly contract?: ContractCrossCheckCandidate;
  readonly currencyMismatch: boolean;
}

/**
 * Resultado completo del cruce determinista de factura contra cartera contractual.
 */
export interface CrossCheckResult {
  readonly matchedContract?: ContractCrossCheckCandidate;
  readonly currencyMismatch: boolean;
  readonly overchargeAmountUsd?: number;
  readonly overchargePercent?: number;
  readonly findings: readonly NormalizedAuditFinding[];
}

function roundToTwoDecimals(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function formatMoney(amount: number, currency: string): string {
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
  return currency === 'USD' ? `$${formatted} USD` : `${formatted} ${currency}`;
}

function pickVendorIdentifier(
  vendorNormalized: string | null | undefined,
  vendorName: string | null | undefined,
): string | undefined {
  const normalized = vendorNormalized?.trim();
  if (normalized) {
    return normalized;
  }
  const raw = vendorName?.trim();
  return raw || undefined;
}

function resolveCurrency(rawCurrency: string | null | undefined): string {
  return normalizeCurrencyCode(rawCurrency) ?? 'USD';
}

function getStatusPriority(status: string | null | undefined): number {
  if (!status) {
    return 1;
  }
  return CONTRACT_STATUS_PRIORITY[status.trim().toUpperCase()] ?? 1;
}

function parseTimestampMs(candidate: ContractCrossCheckCandidate): number {
  const raw = candidate.updatedAt?.trim() || candidate.createdAt?.trim() || '';
  if (!raw) {
    return Number.NEGATIVE_INFINITY;
  }
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : Number.NEGATIVE_INFINITY;
}

function isEligibleContractCandidate(
  invoice: InvoiceCrossCheckInput,
  candidate: ContractCrossCheckCandidate,
): boolean {
  if (!candidate.id || candidate.id.trim().length === 0) {
    return false;
  }
  if (invoice.id && candidate.id === invoice.id) {
    return false;
  }
  if (
    candidate.documentType !== undefined &&
    candidate.documentType !== null &&
    candidate.documentType !== 'CONTRACT'
  ) {
    return false;
  }
  const normalizedStatus = candidate.status?.trim().toUpperCase();
  if (normalizedStatus && EXCLUDED_CONTRACT_STATUSES.has(normalizedStatus)) {
    return false;
  }
  if (
    typeof candidate.contractMonthlyCap !== 'number' ||
    !Number.isFinite(candidate.contractMonthlyCap) ||
    candidate.contractMonthlyCap <= 0
  ) {
    return false;
  }

  return areVendorsEquivalent(
    pickVendorIdentifier(invoice.vendorNormalized, invoice.vendorName),
    pickVendorIdentifier(candidate.vendorNormalized, candidate.vendorName),
  );
}

/**
 * Selecciona el contrato vigente mas estricto y prioritario para validar una factura.
 */
export function selectApplicableContract(
  invoice: InvoiceCrossCheckInput,
  contracts: readonly ContractCrossCheckCandidate[],
): ContractSelectionResult {
  const eligibleByVendorAndStatus = contracts.filter((candidate) =>
    isEligibleContractCandidate(invoice, candidate),
  );

  if (eligibleByVendorAndStatus.length === 0) {
    return { contract: undefined, currencyMismatch: false };
  }

  const invoiceCurrency = resolveCurrency(invoice.currency);
  const matchingCurrency = eligibleByVendorAndStatus.filter(
    (candidate) => resolveCurrency(candidate.currency) === invoiceCurrency,
  );

  if (matchingCurrency.length === 0) {
    return { contract: undefined, currencyMismatch: true };
  }

  const sorted = [...matchingCurrency].sort((a, b) => {
    const priorityDiff = getStatusPriority(b.status) - getStatusPriority(a.status);
    if (priorityDiff !== 0) {
      return priorityDiff;
    }

    const tsA = parseTimestampMs(a);
    const tsB = parseTimestampMs(b);
    if (tsA !== tsB) {
      return tsB > tsA ? 1 : -1;
    }

    const capA = a.contractMonthlyCap ?? Number.POSITIVE_INFINITY;
    const capB = b.contractMonthlyCap ?? Number.POSITIVE_INFINITY;
    if (capA !== capB) {
      return capA - capB;
    }

    return a.id.localeCompare(b.id);
  });

  return {
    contract: sorted[0],
    currencyMismatch: false,
  };
}

/**
 * Ejecuta validaciones aritmeticas deterministas de impuestos y sobrecobro contractual sobre una factura.
 */
export function crossCheckInvoiceAgainstContracts(
  invoice: InvoiceCrossCheckInput,
  contracts: readonly ContractCrossCheckCandidate[],
): CrossCheckResult {
  const findings: NormalizedAuditFinding[] = [];
  const invoiceCurrency = resolveCurrency(invoice.currency);
  const totalAmount =
    typeof invoice.totalAmount === 'number' && Number.isFinite(invoice.totalAmount)
      ? invoice.totalAmount
      : undefined;
  const taxAmount =
    typeof invoice.taxAmount === 'number' && Number.isFinite(invoice.taxAmount)
      ? invoice.taxAmount
      : undefined;

  if (taxAmount !== undefined) {
    if (taxAmount < 0) {
      findings.push({
        category: 'TAX_MISMATCH',
        severity: 'HIGH',
        title: 'Impuesto negativo detectado en la factura',
        explanation: `El monto de impuestos declarado (${formatMoney(taxAmount, invoiceCurrency)}) es negativo, lo que indica una anomalía fiscal que requiere revisión antes de aprobar el pago.`,
        evidenceQuote: `Impuestos reportados: ${formatMoney(taxAmount, invoiceCurrency)}`,
        estimatedImpactUsd: roundToTwoDecimals(Math.abs(taxAmount)),
        recommendedAction:
          'Solicitar aclaración y refacturación al proveedor para corregir el desglose de impuestos.',
      });
    } else if (totalAmount !== undefined && totalAmount >= 0 && taxAmount > totalAmount) {
      findings.push({
        category: 'TAX_MISMATCH',
        severity: 'HIGH',
        title: 'Impuesto superior al monto total facturado',
        explanation: `El monto de impuestos (${formatMoney(taxAmount, invoiceCurrency)}) supera el importe total de la factura (${formatMoney(totalAmount, invoiceCurrency)}), evidenciando una inconsistencia aritmética.`,
        evidenceQuote: `Impuestos: ${formatMoney(taxAmount, invoiceCurrency)} | Total: ${formatMoney(totalAmount, invoiceCurrency)}`,
        estimatedImpactUsd: roundToTwoDecimals(taxAmount - totalAmount),
        recommendedAction:
          'Detener la autorización de pago y validar el comprobante fiscal con el área contable y el proveedor.',
      });
    }
  }

  const selection = selectApplicableContract(invoice, contracts);
  const selectedContract = selection.contract;
  let overchargeAmountUsd: number | undefined;
  let overchargePercent: number | undefined;

  if (
    selectedContract !== undefined &&
    totalAmount !== undefined &&
    typeof selectedContract.contractMonthlyCap === 'number' &&
    Number.isFinite(selectedContract.contractMonthlyCap) &&
    selectedContract.contractMonthlyCap > 0
  ) {
    const cap = selectedContract.contractMonthlyCap;
    const candidateOvercharge = roundToTwoDecimals(totalAmount - cap);

    if (candidateOvercharge > OVERCHARGE_TOLERANCE_USD) {
      overchargeAmountUsd = candidateOvercharge;
      overchargePercent = roundToTwoDecimals((candidateOvercharge / cap) * 100);
      const severity: RiskLevel =
        overchargeAmountUsd >= CRITICAL_OVERCHARGE_USD ||
        overchargePercent >= CRITICAL_OVERCHARGE_PERCENT
          ? 'CRITICAL'
          : 'HIGH';

      const contractLabel = selectedContract.title?.trim() || selectedContract.id;
      const invoiceLabel =
        invoice.invoiceNumber?.trim() || invoice.title?.trim() || 'la factura analizada';

      findings.push({
        category: 'CONTRACT_OVERCHARGE',
        severity,
        title: `Sobrecobro contractual detectado (+${formatMoney(overchargeAmountUsd, invoiceCurrency)} / +${overchargePercent.toFixed(2)}%)`,
        explanation: `La factura ${invoiceLabel} por ${formatMoney(totalAmount, invoiceCurrency)} excede el tope mensual pactado de ${formatMoney(cap, invoiceCurrency)} en el contrato "${contractLabel}" por +${formatMoney(overchargeAmountUsd, invoiceCurrency)} (+${overchargePercent.toFixed(2)}%).`,
        evidenceQuote: `Facturado: ${formatMoney(totalAmount, invoiceCurrency)} | Tope contractual: ${formatMoney(cap, invoiceCurrency)} | Excedente: +${formatMoney(overchargeAmountUsd, invoiceCurrency)} (+${overchargePercent.toFixed(2)}%)`,
        estimatedImpactUsd: overchargeAmountUsd,
        relatedContractId: selectedContract.id,
        recommendedAction:
          'Retener el pago y escalar a Dirección de Finanzas para exigir nota de crédito o ajuste al tope mensual contratado.',
      });
    }
  }

  return {
    ...(selectedContract !== undefined ? { matchedContract: selectedContract } : {}),
    currencyMismatch: selection.currencyMismatch,
    ...(overchargeAmountUsd !== undefined ? { overchargeAmountUsd } : {}),
    ...(overchargePercent !== undefined ? { overchargePercent } : {}),
    findings,
  };
}

/**
 * Fusiona los hallazgos deterministicos con los del LLM evitando duplicados y escalando el nivel de riesgo resultante.
 */
export function mergeAuditFindings(
  llmAudit: ParsedAuditResponse,
  deterministicFindings: readonly NormalizedAuditFinding[],
): ParsedAuditResponse {
  const detOvercharges = deterministicFindings.filter(
    (finding) => finding.category === 'CONTRACT_OVERCHARGE',
  );
  const detOverchargeContractIds = new Set(
    detOvercharges
      .map((finding) => finding.relatedContractId)
      .filter((id): id is string => typeof id === 'string' && id.length > 0),
  );
  const hasDetOverchargeWithoutContract = detOvercharges.some(
    (finding) => !finding.relatedContractId,
  );

  const detTaxMismatches = deterministicFindings.filter(
    (finding) => finding.category === 'TAX_MISMATCH',
  );
  const detTaxContractIds = new Set(
    detTaxMismatches
      .map((finding) => finding.relatedContractId)
      .filter((id): id is string => typeof id === 'string' && id.length > 0),
  );
  const hasDetTaxWithoutContract = detTaxMismatches.some((finding) => !finding.relatedContractId);

  const filteredLlmFindings = llmAudit.findings.filter((finding) => {
    if (finding.category === 'CONTRACT_OVERCHARGE' && detOvercharges.length > 0) {
      if (
        hasDetOverchargeWithoutContract ||
        !finding.relatedContractId ||
        detOverchargeContractIds.has(finding.relatedContractId)
      ) {
        return false;
      }
    }

    if (finding.category === 'TAX_MISMATCH' && detTaxMismatches.length > 0) {
      if (
        hasDetTaxWithoutContract ||
        !finding.relatedContractId ||
        detTaxContractIds.has(finding.relatedContractId)
      ) {
        return false;
      }
    }

    return true;
  });

  const mergedFindings: readonly NormalizedAuditFinding[] = [
    ...deterministicFindings,
    ...filteredLlmFindings,
  ];

  let highestLevel: RiskLevel = llmAudit.riskLevel;
  const impliedLevel = riskLevelFromScore(llmAudit.riskScore);
  if (SEVERITY_RANK[impliedLevel] > SEVERITY_RANK[highestLevel]) {
    highestLevel = impliedLevel;
  }

  for (const finding of mergedFindings) {
    if (SEVERITY_RANK[finding.severity] > SEVERITY_RANK[highestLevel]) {
      highestLevel = finding.severity;
    }
  }

  const baseScore = Math.min(100, Math.max(0, Math.round(llmAudit.riskScore)));
  const floorScore = mergedFindings.length > 0 ? SCORE_FLOOR_BY_LEVEL[highestLevel] : 0;
  const finalScore = Math.min(100, Math.max(baseScore, floorScore));

  return {
    ...llmAudit,
    riskLevel: highestLevel,
    riskScore: finalScore,
    findings: mergedFindings,
  };
}
