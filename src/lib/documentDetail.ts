import type {
  DocOpsAuditFinding,
  DocOpsDocument,
  DocOpsDocumentStatus,
  DocOpsFindingCategory,
  DocOpsRole,
} from './types';

export const MAX_APPROVAL_COMMENT_CHARS = 1000;

export interface OverchargeComparison {
  readonly contractDocumentId: string;
  readonly contractTitle: string;
  readonly contractCapUsd: number;
  readonly invoiceTotalUsd: number;
  readonly differenceUsd: number;
  readonly differencePercent: number;
  readonly currency: string;
}

export interface AuditEventView {
  readonly id: string;
  readonly action: string;
  readonly actorEmail: string;
  readonly actorRole: string;
  readonly details?: string | null;
  readonly createdAt?: string | null;
}

export type ApprovalPanelState =
  | {
      readonly kind: 'locked_rbac';
      readonly allowApprove: false;
      readonly allowReject: false;
      readonly reason: string;
    }
  | {
      readonly kind: 'not_allowed';
      readonly allowApprove: false;
      readonly allowReject: false;
      readonly reason: string;
    }
  | {
      readonly kind: 'ready';
      readonly allowApprove: boolean;
      readonly allowReject: boolean;
      readonly helperText?: string;
    };

export type ApprovalCommentValidationResult =
  | { readonly ok: true; readonly comment: string }
  | { readonly ok: false; readonly reason: string };

const AUDIT_ACTION_LABELS: Readonly<Record<string, string>> = {
  DOCUMENT_UPLOADED: 'Documento subido',
  DUPLICATE_DETECTED: 'Duplicado detectado por SHA-256',
  AI_AUDIT_COMPLETED: 'Auditoría IA completada',
  DOCUMENT_APPROVED: 'Documento aprobado',
  DOCUMENT_REJECTED: 'Documento rechazado',
  PIPELINE_FAILED: 'Error en pipeline de auditoría',
};

const ACTOR_ROLE_LABELS: Readonly<Record<string, string>> = {
  FINANCE_APPROVER: 'Director de Finanzas',
  OPERATOR: 'Operador',
  SYSTEM_PIPELINE: 'Pipeline AWS',
  SYSTEM: 'Sistema DocOps',
};

const FINDING_CATEGORY_LABELS: Readonly<Record<DocOpsFindingCategory, string>> = {
  DUPLICATE_INVOICE: 'Factura duplicada',
  CONTRACT_OVERCHARGE: 'Sobrecobro contractual',
  RISKY_CLAUSE: 'Cláusula riesgosa',
  AUTO_RENEWAL: 'Renovación automática',
  TAX_MISMATCH: 'Inconsistencia fiscal',
  MISSING_DATA: 'Datos faltantes',
};

const PROCESSING_STATUSES = new Set([
  'UPLOADED',
  'HASH_CHECKING',
  'EXTRACTING_OCR',
  'AUDITING_AI',
]);

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function roundToTwoDecimals(value: number): number {
  const rounded = Math.round((value + Number.EPSILON) * 100) / 100;
  return Object.is(rounded, -0) || rounded === 0 ? 0 : rounded;
}

function readOptionalFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function readPositiveFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

function readOptionalNonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function parseTimestampMs(iso: string | null | undefined): number {
  const trimmed = readOptionalNonEmptyString(iso);
  if (!trimmed) {
    return Number.POSITIVE_INFINITY;
  }
  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) ? parsed : Number.POSITIVE_INFINITY;
}

/**
 * Parsea `Document.extractedJson` aceptando JSON serializado o un objeto plano sin lanzar errores.
 */
export function parseExtractedJson(raw: unknown): Record<string, unknown> | null {
  if (raw === null || raw === undefined) {
    return null;
  }

  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) {
      return null;
    }

    try {
      const parsed: unknown = JSON.parse(trimmed);
      return isPlainRecord(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }

  return isPlainRecord(raw) ? raw : null;
}

/**
 * Construye la comparativa Contrato Pactado vs. Factura Cobrada cuando existe un hallazgo `CONTRACT_OVERCHARGE`.
 */
