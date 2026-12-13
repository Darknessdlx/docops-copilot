import type { ConverseCommandOutput } from '@aws-sdk/client-bedrock-runtime';
import {
  UnsupportedDocumentException,
  type AnalyzeExpenseResponse,
  type DetectDocumentTextResponse,
  type ExpenseField,
} from '@aws-sdk/client-textract';
import {
  extractJsonPayload,
  normalizeCurrencyCode,
  parseFastNormalizationResponse,
  parseOptionalFiniteNumber,
  type NormalizedAuditFinding,
  type ParsedAuditResponse,
  type ParsedFastNormalizationResult,
  type RiskLevel,
} from '../shared/bedrockParser';
import type { ContractCrossCheckCandidate, CrossCheckResult } from '../shared/crossCheck';
import { normalizeVendorName } from '../shared/vendorNormalizer';

export const MAX_RAW_TEXT_PREVIEW_CHARS = 4000;
export const MAX_BEDROCK_PROMPT_TEXT_CHARS = 24_000;
export const MAX_BEDROCK_PDF_BYTES = 4_500_000;
export const MAX_SNS_SUBJECT_CHARS = 100;

export type SupportedDocumentType = 'INVOICE' | 'CONTRACT';

export interface DocumentBootstrapMetadata {
  readonly title: string;
  readonly documentType: SupportedDocumentType;
  readonly mimeType: string;
}

export interface DuplicateCandidate {
  readonly id: string;
  readonly title?: string | null;
  readonly status?: string | null;
  readonly createdAt?: string | null;
  readonly vendorName?: string | null;
  readonly vendorNormalized?: string | null;
  readonly totalAmount?: number | null;
  readonly currency?: string | null;
}

export interface ExtractedLineItem {
  readonly description?: string;
  readonly quantity?: string;
  readonly unitPrice?: number;
  readonly price?: number;
}

export interface ExtractedOcrData {
  readonly rawText: string;
  readonly pageCount: number;
  readonly vendorName?: string;
  readonly vendorNormalized?: string;
  readonly currency?: string;
  readonly totalAmount?: number;
  readonly taxAmount?: number;
  readonly invoiceNumber?: string;
  readonly issueDate?: string;
  readonly dueDate?: string;
  readonly lineItems: readonly ExtractedLineItem[];
  readonly summaryFields: Readonly<Record<string, string>>;
}

export interface MergedDocumentMetadata {
  readonly vendorName?: string;
  readonly vendorNormalized?: string;
  readonly currency: string;
  readonly totalAmount?: number;
  readonly taxAmount?: number;
  readonly invoiceNumber?: string;
  readonly issueDate?: string;
  readonly dueDate?: string;
  readonly renewalDate?: string;
  readonly contractMonthlyCap?: number;
  readonly summary?: string;
}

export interface MergeDocumentMetadataInput {
  readonly ocrData?: ExtractedOcrData;
  readonly fastNormalization?: ParsedFastNormalizationResult;
  readonly auditResponse?: ParsedAuditResponse;
  readonly existingVendorName?: string | null;
  readonly existingCurrency?: string | null;
}

export interface ParsedMultimodalPdfResult {
  readonly extractedText: string;
  readonly normalized: ParsedFastNormalizationResult;
}

export interface DeepAuditPromptInput {
  readonly documentType: SupportedDocumentType;
  readonly metadata: MergedDocumentMetadata;
  readonly rawText: string;
  readonly applicableContracts: readonly ContractCrossCheckCandidate[];
  readonly crossCheckResult?: CrossCheckResult;
}

export interface DuplicateAlertInput {
  readonly documentId: string;
  readonly originalDocumentId: string;
  readonly fileName: string;
  readonly title?: string | null;
  readonly vendorName?: string | null;
  readonly totalAmount?: number | null;
  readonly currency?: string | null;
  readonly fileHash: string;
  readonly cacheSavedUsd: number;
}

export interface RiskAlertInput {
  readonly documentId: string;
  readonly title: string;
  readonly fileName: string;
  readonly documentType: SupportedDocumentType;
  readonly vendorName?: string | null;
  readonly currency: string;
  readonly totalAmount?: number | null;
  readonly contractMonthlyCap?: number | null;
  readonly riskScore: number;
  readonly riskLevel: RiskLevel;
  readonly summary: string;
  readonly findings: readonly NormalizedAuditFinding[];
  readonly overchargeAmountUsd?: number;
  readonly overchargePercent?: number;
}

export interface SnsAlertPayload {
  readonly subject: string;
  readonly message: string;
}

export interface FormattedPipelineError {
  readonly errorName: string;
  readonly errorMessage: string;
}

export interface ConverseTokenUsageSummary {
  readonly inputTokens: number;
  readonly outputTokens: number;
}

const MAX_BEDROCK_DOC_NAME_CHARS = 64;
const FALLBACK_BEDROCK_DOC_NAME = 'documento-auditoria';
const PDF_MAGIC_HEADER = [0x25, 0x50, 0x44, 0x46, 0x2d] as const;
const CONTRACT_FILENAME_REGEX =
  /(^|[^a-z])(contrato|contract|acuerdo|agreement|msa|sla)([^a-z]|$)/i;
