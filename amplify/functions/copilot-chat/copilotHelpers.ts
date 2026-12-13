import type { ConverseCommandOutput } from '@aws-sdk/client-bedrock-runtime';
import type { KnownDocumentReference } from '../shared/bedrockParser';

export const MAX_SESSION_HISTORY_MESSAGES = 10;
export const MAX_PORTFOLIO_DOCUMENTS = 20;
export const MAX_PORTFOLIO_FINDINGS = 60;
export const MAX_FOCUS_RAW_TEXT_CHARS = 3000;

const MAX_SUMMARY_PREVIEW_CHARS = 1000;
const MAX_FINDING_EXPLANATION_CHARS = 500;
const MAX_FINDING_QUOTE_CHARS = 300;
const MAX_HISTORY_MESSAGE_CHARS = 1500;

/**
 * Proyeccion ligera de Document recuperado desde AppSync para contexto del Copiloto.
 */
export interface CopilotDocumentRecord {
  readonly id: string;
  readonly title?: string | null;
  readonly fileName?: string | null;
  readonly documentType?: string | null;
  readonly status?: string | null;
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
  readonly riskLevel?: string | null;
  readonly summary?: string | null;
  readonly rawTextPreview?: string | null;
  readonly cacheHit?: boolean | null;
  readonly duplicateOfDocumentId?: string | null;
  readonly createdAt?: string | null;
}

/**
 * Proyeccion ligera de AuditFinding recuperado desde AppSync para contexto del Copiloto.
 */
export interface CopilotFindingRecord {
  readonly id?: string;
  readonly documentId: string;
  readonly category?: string | null;
  readonly severity?: string | null;
  readonly title?: string | null;
  readonly explanation?: string | null;
  readonly evidenceQuote?: string | null;
  readonly estimatedImpactUsd?: number | null;
  readonly relatedContractId?: string | null;
  readonly recommendedAction?: string | null;
}

/**
 * Proyeccion ligera de CopilotMessage usado para construir el historial reciente de sesion.
 */
export interface CopilotHistoryRecord {
  readonly role?: string | null;
  readonly content?: string | null;
  readonly createdAt?: string | null;
}

/**
 * Contexto consolidado de cartera documental y referencias canonicas para grounding de citas.
 */
export interface BuiltPortfolioContext {
  readonly contextText: string;
  readonly knownDocuments: readonly KnownDocumentReference[];
  readonly documentCount: number;
  readonly findingCount: number;
}

function readOptionalTrimmed(value: string | null | undefined): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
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

function parseTimestampMs(rawIso: string | null | undefined): number {
  const trimmed = readOptionalTrimmed(rawIso);
  if (!trimmed) {
    return Number.POSITIVE_INFINITY;
  }
  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) ? parsed : Number.POSITIVE_INFINITY;
}

function sanitizeNonNegativeInt(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return 0;
  }
  return Math.round(value);
}

function formatMoneyDisplay(amount: number | null | undefined, currency: string): string {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) {
    return 'No especificado';
  }
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
  return currency === 'USD' ? `$${formatted} USD` : `${formatted} ${currency}`;
}

function resolveDocumentTitle(doc: CopilotDocumentRecord): string {
  return readOptionalTrimmed(doc.title) ?? readOptionalTrimmed(doc.fileName) ?? doc.id.trim();
}

function formatDocumentTypeLabel(documentType: string | null | undefined): string {
  const normalized = readOptionalTrimmed(documentType)?.toUpperCase();
  if (normalized === 'CONTRACT') {
    return 'CONTRACT (Contrato)';
  }
  if (normalized === 'INVOICE') {
    return 'INVOICE (Factura)';
  }
  return normalized ?? 'No especificado';
}