export function buildOverchargeComparison(
  invoice: DocOpsDocument,
  findings: readonly DocOpsAuditFinding[],
  documents: readonly DocOpsDocument[],
): OverchargeComparison | null {
  const invoiceFindings = findings.filter(
    (finding) => finding.documentId === invoice.id && finding.category === 'CONTRACT_OVERCHARGE',
  );
  if (invoiceFindings.length === 0) {
    return null;
  }

  const primaryFinding =
    invoiceFindings.find((finding) => readOptionalNonEmptyString(finding.relatedContractId) !== null) ??
    invoiceFindings[0];
  if (!primaryFinding) {
    return null;
  }

  const extracted = parseExtractedJson(invoice.extractedJson);
  const crossCheck = extracted && isPlainRecord(extracted.crossCheck) ? extracted.crossCheck : null;
  const extractedMetadata =
    extracted && isPlainRecord(extracted.metadata) ? extracted.metadata : null;

  const contractDocumentId =
    readOptionalNonEmptyString(primaryFinding.relatedContractId) ??
    readOptionalNonEmptyString(crossCheck?.matchedContractId);
  if (!contractDocumentId) {
    return null;
  }

  const contractDoc = documents.find(
    (doc) => doc.id === contractDocumentId && doc.id !== invoice.id,
  );
  if (!contractDoc) {
    return null;
  }

  const contractCapUsd = readPositiveFiniteNumber(contractDoc.contractMonthlyCap);
  if (contractCapUsd === null) {
    return null;
  }

  const fallbackDiff =
    readPositiveFiniteNumber(crossCheck?.overchargeAmountUsd) ??
    readPositiveFiniteNumber(primaryFinding.estimatedImpactUsd);

  const rawInvoiceTotal =
    readPositiveFiniteNumber(invoice.totalAmount) ??
    readPositiveFiniteNumber(extractedMetadata?.totalAmount);

  const invoiceTotalUsd =
    rawInvoiceTotal ?? (fallbackDiff !== null ? roundToTwoDecimals(contractCapUsd + fallbackDiff) : null);

  if (invoiceTotalUsd === null) {
    return null;
  }

  const computedDiff = roundToTwoDecimals(invoiceTotalUsd - contractCapUsd);
  const differenceUsd =
    computedDiff > 0
      ? computedDiff
      : fallbackDiff !== null
        ? roundToTwoDecimals(fallbackDiff)
        : computedDiff;

  const fallbackPercent = readOptionalFiniteNumber(crossCheck?.overchargePercent);
  const differencePercent =
    differenceUsd > 0 || fallbackPercent === null
      ? roundToTwoDecimals((differenceUsd / contractCapUsd) * 100)
      : roundToTwoDecimals(fallbackPercent);

  const currency =
    readOptionalNonEmptyString(invoice.currency)?.toUpperCase() ??
    readOptionalNonEmptyString(contractDoc.currency)?.toUpperCase() ??
    'USD';

  const contractTitle =
    readOptionalNonEmptyString(contractDoc.title) ??
    readOptionalNonEmptyString(contractDoc.fileName) ??
    contractDoc.id;

  return {
    contractDocumentId: contractDoc.id,
    contractTitle,
    contractCapUsd: roundToTwoDecimals(contractCapUsd),
    invoiceTotalUsd: roundToTwoDecimals(invoiceTotalUsd),
    differenceUsd,
    differencePercent,
    currency,
  };
}

/**
 * Ordena los eventos de bitácora en orden cronológico ascendente sin mutar el arreglo original.
 */
export function sortAuditEventsChronologically(
  events: readonly AuditEventView[],
): AuditEventView[] {
  return [...events].sort((a, b) => {
    const timeA = parseTimestampMs(a.createdAt);
    const timeB = parseTimestampMs(b.createdAt);

    if (timeA !== timeB) {
      return timeA < timeB ? -1 : 1;
    }

    return a.id.localeCompare(b.id);
  });
}

/**
 * Traduce acciones técnicas de `AuditEvent` al español ejecutivo.
 */
export function getAuditActionLabel(action: string | null | undefined): string {
  const trimmed = readOptionalNonEmptyString(action);
  if (!trimmed) {
    return 'Evento de auditoría';
  }
  const normalized = trimmed.toUpperCase();
  return AUDIT_ACTION_LABELS[normalized] ?? trimmed;
}

/**
 * Traduce el rol del actor de un evento o sesión al español visible en bitácora.
 */
export function getActorRoleLabel(role: string | null | undefined): string {
  const trimmed = readOptionalNonEmptyString(role);
  if (!trimmed) {
    return 'Sistema';
  }
  const normalized = trimmed.toUpperCase();
  return ACTOR_ROLE_LABELS[normalized] ?? trimmed;
}

/**
 * Traduce la categoría técnica de `AuditFinding` al español ejecutivo.
 */
export function getFindingCategoryLabel(
  category: DocOpsFindingCategory | string | null | undefined,
): string {
  const trimmed = readOptionalNonEmptyString(category);
  if (!trimmed) {
    return 'Observación general';
  }
  const normalized = trimmed.toUpperCase();
  if (Object.prototype.hasOwnProperty.call(FINDING_CATEGORY_LABELS, normalized)) {
    return FINDING_CATEGORY_LABELS[normalized as DocOpsFindingCategory];
  }
  return trimmed;
}

/**
 * Evalúa el estado del panel de aprobación replicando exactamente las reglas RBAC y de transición del servidor.
 */