const COMBINING_MARKS_REGEX = /[\u0300-\u036f]/g;
const NON_VENDOR_GROUP_TYPES = new Set([
  'RECEIVER',
  'RECIPIENT',
  'CUSTOMER',
  'BILL_TO',
  'SHIP_TO',
]);

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readOptionalTrimmedString(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function firstNonEmptyString(...values: readonly (string | null | undefined)[]): string | undefined {
  for (const value of values) {
    const trimmed = readOptionalTrimmedString(value);
    if (trimmed !== undefined) {
      return trimmed;
    }
  }
  return undefined;
}

function pickFiniteNumber(...values: readonly (number | null | undefined)[]): number | undefined {
  for (const value of values) {
    if (typeof value === 'number' && Number.isFinite(value)) {
      return value;
    }
  }
  return undefined;
}

function pickPositiveFiniteNumber(
  ...values: readonly (number | null | undefined)[]
): number | undefined {
  for (const value of values) {
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
      return value;
    }
  }
  return undefined;
}

function sanitizeNonNegativeInt(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return 0;
  }
  return Math.round(value);
}

function stripDiacritics(value: string): string {
  return value.normalize('NFD').replace(COMBINING_MARKS_REGEX, '');
}

function inferCurrencyFromAmountText(rawValue: string | undefined): string | undefined {
  if (!rawValue) {
    return undefined;
  }
  const normalized = normalizeCurrencyCode(rawValue);
  if (normalized) {
    return normalized;
  }
  if (/US\$|U\$S|\$/i.test(rawValue)) {
    return 'USD';
  }
  if (/€/.test(rawValue)) {
    return 'EUR';
  }
  if (/£/.test(rawValue)) {
    return 'GBP';
  }
  return undefined;
}

function hasNonVendorGroup(field: ExpenseField): boolean {
  const groups = field.GroupProperties ?? [];
  for (const group of groups) {
    for (const groupType of group.Types ?? []) {
      const normalizedType = groupType.trim().toUpperCase();
      if (NON_VENDOR_GROUP_TYPES.has(normalizedType)) {
        return true;
      }
    }
  }
  return false;
}

function getFieldConfidence(field: ExpenseField): number {
  const valueConfidence = field.ValueDetection?.Confidence;
  if (typeof valueConfidence === 'number' && Number.isFinite(valueConfidence)) {
    return valueConfidence;
  }
  const typeConfidence = field.Type?.Confidence;
  if (typeof typeConfidence === 'number' && Number.isFinite(typeConfidence)) {
    return typeConfidence;
  }
  return 0;
}

function resolvePositivePageCount(pages: number | undefined): number {
  if (typeof pages === 'number' && Number.isFinite(pages) && pages > 0) {
    return Math.floor(pages);
  }
  return 1;
}

function formatMoneyForAlert(amount: number, currency: string): string {
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
  return currency === 'USD' ? `$${formatted} USD` : `${formatted} ${currency}`;
}

function buildSnsSubject(rawSubject: string): string {
  const singleLine = rawSubject
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const truncated = truncateText(singleLine, MAX_SNS_SUBJECT_CHARS);
  return truncated.length > 0 ? truncated : '[DocOps] Alerta de Auditoria';
}

function parseTimestampMs(rawIso: string | null | undefined): number {
  const trimmed = readOptionalTrimmedString(rawIso);
  if (!trimmed) {
    return Number.POSITIVE_INFINITY;
  }
  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) ? parsed : Number.POSITIVE_INFINITY;
}

/**
 * Recorta un texto a un maximo de caracteres agregando elipsis cuando excede el limite.
 */
export function truncateText(text: string, maxChars: number): string {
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

/**
 * Normaliza errores arbitrarios para logging estructurado JSON y persistencia en Document.summary.
 */
export function formatPipelineError(error: unknown): FormattedPipelineError {
  if (error instanceof Error) {
    const errorName = readOptionalTrimmedString(error.name) ?? 'Error';
    const rawMessage = readOptionalTrimmedString(error.message) ?? errorName;
    return {
      errorName,
      errorMessage: truncateText(rawMessage, 1500),
    };
  }

  if (isPlainRecord(error)) {
    const errorName =
      firstNonEmptyString(
        typeof error.name === 'string' ? error.name : undefined,
        typeof error.code === 'string' ? error.code : undefined,
        typeof error.Code === 'string' ? error.Code : undefined,
      ) ?? 'UnknownError';
    const rawMessage =
      firstNonEmptyString(
        typeof error.message === 'string' ? error.message : undefined,
        typeof error.Message === 'string' ? error.Message : undefined,
      ) ?? 'Error desconocido en el pipeline documental.';
    return {
      errorName,
      errorMessage: truncateText(rawMessage, 1500),
    };
  }

  if (typeof error === 'string') {
    const trimmed = readOptionalTrimmedString(error) ?? 'Error desconocido en el pipeline documental.';
    return {
      errorName: 'PipelineError',
      errorMessage: truncateText(trimmed, 1500),
    };
  }

  if (typeof error === 'number' || typeof error === 'boolean') {
    return {
      errorName: 'UnknownError',
      errorMessage: String(error),
    };
  }

  return {
    errorName: 'UnknownError',
    errorMessage: 'Error desconocido en el pipeline documental.',
  };
}

/**
 * Detecta si un error corresponde a UnsupportedDocumentException de Amazon Textract.
 */
export function isUnsupportedDocumentError(error: unknown): boolean {
  if (error instanceof UnsupportedDocumentException) {
    return true;
  }

  if (typeof error === 'object' && error !== null && 'name' in error) {
    return error.name === 'UnsupportedDocumentException';
  }

  return false;
}

/**
 * Valida la firma magica `%PDF-` en los primeros 5 bytes del archivo.
 */
export function isPdfDocument(bytes: Uint8Array): boolean {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < PDF_MAGIC_HEADER.length) {
    return false;
  }

  for (let index = 0; index < PDF_MAGIC_HEADER.length; index += 1) {
    if (bytes[index] !== PDF_MAGIC_HEADER[index]) {
      return false;
    }
  }

  return true;
}

