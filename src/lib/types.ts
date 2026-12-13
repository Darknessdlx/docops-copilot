export type DocOpsRole = 'FINANCE_APPROVER' | 'OPERATOR';

export type DocOpsActiveView = 'audit' | 'copilot' | 'telemetry';

export type DocOpsDocumentType = 'INVOICE' | 'CONTRACT';

export type DocOpsDocumentStatus =
  | 'UPLOADED'
  | 'HASH_CHECKING'
  | 'EXTRACTING_OCR'
  | 'AUDITING_AI'
  | 'PENDING_APPROVAL'
  | 'APPROVED'
  | 'REJECTED'
  | 'FLAGGED_DUPLICATE'
  | 'FAILED';

export type DocOpsRiskLevel = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export type DocOpsFindingCategory =
  | 'DUPLICATE_INVOICE'
  | 'CONTRACT_OVERCHARGE'
  | 'RISKY_CLAUSE'
  | 'AUTO_RENEWAL'
  | 'TAX_MISMATCH'
  | 'MISSING_DATA';

export interface DocOpsDocument {
  readonly id: string;
  readonly title: string;
  readonly fileName: string;
  readonly s3Key: string;
  readonly mimeType: string;
  readonly documentType?: DocOpsDocumentType | null;
  readonly status?: DocOpsDocumentStatus | null;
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
  readonly riskLevel?: DocOpsRiskLevel | null;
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

export interface DocOpsAuditFinding {
  readonly id: string;
  readonly documentId: string;
  readonly category?: DocOpsFindingCategory | null;
  readonly severity?: DocOpsRiskLevel | null;
  readonly title: string;
  readonly explanation: string;
  readonly evidenceQuote?: string | null;
  readonly estimatedImpactUsd?: number | null;
  readonly relatedContractId?: string | null;
  readonly recommendedAction?: string | null;
  readonly createdAt?: string | null;
  readonly updatedAt?: string | null;
}

export interface DocOpsTelemetryMetric {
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

export interface RoleExtractionResult {
  readonly role: DocOpsRole;
  readonly groups: readonly string[];
}

const FINANCE_APPROVER_GROUP = 'FINANCE_APPROVER';

/**
 * Extrae y normaliza grupos Cognito de forma segura desde `unknown`, resolviendo el rol RBAC efectivo del usuario.
 */
export function extractUserRoleFromGroups(rawGroups: unknown): RoleExtractionResult {
  if (!Array.isArray(rawGroups)) {
    return {
      role: 'OPERATOR',
      groups: [],
    };
  }

  const normalizedGroups: string[] = [];
  const seen = new Set<string>();

  for (const item of rawGroups) {
    if (typeof item !== 'string') {
      continue;
    }

    const trimmed = item.trim();
    if (trimmed.length === 0 || seen.has(trimmed)) {
      continue;
    }

    seen.add(trimmed);
    normalizedGroups.push(trimmed);
  }

  return {
    role: seen.has(FINANCE_APPROVER_GROUP) ? 'FINANCE_APPROVER' : 'OPERATOR',
    groups: normalizedGroups,
  };
}