export function getApprovalPanelState(
  role: DocOpsRole,
  status: DocOpsDocumentStatus | string | null | undefined,
): ApprovalPanelState {
  if (role !== 'FINANCE_APPROVER') {
    return {
      kind: 'locked_rbac',
      allowApprove: false,
      allowReject: false,
      reason:
        'Tu sesión actual pertenece al grupo OPERATOR. Solo el grupo FINANCE_APPROVER en Amazon Cognito y AWS AppSync puede aprobar o rechazar documentos.',
    };
  }

  const normalized = typeof status === 'string' ? status.trim().toUpperCase() : '';

  if (normalized === 'PENDING_APPROVAL') {
    return {
      kind: 'ready',
      allowApprove: true,
      allowReject: true,
    };
  }

  if (normalized === 'FLAGGED_DUPLICATE') {
    return {
      kind: 'ready',
      allowApprove: true,
      allowReject: true,
      helperText:
        'Este documento fue marcado como duplicado por huella SHA-256. Verifica el original antes de aprobar o rechazar.',
    };
  }

  if (normalized === 'FAILED') {
    return {
      kind: 'ready',
      allowApprove: false,
      allowReject: true,
      helperText:
        'El procesamiento en pipeline falló para este documento; por regla del servidor solo está permitido rechazarlo.',
    };
  }

  if (PROCESSING_STATUSES.has(normalized)) {
    return {
      kind: 'not_allowed',
      allowApprove: false,
      allowReject: false,
      reason:
        'El documento aún está en procesamiento en el pipeline AWS. Espera a que finalice la auditoría para decidir.',
    };
  }

  if (normalized === 'APPROVED') {
    return {
      kind: 'not_allowed',
      allowApprove: false,
      allowReject: false,
      reason: 'Este documento ya fue aprobado y no admite una nueva decisión.',
    };
  }

  if (normalized === 'REJECTED') {
    return {
      kind: 'not_allowed',
      allowApprove: false,
      allowReject: false,
      reason: 'Este documento ya fue rechazado y no admite una nueva decisión.',
    };
  }

  return {
    kind: 'not_allowed',
    allowApprove: false,
    allowReject: false,
    reason: 'El estado actual del documento no permite registrar una decisión de aprobación.',
  };
}

/**
 * Valida que el comentario de aprobación/rechazo no esté vacío tras `trim()` y no exceda 1,000 caracteres.
 */
export function validateApprovalComment(comment: string): ApprovalCommentValidationResult {
  const trimmed = typeof comment === 'string' ? comment.trim() : '';
  if (trimmed.length === 0) {
    return {
      ok: false,
      reason: 'El comentario de revisión es obligatorio para registrar una decisión.',
    };
  }

  if (trimmed.length > MAX_APPROVAL_COMMENT_CHARS) {
    return {
      ok: false,
      reason: `El comentario de revisión no puede exceder ${MAX_APPROVAL_COMMENT_CHARS} caracteres.`,
    };
  }

  return {
    ok: true,
    comment: trimmed,
  };
}

/**
 * Traduce errores provenientes de AppSync, Cognito o la Lambda `approval-action` a mensajes claros en español.
 */
export function mapApprovalErrorToSpanish(message: string): string {
  const trimmed = typeof message === 'string' ? message.trim() : '';
  if (!trimmed) {
    return 'No se pudo registrar la decisión de aprobación. Inténtalo nuevamente.';
  }

  const lower = trimmed.toLowerCase();

  if (
    lower.includes('not authorized') ||
    lower.includes('unauthorized') ||
    lower.includes('accessdenied') ||
    lower.includes('acceso denegado') ||
    (lower.includes('finance_approver') && lower.includes('solo'))
  ) {
    return 'Acceso denegado: solo el grupo FINANCE_APPROVER en Amazon Cognito y AWS AppSync puede aprobar o rechazar documentos.';
  }

  if (
    lower.includes('token expired') ||
    lower.includes('no current user') ||
    lower.includes('unauthenticated') ||
    (lower.includes('session') && lower.includes('expired'))
  ) {
    return 'Tu sesión de Amazon Cognito expiró o no es válida. Vuelve a iniciar sesión e inténtalo de nuevo.';
  }

  if (
    lower.includes('network error') ||
    lower.includes('failed to fetch') ||
    lower.includes('timeout') ||
    lower.includes('econnrefused') ||
    lower.includes('service unavailable')
  ) {
    return 'Error de conexión con AWS AppSync al registrar la decisión. Verifica tu red e inténtalo nuevamente.';
  }

  if (lower.includes('no se encontro el documento') || lower.includes('not found')) {
    return 'No se encontró el documento en AWS AppSync. Actualiza la bandeja e inténtalo nuevamente.';
  }

  if (lower.includes('no se puede aprobar un documento en estado failed')) {
    return 'No se puede aprobar un documento en estado FAILED; solo se permite rechazarlo.';
  }

  if (lower.includes('aun se encuentra en procesamiento')) {
    return 'El documento aún se encuentra en procesamiento; espera a que concluya la auditoría antes de decidir.';
  }

  if (lower.includes('ya fue aprobado') || lower.includes('ya fue rechazado')) {
    return trimmed;
  }

  if (lower.includes('comentario') && lower.includes('obligatorio')) {
    return 'El comentario de aprobación o rechazo es obligatorio.';
  }

  if (
    /^(el|la|los|las|no|acceso|estado|error)\b/i.test(trimmed) &&
    !lower.includes('graphql') &&
    !lower.includes('exception')
  ) {
    return trimmed;
  }

  return `No se pudo completar la decisión en AWS AppSync: ${trimmed}`;
}