function formatFindingLine(finding: CopilotFindingRecord): string {
  const severity = readOptionalTrimmed(finding.severity) ?? 'MEDIUM';
  const category = readOptionalTrimmed(finding.category) ?? 'RISKY_CLAUSE';
  const title = readOptionalTrimmed(finding.title) ?? 'Hallazgo sin titulo';
  const explanation = truncateText(
    readOptionalTrimmed(finding.explanation) ?? 'Sin detalle.',
    MAX_FINDING_EXPLANATION_CHARS,
  );

  const extras: string[] = [];
  if (typeof finding.estimatedImpactUsd === 'number' && Number.isFinite(finding.estimatedImpactUsd)) {
    extras.push(`Impacto USD: $${finding.estimatedImpactUsd.toFixed(2)}`);
  }
  const relatedContractId = readOptionalTrimmed(finding.relatedContractId);
  if (relatedContractId) {
    extras.push(`Contrato relacionado: ${relatedContractId}`);
  }
  const evidenceQuote = readOptionalTrimmed(finding.evidenceQuote);
  if (evidenceQuote) {
    extras.push(`Cita literal: "${truncateText(evidenceQuote, MAX_FINDING_QUOTE_CHARS)}"`);
  }
  const recommendedAction = readOptionalTrimmed(finding.recommendedAction);
  if (recommendedAction) {
    extras.push(`Accion recomendada: ${recommendedAction}`);
  }

  const suffix = extras.length > 0 ? ` | ${extras.join(' | ')}` : '';
  return `  - [${severity}] [${category}] ${title}: ${explanation}${suffix}`;
}

function formatDocumentSection(params: {
  readonly doc: CopilotDocumentRecord;
  readonly docTitle: string;
  readonly isFocus: boolean;
  readonly orderIndex: number;
  readonly docFindings: readonly CopilotFindingRecord[];
}): string {
  const { doc, docTitle, isFocus, orderIndex, docFindings } = params;
  const docId = doc.id.trim();
  const currency = readOptionalTrimmed(doc.currency)?.toUpperCase() ?? 'USD';
  const header = isFocus
    ? `[DOCUMENTO EN FOCO] documentId=${docId}`
    : `[DOCUMENTO EN CARTERA #${orderIndex}] documentId=${docId}`;

  const lines: string[] = [
    header,
    `- Titulo: ${docTitle}`,
    `- Archivo: ${readOptionalTrimmed(doc.fileName) ?? 'No especificado'}`,
    `- Tipo: ${formatDocumentTypeLabel(doc.documentType)}`,
    `- Estado: ${readOptionalTrimmed(doc.status) ?? 'No especificado'}`,
  ];

  const vendorName = readOptionalTrimmed(doc.vendorName);
  const vendorNormalized = readOptionalTrimmed(doc.vendorNormalized);
  if (vendorName || vendorNormalized) {
    const normalizedSuffix = vendorNormalized ? ` (normalizado: ${vendorNormalized})` : '';
    lines.push(`- Proveedor: ${vendorName ?? vendorNormalized}${normalizedSuffix}`);
  } else {
    lines.push('- Proveedor: No especificado');
  }

  lines.push(`- Divisa: ${currency}`);
  lines.push(`- Monto total: ${formatMoneyDisplay(doc.totalAmount, currency)}`);

  if (typeof doc.taxAmount === 'number' && Number.isFinite(doc.taxAmount)) {
    lines.push(`- Impuestos: ${formatMoneyDisplay(doc.taxAmount, currency)}`);
  }

  const invoiceNumber = readOptionalTrimmed(doc.invoiceNumber);
  if (invoiceNumber) {
    lines.push(`- Numero de factura: ${invoiceNumber}`);
  }

  const issueDate = readOptionalTrimmed(doc.issueDate);
  if (issueDate) {
    lines.push(`- Fecha de emision: ${issueDate}`);
  }

  const dueDate = readOptionalTrimmed(doc.dueDate);
  if (dueDate) {
    lines.push(`- Fecha de vencimiento: ${dueDate}`);
  }

  const renewalDate = readOptionalTrimmed(doc.renewalDate);
  if (renewalDate) {
    lines.push(`- Fecha de renovacion: ${renewalDate}`);
  }

  if (typeof doc.contractMonthlyCap === 'number' && Number.isFinite(doc.contractMonthlyCap)) {
    lines.push(`- Tope mensual contractual: ${formatMoneyDisplay(doc.contractMonthlyCap, currency)}`);
  }

  if (typeof doc.riskScore === 'number' && Number.isFinite(doc.riskScore)) {
    const riskLevel = readOptionalTrimmed(doc.riskLevel) ?? 'MEDIUM';
    lines.push(`- Riesgo: ${riskLevel} (${Math.round(doc.riskScore)}/100)`);
  } else if (readOptionalTrimmed(doc.riskLevel)) {
    lines.push(`- Riesgo: ${readOptionalTrimmed(doc.riskLevel)}`);
  }

  if (doc.cacheHit === true || readOptionalTrimmed(doc.duplicateOfDocumentId)) {
    const originalId = readOptionalTrimmed(doc.duplicateOfDocumentId) ?? 'No especificado';
    lines.push(`- Deduplicacion SHA-256: cacheHit=${String(Boolean(doc.cacheHit))} | duplicateOfDocumentId=${originalId}`);
  }

  const createdAt = readOptionalTrimmed(doc.createdAt);
  if (createdAt) {
    lines.push(`- Fecha de carga: ${createdAt}`);
  }

  const summary = readOptionalTrimmed(doc.summary);
  if (summary) {
    lines.push(`- Resumen ejecutivo: ${truncateText(summary, MAX_SUMMARY_PREVIEW_CHARS)}`);
  }

  if (isFocus) {
    const rawPreview = readOptionalTrimmed(doc.rawTextPreview);
    if (rawPreview) {
      lines.push('- Extracto de texto OCR / documento en foco:');
      lines.push(truncateText(rawPreview, MAX_FOCUS_RAW_TEXT_CHARS));
    }
  }

  if (docFindings.length > 0) {
    lines.push(`- Hallazgos de auditoria (${docFindings.length}):`);
    for (const finding of docFindings) {
      lines.push(formatFindingLine(finding));
    }
  } else {
    lines.push('- Hallazgos de auditoria: Ninguno registrado.');
  }

  return lines.join('\n');
}