/**
 * Sanea el nombre de archivo para cumplir las restricciones de DocumentBlock.name en Bedrock Converse.
 */
export function sanitizeBedrockDocumentName(fileName: string): string {
  if (typeof fileName !== 'string') {
    return FALLBACK_BEDROCK_DOC_NAME;
  }

  const trimmed = fileName.trim();
  if (!trimmed) {
    return FALLBACK_BEDROCK_DOC_NAME;
  }

  const baseName = trimmed.split(/[\\/]/).pop() ?? trimmed;
  const withoutExtension = baseName.replace(/\.[^.]+$/, '');
  const withoutDiacritics = stripDiacritics(withoutExtension);

  const sanitized = withoutDiacritics
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[^A-Za-z0-9 ()[\]-]/g, '-')
    .replace(/ +/g, ' ')
    .replace(/-+/g, '-')
    .replace(/^[\s-]+|[\s-]+$/g, '');

  if (!sanitized) {
    return FALLBACK_BEDROCK_DOC_NAME;
  }

  const truncated = sanitized.slice(0, MAX_BEDROCK_DOC_NAME_CHARS).replace(/[\s-]+$/g, '');
  return truncated.length > 0 ? truncated : FALLBACK_BEDROCK_DOC_NAME;
}

/**
 * Infiere tipo documental, MIME type y titulo limpio cuando EventBridge procesa un objeto sin registro previo.
 */
export function inferDocumentBootstrapMetadata(fileName: string): DocumentBootstrapMetadata {
  const trimmed = typeof fileName === 'string' ? fileName.trim() : '';
  const baseName = (trimmed.split(/[\\/]/).pop() ?? trimmed).trim();
  const extensionMatch = /\.([A-Za-z0-9]+)$/.exec(baseName);
  const extension = extensionMatch?.[1]?.toLowerCase() ?? '';

  let mimeType = 'application/octet-stream';
  switch (extension) {
    case 'pdf':
      mimeType = 'application/pdf';
      break;
    case 'png':
      mimeType = 'image/png';
      break;
    case 'jpg':
    case 'jpeg':
      mimeType = 'image/jpeg';
      break;
    case 'tif':
    case 'tiff':
      mimeType = 'image/tiff';
      break;
    default:
      mimeType = 'application/octet-stream';
      break;
  }

  const withoutExtension = baseName.replace(/\.[^.]+$/, '').replace(/\s+/g, ' ').trim();
  const cleanTitle = withoutExtension || baseName || 'Documento sin titulo';
  const accentFreeTitle = stripDiacritics(cleanTitle);
  const documentType: SupportedDocumentType = CONTRACT_FILENAME_REGEX.test(accentFreeTitle)
    ? 'CONTRACT'
    : 'INVOICE';

  return {
    title: cleanTitle,
    documentType,
    mimeType,
  };
}

/**
 * Selecciona el documento original previo entre candidatos con el mismo SHA-256.
 * Excluye estrictamente el documento actual y registros en estado FAILED.
 */
export function selectOriginalDuplicate<T extends DuplicateCandidate>(
  items: readonly T[],
  currentDocumentId: string,
): T | undefined {
  const candidates = items.filter((item) => {
    if (!item || typeof item.id !== 'string' || item.id.trim().length === 0) {
      return false;
    }
    if (item.id === currentDocumentId) {
      return false;
    }
    const status = item.status?.trim().toUpperCase();
    return status !== 'FAILED';
  });

  if (candidates.length === 0) {
    return undefined;
  }

  const nonDuplicateOriginals = candidates.filter(
    (item) => item.status?.trim().toUpperCase() !== 'FLAGGED_DUPLICATE',
  );
  const pool = nonDuplicateOriginals.length > 0 ? nonDuplicateOriginals : candidates;

  const sorted = [...pool].sort((a, b) => {
    const timeA = parseTimestampMs(a.createdAt);
    const timeB = parseTimestampMs(b.createdAt);
    if (timeA !== timeB) {
      return timeA < timeB ? -1 : 1;
    }
    return a.id.localeCompare(b.id);
  });

  return sorted[0];
}

/**
 * Extrae campos clave, partidas y texto estructurado desde AnalyzeExpenseResponse de Amazon Textract.
 */
