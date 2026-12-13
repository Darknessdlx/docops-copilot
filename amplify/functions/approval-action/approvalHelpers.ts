import type { AppSyncIdentity, AppSyncIdentityCognito } from 'aws-lambda';
import { normalizeCurrencyCode } from '../shared/bedrockParser';

export const MAX_SNS_SUBJECT_CHARS = 100;

const FINANCE_APPROVER_GROUP = 'FINANCE_APPROVER';
const PROCESSING_STATUSES = new Set([
  'UPLOADED',
  'HASH_CHECKING',
  'EXTRACTING_OCR',
  'AUDITING_AI',
]);
const FINALIZED_STATUSES = new Set(['APPROVED', 'REJECTED']);

/**
 * Decisiones de aprobacion admitidas por decideDocumentApproval.
 */
export type ApprovalDecisionValue = 'APPROVED' | 'REJECTED';

/**
 * Resultado de validacion de identidad RBAC de Cognito para aprobaciones financieras.
 */
export interface ApproverIdentityResult {
  readonly authorized: boolean;
  readonly email: string;
  readonly username: string;
}

/**
 * Resultado de validar si una transicion de estado documental es valida para una decision.
 */
export interface ApprovalTransitionResult {
  readonly allowed: boolean;
  readonly reason?: string;
}

/**
 * Datos requeridos para construir la notificacion ejecutiva en Amazon SNS tras decidir un documento.
 */
export interface ApprovalNotificationInput {
  readonly documentId: string;
  readonly title: string;
  readonly fileName: string;
  readonly vendorName?: string | null;
  readonly currency?: string | null;
  readonly totalAmount?: number | null;
  readonly decision: ApprovalDecisionValue;
  readonly reviewedByEmail: string;
  readonly reviewComment: string;
  readonly reviewedAt: string;
}

/**
 * Carga util lista para publicarse en Amazon SNS (Subject <= 100 caracteres y Message en espanol).
 */
export interface SnsNotificationPayload {
  readonly subject: string;
  readonly message: string;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isCognitoIdentity(identity: AppSyncIdentity): identity is AppSyncIdentityCognito {
  return (
    typeof identity === 'object' &&
    identity !== null &&
    'groups' in identity &&
    'username' in identity
  );
}

function extractEmailFromClaims(claims: unknown): string {
  if (!isPlainRecord(claims)) {
    return '';
  }

  const rawEmail = claims.email;
  return typeof rawEmail === 'string' ? rawEmail.trim() : '';
}

function truncateText(text: string, maxChars: number): string {
  if (typeof text !== 'string' || !Number.isFinite(maxChars)) {
    return '';
  }

  const limit = Math.floor(maxChars);
  if (limit <= 0) {
    return '';
  }

  if (text.length <= limit) {
    return text;
  }

  if (limit <= 3) {
    return text.slice(0, limit);
  }

  return `${text.slice(0, limit - 3)}...`;
}

function buildSnsSubject(rawSubject: string): string {
  const singleLine = rawSubject
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const truncated = truncateText(singleLine, MAX_SNS_SUBJECT_CHARS);
  return truncated.length > 0 ? truncated : '[DocOps] Decision Documental';
}

function formatMoneyAmount(amount: number, currency: string): string {
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
  return currency === 'USD' ? `$${formatted} USD` : `${formatted} ${currency}`;
}

/**
 * Valida la identidad Cognito de AppSync y verifica pertenencia al grupo FINANCE_APPROVER.
 */
export function extractApproverIdentity(identity: AppSyncIdentity): ApproverIdentityResult {
  if (!isCognitoIdentity(identity)) {
    return {
      authorized: false,
      email: '',
      username: '',
    };
  }

  const username = typeof identity.username === 'string' ? identity.username.trim() : '';
  const email = extractEmailFromClaims(identity.claims) || username;
  const groups = Array.isArray(identity.groups) ? identity.groups : [];
  const authorized = groups.some(
    (group) => typeof group === 'string' && group.trim() === FINANCE_APPROVER_GROUP,
  );

  return {
    authorized,
    email,
    username,
  };
}

/**
 * Valida si el estado actual del documento permite registrar una decision APPROVED o REJECTED.
 */
export function validateApprovalTransition(
  currentStatus: string | null | undefined,
  decision: ApprovalDecisionValue,
): ApprovalTransitionResult {
  const normalizedStatus =
    typeof currentStatus === 'string' ? currentStatus.trim().toUpperCase() : '';

  if (!normalizedStatus) {
    return {
      allowed: false,
      reason: 'El documento no tiene un estado valido para aprobar o rechazar.',
    };
  }

  if (normalizedStatus === 'PENDING_APPROVAL' || normalizedStatus === 'FLAGGED_DUPLICATE') {
    return { allowed: true };
  }

  if (normalizedStatus === 'FAILED') {
    if (decision === 'REJECTED') {
      return { allowed: true };
    }
    return {
      allowed: false,
      reason:
        'No se puede aprobar un documento en estado FAILED; solo se permite rechazarlo.',
    };
  }

  if (PROCESSING_STATUSES.has(normalizedStatus)) {
    return {
      allowed: false,
      reason: `El documento aun se encuentra en procesamiento (${normalizedStatus}); espera a que concluya la auditoria antes de decidir.`,
    };
  }

  if (FINALIZED_STATUSES.has(normalizedStatus)) {
    const decisionText = normalizedStatus === 'APPROVED' ? 'aprobado' : 'rechazado';
    return {
      allowed: false,
      reason: `El documento ya fue ${decisionText} (${normalizedStatus}) y no admite una nueva decision.`,
    };
  }

  return {
    allowed: false,
    reason: `Estado documental no valido para decision de aprobacion: ${normalizedStatus}.`,
  };
}

/**
 * Construye Subject (<= 100 caracteres) y Message ejecutivo en espanol sin emojis para Amazon SNS.
 */
export function buildApprovalNotificationPayload(
  input: ApprovalNotificationInput,
): SnsNotificationPayload {
  const docId = input.documentId.trim();
  const fileNameDisplay = input.fileName.trim() || 'No especificado';
  const docTitle = input.title.trim() || input.fileName.trim() || docId || 'Documento sin titulo';
  const decisionLabel = input.decision === 'APPROVED' ? 'APROBADO' : 'RECHAZADO';
  const vendorDisplay = input.vendorName?.trim() || 'Proveedor no identificado';
  const currency = normalizeCurrencyCode(input.currency) ?? 'USD';
  const amountDisplay =
    typeof input.totalAmount === 'number' && Number.isFinite(input.totalAmount)
      ? formatMoneyAmount(input.totalAmount, currency)
      : 'No especificado';
  const reviewerDisplay = input.reviewedByEmail.trim() || 'No especificado';
  const reviewedAtDisplay = input.reviewedAt.trim() || 'No especificado';
  const commentDisplay = input.reviewComment.trim() || 'Sin comentario';

  const subject = buildSnsSubject(`[DocOps] Documento ${decisionLabel}: ${docTitle}`);

  const message = [
    `NOTIFICACION FINOPS - DOCUMENTO ${decisionLabel}`,
    '',
    `ID documento: ${docId}`,
    `Titulo: ${docTitle}`,
    `Archivo: ${fileNameDisplay}`,
    `Proveedor: ${vendorDisplay}`,
    `Monto / Divisa: ${amountDisplay}`,
    `Decision: ${decisionLabel}`,
    `Revisado por: ${reviewerDisplay}`,
    `Fecha de decision (ISO): ${reviewedAtDisplay}`,
    `Comentario de revision: ${commentDisplay}`,
  ].join('\n');

  return {
    subject,
    message,
  };
}