/**
 * Filtra mensajes con contenido no vacio, los ordena cronologicamente ascendente por createdAt
 * y limita el historial a los ultimos `limit` mensajes.
 */
export function orderSessionHistory(
  items: readonly CopilotHistoryRecord[],
  limit = MAX_SESSION_HISTORY_MESSAGES,
): readonly CopilotHistoryRecord[] {
  if (!Number.isFinite(limit) || Math.floor(limit) <= 0) {
    return [];
  }

  const resolvedLimit = Math.floor(limit);
  const nonEmptyItems = items.filter(
    (item) => typeof item?.content === 'string' && item.content.trim().length > 0,
  );

  const sorted = [...nonEmptyItems].sort((a, b) => {
    const timeA = parseTimestampMs(a.createdAt);
    const timeB = parseTimestampMs(b.createdAt);
    if (timeA !== timeB) {
      return timeA < timeB ? -1 : 1;
    }
    return 0;
  });

  return sorted.slice(-resolvedLimit);
}

/**
 * Construye el contexto textual consolidado de la cartera documental y el listado canonico
 * de documentos reales (`knownDocuments`) para grounding estricto de citas.
 */
export function buildPortfolioContext(input: {
  readonly focusDocument?: CopilotDocumentRecord | null;
  readonly documents: readonly CopilotDocumentRecord[];
  readonly findings: readonly CopilotFindingRecord[];
}): BuiltPortfolioContext {
  const orderedDocuments: CopilotDocumentRecord[] = [];
  const seenDocumentIds = new Set<string>();
  const focusId = readOptionalTrimmed(input.focusDocument?.id);

  if (input.focusDocument && focusId) {
    seenDocumentIds.add(focusId);
    orderedDocuments.push(input.focusDocument);
  }

  for (const doc of input.documents) {
    if (orderedDocuments.length >= MAX_PORTFOLIO_DOCUMENTS) {
      break;
    }
    const docId = readOptionalTrimmed(doc?.id);
    if (!docId || seenDocumentIds.has(docId)) {
      continue;
    }
    seenDocumentIds.add(docId);
    orderedDocuments.push(doc);
  }

  if (orderedDocuments.length === 0) {
    return {
      contextText: 'No hay documentos cargados actualmente en la cartera de DocOps Copilot.',
      knownDocuments: [],
      documentCount: 0,
      findingCount: 0,
    };
  }

  const findingsByDocId = new Map<string, CopilotFindingRecord[]>();
  const seenFindingIds = new Set<string>();

  for (const finding of input.findings) {
    const findingDocId = readOptionalTrimmed(finding?.documentId);
    if (!findingDocId || !seenDocumentIds.has(findingDocId)) {
      continue;
    }

    const findingId = readOptionalTrimmed(finding.id);
    if (findingId) {
      if (seenFindingIds.has(findingId)) {
        continue;
      }
      seenFindingIds.add(findingId);
    }

    const bucket = findingsByDocId.get(findingDocId);
    if (bucket) {
      bucket.push(finding);
    } else {
      findingsByDocId.set(findingDocId, [finding]);
    }
  }

  // Prioriza hallazgos en orden de documentos (documento en foco primero) respetando MAX_PORTFOLIO_FINDINGS.
  const selectedFindingsByDocId = new Map<string, CopilotFindingRecord[]>();
  let totalIncludedFindings = 0;

  for (const doc of orderedDocuments) {
    if (totalIncludedFindings >= MAX_PORTFOLIO_FINDINGS) {
      break;
    }
    const docId = doc.id.trim();
    const docFindings = findingsByDocId.get(docId) ?? [];
    if (docFindings.length === 0) {
      continue;
    }
    const remainingBudget = MAX_PORTFOLIO_FINDINGS - totalIncludedFindings;
    const sliced = docFindings.slice(0, remainingBudget);
    selectedFindingsByDocId.set(docId, sliced);
    totalIncludedFindings += sliced.length;
  }

  const knownDocuments: KnownDocumentReference[] = [];
  const documentSections: string[] = [];

  for (let index = 0; index < orderedDocuments.length; index += 1) {
    const doc = orderedDocuments[index];
    if (!doc) {
      continue;
    }
    const docId = doc.id.trim();
    const docTitle = resolveDocumentTitle(doc);
    const isFocus = focusId !== undefined && docId === focusId;

    knownDocuments.push({
      id: docId,
      title: docTitle,
    });

    documentSections.push(
      formatDocumentSection({
        doc,
        docTitle,
        isFocus,
        orderIndex: index + 1,
        docFindings: selectedFindingsByDocId.get(docId) ?? [],
      }),
    );
  }

  const header = `Resumen de cartera provista: ${orderedDocuments.length} documento(s) y ${totalIncludedFindings} hallazgo(s) de auditoria.`;
  const contextText = [header, ...documentSections].join('\n\n');

  return {
    contextText,
    knownDocuments,
    documentCount: orderedDocuments.length,
    findingCount: totalIncludedFindings,
  };
}