export function extractTextractExpenseData(response: AnalyzeExpenseResponse): ExtractedOcrData {
  const summaryFields: Record<string, string> = {};
  const fieldConfidences = new Map<string, number>();
  const lineItems: ExtractedLineItem[] = [];
  const rawSections: string[] = [];

  let vendorCandidate: string | undefined;
  let vendorFromNameField: string | undefined;
  let vendorFromNameConfidence = -1;
  let totalCandidateText: string | undefined;
  let amountDueText: string | undefined;
  let subtotalText: string | undefined;
  let detectedCurrency: string | undefined;

  const expenseDocuments = response.ExpenseDocuments ?? [];

  for (const expenseDoc of expenseDocuments) {
    for (const field of expenseDoc.SummaryFields ?? []) {
      const fieldType = field.Type?.Text?.trim().toUpperCase();
      const valueText = readOptionalTrimmedString(field.ValueDetection?.Text);
      const fieldCurrency = normalizeCurrencyCode(field.Currency?.Code);

      if (fieldCurrency && !detectedCurrency) {
        detectedCurrency = fieldCurrency;
      }

      if (!fieldType || !valueText) {
        continue;
      }

      const confidence = getFieldConfidence(field);
      const existingConfidence = fieldConfidences.get(fieldType);
      if (existingConfidence === undefined || confidence > existingConfidence) {
        summaryFields[fieldType] = valueText;
        fieldConfidences.set(fieldType, confidence);
      }

      if (fieldType === 'VENDOR_NAME' && !vendorCandidate) {
        vendorCandidate = valueText;
      } else if (
        fieldType === 'NAME' &&
        !hasNonVendorGroup(field) &&
        confidence > vendorFromNameConfidence
      ) {
        vendorFromNameField = valueText;
        vendorFromNameConfidence = confidence;
      } else if (fieldType === 'TOTAL') {
        totalCandidateText = summaryFields[fieldType];
        if (fieldCurrency) {
          detectedCurrency = fieldCurrency;
        }
      } else if (fieldType === 'AMOUNT_DUE') {
        amountDueText = summaryFields[fieldType];
        if (fieldCurrency && !detectedCurrency) {
          detectedCurrency = fieldCurrency;
        }
      } else if (fieldType === 'SUBTOTAL') {
        subtotalText = summaryFields[fieldType];
      } else if (fieldType === 'CURRENCY' && !detectedCurrency) {
        detectedCurrency = normalizeCurrencyCode(valueText);
      }
    }

    for (const group of expenseDoc.LineItemGroups ?? []) {
      for (const line of group.LineItems ?? []) {
        let itemDescription: string | undefined;
        let fallbackDescription: string | undefined;
        let quantity: string | undefined;
        let unitPrice: number | undefined;
        let price: number | undefined;

        for (const itemField of line.LineItemExpenseFields ?? []) {
          const itemType = itemField.Type?.Text?.trim().toUpperCase();
          const itemValue = readOptionalTrimmedString(itemField.ValueDetection?.Text);
          if (!itemType || !itemValue) {
            continue;
          }

          if (itemType === 'ITEM' || itemType === 'DESCRIPTION') {
            itemDescription ??= itemValue;
          } else if (itemType === 'PRODUCT_CODE') {
            fallbackDescription ??= itemValue;
          } else if (itemType === 'EXPENSE_ROW') {
            fallbackDescription ??= itemValue;
          } else if (itemType === 'QUANTITY') {
            quantity ??= itemValue;
          } else if (itemType === 'UNIT_PRICE') {
            unitPrice ??= parseOptionalFiniteNumber(itemValue);
          } else if (itemType === 'PRICE') {
            price ??= parseOptionalFiniteNumber(itemValue);
          } else if (itemType === 'AMOUNT' && price === undefined) {
            price = parseOptionalFiniteNumber(itemValue);
          }
        }

        const description = itemDescription ?? fallbackDescription;
        if (
          description !== undefined ||
          quantity !== undefined ||
          unitPrice !== undefined ||
          price !== undefined
        ) {
          lineItems.push({
            ...(description !== undefined ? { description } : {}),
            ...(quantity !== undefined ? { quantity } : {}),
            ...(unitPrice !== undefined ? { unitPrice } : {}),
            ...(price !== undefined ? { price } : {}),
          });
        }
      }
    }
  }

  const vendorName = firstNonEmptyString(
    summaryFields['VENDOR_NAME'],
    vendorCandidate,
    vendorFromNameField,
  );
  const vendorNormalized = vendorName ? normalizeVendorName(vendorName) : undefined;
  const totalAmount =
    parseOptionalFiniteNumber(summaryFields['TOTAL'] ?? totalCandidateText) ??
    parseOptionalFiniteNumber(summaryFields['AMOUNT_DUE'] ?? amountDueText) ??
    parseOptionalFiniteNumber(summaryFields['SUBTOTAL'] ?? subtotalText);
  const taxAmount = parseOptionalFiniteNumber(summaryFields['TAX'] ?? summaryFields['TOTAL_TAX']);
  const invoiceNumber = firstNonEmptyString(
    summaryFields['INVOICE_RECEIPT_ID'],
    summaryFields['INVOICE_ID'],
    summaryFields['RECEIPT_ID'],
  );
  const issueDate = firstNonEmptyString(
    summaryFields['INVOICE_RECEIPT_DATE'],
    summaryFields['DATE'],
  );
  const dueDate = firstNonEmptyString(
    summaryFields['DUE_DATE'],
    summaryFields['PAYMENT_DUE_DATE'],
  );

  const currency =
    detectedCurrency ??
    inferCurrencyFromAmountText(summaryFields['TOTAL'] ?? totalCandidateText) ??
    inferCurrencyFromAmountText(summaryFields['AMOUNT_DUE'] ?? amountDueText) ??
    inferCurrencyFromAmountText(summaryFields['SUBTOTAL'] ?? subtotalText);

  const summaryLines = Object.entries(summaryFields).map(([key, value]) => `${key}: ${value}`);
  if (summaryLines.length > 0) {
    rawSections.push(`[Campos clave]\n${summaryLines.join('\n')}`);
  }

  if (lineItems.length > 0) {
    const formattedItems = lineItems.map((item, index) => {
      const parts: string[] = [];
      if (item.description) {
        parts.push(item.description);
      }
      if (item.quantity) {
        parts.push(`Cantidad: ${item.quantity}`);
      }
      if (item.unitPrice !== undefined) {
        parts.push(`Precio unitario: ${item.unitPrice}`);
      }
      if (item.price !== undefined) {
        parts.push(`Importe: ${item.price}`);
      }
      return `${index + 1}. ${parts.join(' | ')}`;
    });
    rawSections.push(`[Partidas]\n${formattedItems.join('\n')}`);
  }

  const blockLines: string[] = [];
  for (const expenseDoc of expenseDocuments) {
    for (const block of expenseDoc.Blocks ?? []) {
      if (block.BlockType === 'LINE') {
        const lineText = readOptionalTrimmedString(block.Text);
        if (lineText) {
          blockLines.push(lineText);
        }
      }
    }
  }
  if (blockLines.length > 0) {
    rawSections.push(`[Lineas OCR]\n${blockLines.join('\n')}`);
  }

  return {
    rawText: rawSections.join('\n\n'),
    pageCount: resolvePositivePageCount(response.DocumentMetadata?.Pages),
    ...(vendorName !== undefined ? { vendorName } : {}),
    ...(vendorNormalized ? { vendorNormalized } : {}),
    ...(currency !== undefined ? { currency } : {}),
    ...(totalAmount !== undefined ? { totalAmount } : {}),
    ...(taxAmount !== undefined ? { taxAmount } : {}),
    ...(invoiceNumber !== undefined ? { invoiceNumber } : {}),
    ...(issueDate !== undefined ? { issueDate } : {}),
    ...(dueDate !== undefined ? { dueDate } : {}),
    lineItems,
    summaryFields,
  };
}

