export const MAX_COPILOT_QUESTION_CHARS = 2000;

export interface CopilotCitationItem {
  readonly documentId: string;
  readonly title: string;
  readonly excerpt: string;
}

export interface CopilotChatMessage {
  readonly id: string;
  readonly role: 'USER' | 'ASSISTANT';
  readonly content: string;
  readonly citations: readonly CopilotCitationItem[];
  readonly modelUsed?: string | null;
  readonly latencyMs?: number | null;
  readonly tokensUsed?: number | null;
  readonly inputTokens?: number | null;
  readonly outputTokens?: number | null;
  readonly createdAt?: string | null;
  readonly pending?: boolean;
}

export interface CopilotQuickPrompt {
  readonly id: string;
  readonly label: string;
  readonly question: string;
}

export type CopilotQuestionValidationResult =
  | { readonly ok: true; readonly value: string }
  | { readonly ok: false; readonly reason: string };

export const COPILOT_QUICK_PROMPTS: readonly CopilotQuickPrompt[] = [
  {
    id: 'contract-overcharges',
    label: 'Sobrecobros contractuales',
    question:
      '¿Qué facturas presentan sobrecobros frente a su contrato vigente y cuál es la diferencia exacta en USD?',
  },
  {
    id: 'sha256-duplicates',
    label: 'Facturas duplicadas SHA-256',
    question:
      '¿Qué facturas duplicadas fueron bloqueadas por huella SHA-256 y cuánto monto se evitó pagar?',
  },
  {
    id: 'pending-risk-summary',
    label: 'Resumen de riesgos pendientes',
    question:
      'Resume los riesgos financieros y contractuales de la cartera priorizando los documentos pendientes de aprobación.',
  },
  {
    id: 'risky-clauses-renewals',
    label: 'Cláusulas y renovaciones',
    question:
      '¿Qué cláusulas riesgosas, penalizaciones o renovaciones automáticas se detectaron en los contratos auditados?',
  },
];

const ISO_OR_DATE_LIKE_PATTERN = /^\d{4}-\d{2}-\d{2}(?:[T\s].*)?$/;
const NUMERIC_ONLY_PATTERN = /^[+-]?\d+(?:\.\d+)?$/;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readNonEmptyTrimmedString(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function parseTimestampMs(rawIso: string | null | undefined): number {
  const trimmed = readNonEmptyTrimmedString(rawIso);
  if (!trimmed || NUMERIC_ONLY_PATTERN.test(trimmed)) {
    return Number.POSITIVE_INFINITY;
  }

  const hasValidPrefix = ISO_OR_DATE_LIKE_PATTERN.test(trimmed) || /[a-zA-Z]/.test(trimmed);
  if (!hasValidPrefix) {
    return Number.POSITIVE_INFINITY;
  }

  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) ? parsed : Number.POSITIVE_INFINITY;
}

function getRoleSortRank(role: CopilotChatMessage['role']): number {
  return role === 'USER' ? 0 : 1;
}

function extractErrorDetails(error: unknown, depth = 0): string | null {
  if (depth > 3 || error === null || error === undefined) {
    return null;
  }

  if (typeof error === 'string') {
    return readNonEmptyTrimmedString(error);
  }

  if (error instanceof Error) {
    return readNonEmptyTrimmedString(error.message) ?? readNonEmptyTrimmedString(error.name);
  }

  if (Array.isArray(error)) {
    const parts: string[] = [];
    for (const entry of error) {
      const detail = extractErrorDetails(entry, depth + 1);
      if (detail) {
        parts.push(detail);
      }
    }
    return parts.length > 0 ? parts.join('; ') : null;
  }

  if (typeof error === 'object') {
    if ('errors' in error && Array.isArray(error.errors)) {
      const fromErrors = extractErrorDetails(error.errors, depth + 1);
      if (fromErrors) {
        return fromErrors;
      }
    }
    if ('message' in error) {
      const msg = readNonEmptyTrimmedString(error.message);
      if (msg) {
        return msg;
      }
    }
    if ('errorType' in error) {
      const errType = readNonEmptyTrimmedString(error.errorType);
      if (errType) {
        return errType;
      }
    }
    if ('error' in error) {
      const nested = extractErrorDetails(error.error, depth + 1);
      if (nested) {
        return nested;
      }
    }
    if ('name' in error) {
      const errName = readNonEmptyTrimmedString(error.name);
      if (errName) {
        return errName;
      }
    }
  }

  return null;
}

function resolveRawCitationsCandidate(raw: unknown): unknown {
  if (typeof raw !== 'string') {
    return raw;
  }

  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return [];
  }

  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (typeof parsed === 'string') {
      const nestedTrimmed = parsed.trim();
      if (nestedTrimmed.length === 0) {
        return [];
      }
      try {
        return JSON.parse(nestedTrimmed);
      } catch {
        return [];
      }
    }
    return parsed;
  } catch {
    return [];
  }
}

/**
 * Parsea `citationsJson` o arreglos directos de citas desde AppSync/Bedrock,
 * validando campos obligatorios y deduplicando por `documentId` sin lanzar excepciones.
 */