/**
 * Construye el system prompt en espanol con grounding estricto sobre la cartera provista
 * y formato JSON obligatorio con citas verificables.
 */
export function buildCopilotSystemPrompt(): string {
  return [
    'Eres el Copiloto Financiero y Contractual de DocOps Copilot para PyMEs.',
    'Responde siempre en español claro, preciso y orientado a auditoria financiera y control contractual.',
    '',
    'Reglas estrictas de grounding (obligatorias):',
    '1. Basa todas tus afirmaciones exclusivamente en la cartera documental y hallazgos provistos en el mensaje del usuario.',
    '2. Esta terminantemente PROHIBIDO inventar, estimar sin respaldo o suponer montos, impuestos, fechas, nombres de proveedores, clausulas, hallazgos o documentId.',
    '3. Si un dato solicitado no figura en la cartera provista o no hay documentos cargados, indicalo explicitamente sin rellenar huecos.',
    '4. Verifica exactamente la aritmetica cuando menciones diferencias de sobrecobro, topes contractuales o totales acumulados.',
    '',
    'Formato de salida obligatorio:',
    'Responde UNICAMENTE con un objeto JSON valido, sin bloques markdown ``` ni texto fuera del JSON:',
    '{',
    '  "answer": "respuesta clara y fundamentada en español",',
    '  "citations": [',
    '    {',
    '      "documentId": "id exacto de un documento existente en el contexto",',
    '      "title": "titulo exacto del documento",',
    '      "excerpt": "extracto breve literal o dato clave del contexto que respalda la respuesta"',
    '    }',
    '  ]',
    '}',
    '',
    'Reglas para citations:',
    '- Cita unicamente documentId reales incluidos en el contexto provisto y no repitas el mismo documentId.',
    '- Si no aplica citar un documento especifico o no existen documentos en cartera, devuelve "citations": [].',
  ].join('\n');
}