/**
 * Extrae el texto de bloques LINE desde DetectDocumentTextResponse de Amazon Textract.
 */
export function extractTextractLinesText(response: DetectDocumentTextResponse): ExtractedOcrData {
  const lines: string[] = [];
  for (const block of response.Blocks ?? []) {
    if (block.BlockType === 'LINE') {
      const lineText = readOptionalTrimmedString(block.Text);
      if (lineText) {
        lines.push(lineText);
      }
    }
  }

  return {
    rawText: lines.join('\n'),
    pageCount: resolvePositivePageCount(response.DocumentMetadata?.Pages),
    lineItems: [],
    summaryFields: {},
  };
}

/**
 * Concatena los bloques de texto devueltos por Amazon Bedrock Converse.
 */
export function extractConverseText(output: ConverseCommandOutput): string {
  const contentBlocks = output.output?.message?.content ?? [];
  const textParts: string[] = [];

  for (const block of contentBlocks) {
    if ('text' in block && typeof block.text === 'string' && block.text.length > 0) {
      textParts.push(block.text);
    }
  }

  return textParts.join('\n').trim();
}

/**
 * Lee y sanea el consumo de tokens reportado por Bedrock Converse.
 */
export function extractConverseTokenUsage(
  output: ConverseCommandOutput,
): ConverseTokenUsageSummary {
  return {
    inputTokens: sanitizeNonNegativeInt(output.usage?.inputTokens),
    outputTokens: sanitizeNonNegativeInt(output.usage?.outputTokens),
  };
}

/**
 * Parsea la salida del fallback multimodal PDF en Bedrock Converse.
 */
export function parseMultimodalPdfExtractionResponse(
  rawText: string,
): ParsedMultimodalPdfResult {
  const payload = extractJsonPayload(rawText);
  const normalized = parseFastNormalizationResponse(rawText);

  let extractedText = typeof rawText === 'string' ? rawText.trim() : '';
  if (isPlainRecord(payload) && typeof payload.rawText === 'string') {
    const jsonRawText = payload.rawText.trim();
    if (jsonRawText.length > 0) {
      extractedText = jsonRawText;
    }
  }

  return {
    extractedText,
    normalized,
  };
}

/**
 * Combina metadatos de Textract, normalizacion rapida (Nova Lite) y auditoria profunda (Nova Pro).
 * Prioriza los montos numericos exactos de Textract para totalAmount y taxAmount.
 */