export function parseCopilotCitations(raw: unknown): CopilotCitationItem[] {
  if (raw === null || raw === undefined) {
    return [];
  }

  const candidate = resolveRawCitationsCandidate(raw);
  if (!Array.isArray(candidate)) {
    return [];
  }

  const result: CopilotCitationItem[] = [];
  const seenDocumentIds = new Set<string>();

  for (const item of candidate) {
    if (!isPlainRecord(item)) {
      continue;
    }

    const documentId = readNonEmptyTrimmedString(item.documentId);
    const title = readNonEmptyTrimmedString(item.title);
    if (!documentId || !title || seenDocumentIds.has(documentId)) {
      continue;
    }

    const excerpt = typeof item.excerpt === 'string' ? item.excerpt.trim() : '';
    seenDocumentIds.add(documentId);
    result.push({
      documentId,
      title,
      excerpt,
    });
  }

  return result;
}

/**
 * Ordena los mensajes del Copiloto en orden cronológico ascendente estable,
 * ubicando `USER` antes que `ASSISTANT` y usando `id` como desempate final.
 */
export function sortCopilotMessagesChronologically(
  messages: readonly CopilotChatMessage[],
): CopilotChatMessage[] {
  return [...messages].sort((a, b) => {
    const timeA = parseTimestampMs(a.createdAt);
    const timeB = parseTimestampMs(b.createdAt);

    if (timeA !== timeB) {
      return timeA < timeB ? -1 : 1;
    }

    const roleDiff = getRoleSortRank(a.role) - getRoleSortRank(b.role);
    if (roleDiff !== 0) {
      return roleDiff;
    }

    return a.id.localeCompare(b.id);
  });
}

/**
 * Formatea identificadores de modelo de Amazon Bedrock o caché SHA-256 para la interfaz ejecutiva.
 */
export function formatBedrockModelLabel(modelId: string | null | undefined): string {
  const trimmed = readNonEmptyTrimmedString(modelId);
  if (!trimmed) {
    return 'Amazon Bedrock';
  }

  const normalized = trimmed.toLowerCase();
  if (normalized === 'sha256_cache' || normalized === 'sha256-cache') {
    return 'Caché SHA-256';
  }
  if (normalized.includes('nova-pro')) {
    return 'Amazon Nova Pro';
  }
  if (normalized.includes('nova-lite')) {
    return 'Amazon Nova Lite';
  }

  return trimmed;
}

/**
 * Valida la pregunta ingresada por el usuario (no vacía tras `trim` y hasta 2,000 caracteres).
 */
export function validateCopilotQuestion(question: string): CopilotQuestionValidationResult {
  const trimmed = typeof question === 'string' ? question.trim() : '';
  if (trimmed.length === 0) {
    return {
      ok: false,
      reason: 'Escribe una pregunta antes de enviarla al Copiloto IA.',
    };
  }

  if (trimmed.length > MAX_COPILOT_QUESTION_CHARS) {
    return {
      ok: false,
      reason: `La pregunta no puede superar los ${MAX_COPILOT_QUESTION_CHARS} caracteres.`,
    };
  }

  return {
    ok: true,
    value: trimmed,
  };
}

/**
 * Traduce errores provenientes de AppSync, Cognito o Amazon Bedrock a mensajes claros en español.
 */
export function mapCopilotErrorToSpanish(error: unknown): string {
  const detail = extractErrorDetails(error);
  if (!detail) {
    return 'No se pudo completar la consulta al Copiloto IA en AWS AppSync. Inténtalo nuevamente.';
  }

  const lower = detail.toLowerCase();

  if (
    lower.includes('not authorized') ||
    lower.includes('unauthorized') ||
    lower.includes('accessdenied') ||
    lower.includes('access denied')
  ) {
    return 'No cuentas con autorización en Amazon Cognito o AWS AppSync para consultar al Copiloto IA.';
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
    lower.includes('throttling') ||
    lower.includes('toomanyrequests') ||
    lower.includes('too many requests') ||
    lower.includes('rate exceeded') ||
    lower.includes('429')
  ) {
    return 'Amazon Bedrock recibió demasiadas solicitudes en este momento. Espera unos segundos y vuelve a intentarlo.';
  }

  if (
    lower.includes('timeout') ||
    lower.includes('timed out') ||
    lower.includes('aborterror') ||
    lower.includes('aborted')
  ) {
    return 'La consulta hacia Amazon Bedrock tardó demasiado tiempo en responder. Inténtalo nuevamente o enfoca un documento específico.';
  }

  if (
    lower.includes('network error') ||
    lower.includes('networkerror') ||
    lower.includes('failed to fetch') ||
    lower.includes('econnrefused') ||
    lower.includes('load failed')
  ) {
    return 'Error de conexión con AWS AppSync al consultar al Copiloto. Verifica tu red e inténtalo nuevamente.';
  }

  if (lower.includes('sessionid') && lower.includes('obligatorios')) {
    return 'Los datos de sesión y pregunta son obligatorios para consultar al Copiloto IA.';
  }

  if (
    lower.includes('service unavailable') ||
    lower.includes('serviceunavailable') ||
    lower.includes('modelnotready') ||
    lower.includes('bedrock')
  ) {
    return 'Amazon Bedrock no pudo procesar la consulta en este momento. Inténtalo nuevamente en unos segundos.';
  }

  return `No se pudo completar la consulta al Copiloto IA: ${detail}`;
}