/**
 * Construye el user prompt en espanol combinando cartera documental, historial reciente y pregunta actual.
 */
export function buildCopilotUserPrompt(input: {
  readonly question: string;
  readonly portfolioContext: string;
  readonly history: readonly CopilotHistoryRecord[];
  readonly focusDocumentId?: string;
}): string {
  const focusId = readOptionalTrimmed(input.focusDocumentId);
  const focusLine = focusId
    ? `Documento en foco solicitado: ${focusId}`
    : 'Sin documento en foco especifico (consulta sobre toda la cartera).';

  const historyLines =
    input.history.length > 0
      ? input.history.map((msg) => {
          const normalizedRole = readOptionalTrimmed(msg.role)?.toUpperCase();
          const roleLabel = normalizedRole === 'ASSISTANT' ? 'Asistente' : 'Usuario';
          const content = truncateText(
            readOptionalTrimmed(msg.content) ?? '',
            MAX_HISTORY_MESSAGE_CHARS,
          );
          return `- [${roleLabel}] ${content}`;
        })
      : ['Sin mensajes previos en esta sesion.'];

  const portfolioText =
    readOptionalTrimmed(input.portfolioContext) ??
    'No hay documentos cargados actualmente en la cartera de DocOps Copilot.';

  return [
    focusLine,
    '',
    'Contexto de cartera documental:',
    portfolioText,
    '',
    'Historial reciente de la sesion:',
    ...historyLines,
    '',
    'Pregunta actual del usuario:',
    input.question.trim(),
    '',
    'Devuelve exclusivamente el objeto JSON { "answer": "...", "citations": [...] }.',
  ].join('\n');
}

/**
 * Extrae y concatena el texto devuelto por Amazon Bedrock ConverseCommandOutput.
 */
export function extractConverseOutputText(output: ConverseCommandOutput): string {
  const contentBlocks = output.output?.message?.content ?? [];
  const textParts: string[] = [];

  for (const block of contentBlocks) {
    if (block && 'text' in block && typeof block.text === 'string' && block.text.length > 0) {
      textParts.push(block.text);
    }
  }

  return textParts.join('\n').trim();
}

/**
 * Extrae y sanea los conteos de tokens de entrada y salida de ConverseCommandOutput.
 */
export function extractConverseUsage(
  output: ConverseCommandOutput,
): { readonly inputTokens: number; readonly outputTokens: number } {
  return {
    inputTokens: sanitizeNonNegativeInt(output.usage?.inputTokens),
    outputTokens: sanitizeNonNegativeInt(output.usage?.outputTokens),
  };
}

/**
 * Garantiza timestamps ISO monotonicamente crecientes donde assistantMs >= userMs + 1.
 */
export function ensureMonotonicIsoTimestamps(
  userMs: number,
  assistantMs: number,
): { readonly userCreatedAt: string; readonly assistantCreatedAt: string } {
  const safeUserMs = Number.isFinite(userMs) ? Math.floor(userMs) : Date.now();
  const safeAssistantInputMs = Number.isFinite(assistantMs) ? Math.floor(assistantMs) : safeUserMs;
  const safeAssistantMs = Math.max(safeAssistantInputMs, safeUserMs + 1);

  return {
    userCreatedAt: new Date(safeUserMs).toISOString(),
    assistantCreatedAt: new Date(safeAssistantMs).toISOString(),
  };
}