export function mergeDocumentMetadata(input: MergeDocumentMetadataInput): MergedDocumentMetadata {
  const { ocrData, fastNormalization, auditResponse, existingVendorName, existingCurrency } = input;

  const vendorName = firstNonEmptyString(
    fastNormalization?.vendorName,
    ocrData?.vendorName,
    existingVendorName,
  );
  const derivedVendorNormalized = vendorName ? normalizeVendorName(vendorName) : '';
  const fallbackVendorNormalized = firstNonEmptyString(
    fastNormalization?.vendorNormalized,
    ocrData?.vendorNormalized,
  );
  const vendorNormalized =
    derivedVendorNormalized ||
    (fallbackVendorNormalized ? normalizeVendorName(fallbackVendorNormalized) : '');

  const currency =
    normalizeCurrencyCode(ocrData?.currency) ??
    normalizeCurrencyCode(fastNormalization?.currency) ??
    normalizeCurrencyCode(existingCurrency) ??
    'USD';

  const totalAmount = pickFiniteNumber(ocrData?.totalAmount, fastNormalization?.totalAmount);
  const taxAmount = pickFiniteNumber(ocrData?.taxAmount, fastNormalization?.taxAmount);
  const invoiceNumber = firstNonEmptyString(ocrData?.invoiceNumber, fastNormalization?.invoiceNumber);
  const issueDate = firstNonEmptyString(ocrData?.issueDate, fastNormalization?.issueDate);
  const dueDate = firstNonEmptyString(ocrData?.dueDate, fastNormalization?.dueDate);
  const renewalDate = firstNonEmptyString(
    auditResponse?.renewalDate,
    fastNormalization?.renewalDate,
  );
  const contractMonthlyCap = pickPositiveFiniteNumber(
    auditResponse?.contractMonthlyCap,
    fastNormalization?.contractMonthlyCap,
  );
  const summary = firstNonEmptyString(auditResponse?.summary, fastNormalization?.summary);

  return {
    ...(vendorName !== undefined ? { vendorName } : {}),
    ...(vendorNormalized ? { vendorNormalized } : {}),
    currency,
    ...(totalAmount !== undefined ? { totalAmount } : {}),
    ...(taxAmount !== undefined ? { taxAmount } : {}),
    ...(invoiceNumber !== undefined ? { invoiceNumber } : {}),
    ...(issueDate !== undefined ? { issueDate } : {}),
    ...(dueDate !== undefined ? { dueDate } : {}),
    ...(renewalDate !== undefined ? { renewalDate } : {}),
    ...(contractMonthlyCap !== undefined ? { contractMonthlyCap } : {}),
    ...(summary !== undefined ? { summary } : {}),
  };
}

/**
 * Construye el prompt JSON estricto en espanol para normalizacion rapida con Amazon Nova Lite.
 */
export function buildFastNormalizationPrompt(
  documentType: SupportedDocumentType,
  ocrData: ExtractedOcrData,
): string {
  const docLabel = documentType === 'CONTRACT' ? 'CONTRATO' : 'FACTURA';
  const summaryJson =
    Object.keys(ocrData.summaryFields).length > 0
      ? JSON.stringify(ocrData.summaryFields, null, 2)
      : 'Sin campos estructurados previos';
  const itemsJson =
    ocrData.lineItems.length > 0
      ? JSON.stringify(ocrData.lineItems.slice(0, 25), null, 2)
      : 'Sin partidas estructuradas';
  const truncatedText = truncateText(ocrData.rawText, MAX_BEDROCK_PROMPT_TEXT_CHARS);

  return [
    'Eres un especialista en normalización documental financiera para PyMEs en México y Latinoamérica.',
    `Analiza el texto OCR de este documento de tipo ${docLabel} y devuelve ÚNICAMENTE un objeto JSON válido, sin bloques markdown ni texto adicional.`,
    'No inventes cifras ni fechas que no aparezcan explícitamente en el documento; si un dato falta, devuelve null.',
    '',
    'Esquema JSON obligatorio:',
    '{',
    '  "vendorName": "string o null (razón social del proveedor emisor)",',
    '  "currency": "código ISO de 3 letras en mayúsculas (ej. USD, MXN, EUR) o null",',
    '  "totalAmount": "número o null",',
    '  "taxAmount": "número o null",',
    '  "invoiceNumber": "string o null",',
    '  "issueDate": "string fecha YYYY-MM-DD o literal del documento, o null",',
    '  "dueDate": "string fecha YYYY-MM-DD o literal del documento, o null",',
    '  "renewalDate": "string fecha YYYY-MM-DD o literal de renovación contractual, o null",',
    '  "contractMonthlyCap": "número > 0 o null (tope mensual pactado si es contrato)",',
    '  "summary": "resumen ejecutivo en español de 1 a 3 líneas"',
    '}',
    '',
    'Campos OCR estructurados:',
    summaryJson,
    '',
    'Partidas OCR:',
    itemsJson,
    '',
    'Texto OCR completo:',
    truncatedText || 'Sin texto OCR disponible',
  ].join('\n');
}

/**
 * Construye el prompt JSON estricto en espanol para extraccion multimodal PDF en Amazon Bedrock Converse.
 */
export function buildMultimodalPdfExtractionPrompt(documentType: SupportedDocumentType): string {
  const docLabel = documentType === 'CONTRACT' ? 'CONTRATO' : 'FACTURA';

  return [
    'Eres un motor de extracción documental financiera y contractual de alta precisión.',
    `El archivo PDF adjunto corresponde a un documento de tipo ${docLabel}.`,
    'Extrae el texto legible completo del documento y normaliza los campos clave.',
    'Responde ÚNICAMENTE con un objeto JSON válido (sin bloques markdown ``` ni explicaciones adicionales).',
    'No inventes importes, fechas ni cláusulas; si un campo no existe en el PDF, usa null.',
    '',
    'Esquema JSON obligatorio:',
    '{',
    '  "rawText": "string con todo el texto extraído del PDF preservando cifras, fechas, partidas y cláusulas",',
    '  "vendorName": "string o null",',
    '  "currency": "código ISO de 3 letras (ej. USD, MXN, EUR) o null",',
    '  "totalAmount": "número o null",',
    '  "taxAmount": "número o null",',
    '  "invoiceNumber": "string o null",',
    '  "issueDate": "string o null",',
    '  "dueDate": "string o null",',
    '  "renewalDate": "string o null",',
    '  "contractMonthlyCap": "número > 0 o null (tope mensual pactado si aplica)",',
    '  "summary": "resumen ejecutivo claro en español de 1 a 3 líneas"',
    '}',
  ].join('\n');
}

