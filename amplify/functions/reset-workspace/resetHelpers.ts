export const ALLOWED_RESET_GROUPS = ['OPERATOR', 'FINANCE_APPROVER'] as const;
export const S3_DOCUMENTS_PREFIX = 'documents/';
export const S3_DELETE_BATCH_SIZE = 1000;

export type ResetActorRole = 'FINANCE_APPROVER' | 'OPERATOR';

/**
 * Resultado de validar la identidad Cognito del actor que solicita reiniciar el entorno.
 */
export interface ResetActorIdentityResult {
  readonly authorized: boolean;
  readonly email: string;
  readonly username: string;
  readonly role: ResetActorRole;
}

/**
 * Resumen devuelto por la mutacion resetDemoWorkspace tras limpiar AppSync/DynamoDB y Amazon S3.
 */
export interface ResetWorkspaceSummary {
  readonly documentsDeleted: number;
  readonly findingsDeleted: number;
  readonly auditEventsDeleted: number;
  readonly copilotMessagesDeleted: number;
  readonly telemetryMetricsDeleted: number;
  readonly s3ObjectsDeleted: number;
  readonly resetByEmail: string;
  readonly resetAt: string;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function extractEmailFromClaims(claims: unknown): string {
  if (!isPlainRecord(claims)) {
    return '';
  }

  const rawEmail = claims.email;
  return typeof rawEmail === 'string' ? rawEmail.trim() : '';
}

function toNonNegativeInt(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 0;
  }
  return Math.floor(value);
}

/**
 * Valida la identidad Cognito de AppSync y autoriza a los grupos OPERATOR o FINANCE_APPROVER.
 */
export function extractResetActorIdentity(identity: unknown): ResetActorIdentityResult {
  if (!isPlainRecord(identity)) {
    return {
      authorized: false,
      email: '',
      username: '',
      role: 'OPERATOR',
    };
  }

  const rawUsername = identity.username;
  const username = typeof rawUsername === 'string' ? rawUsername.trim() : '';
  const email = extractEmailFromClaims(identity.claims) || username;
  const rawGroups = identity.groups;

  if (!Array.isArray(rawGroups) || !username) {
    return {
      authorized: false,
      email,
      username,
      role: 'OPERATOR',
    };
  }

  const normalizedGroups = new Set<string>();
  for (const group of rawGroups) {
    if (typeof group === 'string') {
      const trimmed = group.trim();
      if (trimmed.length > 0) {
        normalizedGroups.add(trimmed);
      }
    }
  }

  const isFinanceApprover = normalizedGroups.has('FINANCE_APPROVER');
  const isOperator = normalizedGroups.has('OPERATOR');
  const authorized = isFinanceApprover || isOperator;

  return {
    authorized,
    email,
    username,
    role: isFinanceApprover ? 'FINANCE_APPROVER' : 'OPERATOR',
  };
}

/**
 * Divide un arreglo de cadenas en lotes de tamano maximo configurable (por ejemplo 1000 para S3 DeleteObjects).
 */
export function chunkStrings(
  items: readonly string[],
  chunkSize: number = S3_DELETE_BATCH_SIZE,
): readonly (readonly string[])[] {
  if (items.length === 0) {
    return [];
  }

  const normalizedSize =
    Number.isFinite(chunkSize) && chunkSize >= 1 ? Math.floor(chunkSize) : S3_DELETE_BATCH_SIZE;
  const chunks: string[][] = [];

  for (let idx = 0; idx < items.length; idx += normalizedSize) {
    chunks.push(items.slice(idx, idx + normalizedSize));
  }

  return chunks;
}

/**
 * Verifica que la llave de S3 pertenezca exclusivamente al prefijo administrado `documents/`.
 */
export function isManagedDocumentKey(key: string): boolean {
  if (typeof key !== 'string') {
    return false;
  }
  return key.startsWith(S3_DOCUMENTS_PREFIX) && key.length > S3_DOCUMENTS_PREFIX.length;
}

/**
 * Construye el resumen estructurado del reinicio de entorno con conteos enteros no negativos.
 */
export function buildResetSummary(input: {
  readonly documentsDeleted: number;
  readonly findingsDeleted: number;
  readonly auditEventsDeleted: number;
  readonly copilotMessagesDeleted: number;
  readonly telemetryMetricsDeleted: number;
  readonly s3ObjectsDeleted: number;
  readonly resetByEmail: string;
  readonly resetAt?: string;
}): ResetWorkspaceSummary {
  const email = input.resetByEmail.trim() || 'evaluador@docops.local';
  const resetAt = input.resetAt?.trim() || new Date().toISOString();

  return {
    documentsDeleted: toNonNegativeInt(input.documentsDeleted),
    findingsDeleted: toNonNegativeInt(input.findingsDeleted),
    auditEventsDeleted: toNonNegativeInt(input.auditEventsDeleted),
    copilotMessagesDeleted: toNonNegativeInt(input.copilotMessagesDeleted),
    telemetryMetricsDeleted: toNonNegativeInt(input.telemetryMetricsDeleted),
    s3ObjectsDeleted: toNonNegativeInt(input.s3ObjectsDeleted),
    resetByEmail: email,
    resetAt,
  };
}