/**
 * Construye el prompt JSON estricto en espanol para auditoria profunda con Amazon Nova Pro.
 */
export function buildDeepAuditPrompt(input: DeepAuditPromptInput): string {
  const docLabel = input.documentType === 'CONTRACT' ? 'CONTRATO' : 'FACTURA';
  const truncatedText = truncateText(input.rawText, MAX_BEDROCK_PROMPT_TEXT_CHARS);

  const contractsSection =
    input.applicableContracts.length > 0
      ? JSON.stringify(
          input.applicableContracts.slice(0, 5).map((contract) => ({
            id: contract.id,
            title: contract.title ?? null,
            status: contract.status ?? null,
            vendorName: contract.vendorName ?? null,
            currency: contract.currency ?? 'USD',
            contractMonthlyCap: contract.contractMonthlyCap ?? null,
            updatedAt: contract.updatedAt ?? contract.createdAt ?? null,
          })),
          null,
          2,
        )
      : 'Ningún contrato previo encontrado para este proveedor.';

  const crossCheckSection = input.crossCheckResult
    ? JSON.stringify(
        {
          matchedContractId: input.crossCheckResult.matchedContract?.id ?? null,
          matchedContractCap: input.crossCheckResult.matchedContract?.contractMonthlyCap ?? null,
          currencyMismatch: input.crossCheckResult.currencyMismatch,
          overchargeAmountUsd: input.crossCheckResult.overchargeAmountUsd ?? null,
          overchargePercent: input.crossCheckResult.overchargePercent ?? null,
          deterministicFindings: input.crossCheckResult.findings,
        },
        null,
        2,
      )
    : 'No ejecutado.';

  const focusInstructions =
    input.documentType === 'CONTRACT'
      ? 'Evalúa topes mensuales (contractMonthlyCap), renovación automática (AUTO_RENEWAL), penalizaciones de terminación anticipada o cláusulas leoninas (RISKY_CLAUSE), y datos críticos faltantes (MISSING_DATA).'
      : 'Evalúa sobrecobros frente al contrato vinculado (CONTRACT_OVERCHARGE), anomalías fiscales o de impuestos (TAX_MISMATCH), cargos no pactados o cláusulas riesgosas (RISKY_CLAUSE) y datos obligatorios faltantes (MISSING_DATA).';

  return [
    'Eres un auditor financiero y contractual senior para PyMEs (DocOps Copilot).',
    `Realiza una auditoría profunda sobre el siguiente documento de tipo ${docLabel}.`,
    focusInstructions,
    'Responde ÚNICAMENTE con un objeto JSON válido, sin markdown ni texto fuera del JSON.',
    '',
    'Esquema JSON obligatorio (compatible con parseAuditResponse):',
    '{',
    '  "riskScore": "entero entre 0 y 100",',
    '  "riskLevel": "LOW | MEDIUM | HIGH | CRITICAL",',
    '  "summary": "resumen ejecutivo en español de 2 a 4 líneas",',
    '  "contractMonthlyCap": "número > 0 o null (obligatorio extraerlo si el documento es un contrato con tope mensual)",',
    '  "renewalDate": "string YYYY-MM-DD o literal de renovación, o null",',
    '  "findings": [',
    '    {',
    '      "category": "DUPLICATE_INVOICE | CONTRACT_OVERCHARGE | RISKY_CLAUSE | AUTO_RENEWAL | TAX_MISMATCH | MISSING_DATA",',
    '      "severity": "LOW | MEDIUM | HIGH | CRITICAL",',
    '      "title": "título breve en español",',
    '      "explanation": "explicación precisa en español con montos o cláusulas concretas",',
    '      "evidenceQuote": "cita literal breve extraída del documento",',
    '      "estimatedImpactUsd": "número >= 0 o null",',
    '      "relatedContractId": "id del contrato relacionado o null",',
    '      "recommendedAction": "acción concreta recomendada en español"',
    '    }',
    '  ]',
    '}',
    '',
    'Metadatos consolidados:',
    JSON.stringify(input.metadata, null, 2),
    '',
    'Contratos candidatos del proveedor en cartera:',
    contractsSection,
    '',
    'Resultado determinístico previo (respeta estas cifras exactas sin contradecirlas):',
    crossCheckSection,
    '',
    'Texto del documento:',
    truncatedText || 'Sin texto disponible',
  ].join('\n');
}

/**
 * Determina si el resultado de auditoria amerita publicar una alerta ejecutiva en Amazon SNS.
 */
export function shouldTriggerRiskAlert(
  riskLevel: RiskLevel,
  findings: readonly NormalizedAuditFinding[],
): boolean {
  if (riskLevel === 'HIGH' || riskLevel === 'CRITICAL') {
    return true;
  }

  return findings.some((finding) => finding.category === 'CONTRACT_OVERCHARGE');
}

/**
 * Construye Subject y Message en espanol (sin emojis) para alertas SNS de documento duplicado.
 */
export function buildDuplicateAlertPayload(input: DuplicateAlertInput): SnsAlertPayload {
  const docTitle =
    firstNonEmptyString(input.title, input.fileName) ?? 'Documento sin titulo';
  const vendorDisplay = firstNonEmptyString(input.vendorName) ?? 'Proveedor no identificado';
  const currency = normalizeCurrencyCode(input.currency) ?? 'USD';
  const amountDisplay =
    typeof input.totalAmount === 'number' && Number.isFinite(input.totalAmount)
      ? formatMoneyForAlert(input.totalAmount, currency)
      : 'No especificado';
  const shortHash = input.fileHash.trim().slice(0, 12);
  const safeSavedUsd = Number.isFinite(input.cacheSavedUsd) && input.cacheSavedUsd >= 0
    ? input.cacheSavedUsd
    : 0;

  const subject = buildSnsSubject(`[DocOps] Posible pago duplicado: ${docTitle}`);

  const message = [
    'ALERTA FINOPS - POSIBLE DOCUMENTO DUPLICADO (CACHE SHA-256)',
    '',
    `Documento: ${docTitle} (${input.fileName})`,
    `ID documento nuevo: ${input.documentId}`,
    `ID documento original: ${input.originalDocumentId}`,
    `Proveedor: ${vendorDisplay}`,
    `Monto detectado: ${amountDisplay}`,
    `Huella SHA-256 (abreviada): ${shortHash}`,
    `Ahorro estimado al omitir OCR + LLM: $${safeSavedUsd.toFixed(4)} USD`,
    '',
    'Accion recomendada: Revisar en la bandeja de DocOps Copilot y evitar doble pago al proveedor.',
  ].join('\n');

  return { subject, message };
}

/**
 * Construye Subject y Message ejecutivo en espanol (sin emojis) para alertas SNS de riesgo alto o sobrecobro.
 */
export function buildRiskAlertPayload(input: RiskAlertInput): SnsAlertPayload {
  const safeScore = Math.min(100, Math.max(0, Math.round(input.riskScore)));
  const docTitle =
    firstNonEmptyString(input.title, input.fileName) ?? 'Documento sin titulo';
  const vendorDisplay = firstNonEmptyString(input.vendorName) ?? 'Proveedor no identificado';
  const currency = normalizeCurrencyCode(input.currency) ?? 'USD';
  const docKindLabel = input.documentType === 'CONTRACT' ? 'Contrato' : 'Factura';

  const totalDisplay =
    typeof input.totalAmount === 'number' && Number.isFinite(input.totalAmount)
      ? formatMoneyForAlert(input.totalAmount, currency)
      : 'No especificado';

  const capDisplay =
    typeof input.contractMonthlyCap === 'number' &&
    Number.isFinite(input.contractMonthlyCap) &&
    input.contractMonthlyCap > 0
      ? formatMoneyForAlert(input.contractMonthlyCap, currency)
      : 'No especificado';

  const subject = buildSnsSubject(
    `[DocOps] Riesgo ${input.riskLevel} (${safeScore}/100): ${docTitle}`,
  );

  const lines: string[] = [
    `ALERTA DE AUDITORIA DOCUMENTAL - RIESGO ${input.riskLevel} (${safeScore}/100)`,
    '',
    `Tipo: ${docKindLabel}`,
    `Documento: ${docTitle} (${input.fileName})`,
    `ID documento: ${input.documentId}`,
    `Proveedor: ${vendorDisplay}`,
    `Monto declarado: ${totalDisplay}`,
    `Tope mensual contractual: ${capDisplay}`,
  ];

  if (
    typeof input.overchargeAmountUsd === 'number' &&
    Number.isFinite(input.overchargeAmountUsd) &&
    input.overchargeAmountUsd > 0
  ) {
    const percentSuffix =
      typeof input.overchargePercent === 'number' && Number.isFinite(input.overchargePercent)
        ? ` (+${input.overchargePercent.toFixed(2)}%)`
        : '';
    lines.push(
      `Sobrecobro detectado: +${formatMoneyForAlert(input.overchargeAmountUsd, currency)}${percentSuffix}`,
    );
  }

  lines.push('');
  lines.push(`Resumen ejecutivo: ${input.summary}`);
  lines.push('');
  lines.push(`Hallazgos detectados (${input.findings.length}):`);

  if (input.findings.length === 0) {
    lines.push('- Sin hallazgos detallados adicionales.');
  } else {
    for (const finding of input.findings.slice(0, 10)) {
      const impactText =
        typeof finding.estimatedImpactUsd === 'number' &&
        Number.isFinite(finding.estimatedImpactUsd)
          ? ` | Impacto: $${finding.estimatedImpactUsd.toFixed(2)} USD`
          : '';
      lines.push(
        `- [${finding.severity}] [${finding.category}] ${finding.title}: ${finding.explanation}${impactText}`,
      );
      if (finding.recommendedAction) {
        lines.push(`  Accion recomendada: ${finding.recommendedAction}`);
      }
    }
  }

  lines.push('');
  lines.push('Requiere revision y decision RBAC de Direccion de Finanzas en DocOps Copilot.');

  return {
    subject,
    message: lines.join('\n'),
  };
}
