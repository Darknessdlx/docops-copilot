import type { EventBridgeHandler } from 'aws-lambda';
import { BedrockRuntimeClient, ConverseCommand } from '@aws-sdk/client-bedrock-runtime';
import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { PublishCommand, SNSClient } from '@aws-sdk/client-sns';
import {
  AnalyzeExpenseCommand,
  DetectDocumentTextCommand,
  TextractClient,
} from '@aws-sdk/client-textract';
import { getAppSyncClient, type AppSyncDataClient } from '../shared/appsyncClient';
import {
  parseAuditResponse,
  parseFastNormalizationResponse,
  type ParsedFastNormalizationResult,
} from '../shared/bedrockParser';
import {
  calculateBedrockCallCostUsd,
  calculateCacheSavedUsd,
  calculateEstimatedAiCostUsd,
  type BedrockTokenUsage,
  type TextractOperationKind,
} from '../shared/costCalculator';
import {
  crossCheckInvoiceAgainstContracts,
  mergeAuditFindings,
  type ContractCrossCheckCandidate,
  type CrossCheckResult,
} from '../shared/crossCheck';
import { computeSha256Hex, parseDocumentS3Key } from '../shared/hashUtils';
import { DEFAULT_AWS_REGION, logStructured, resolveBedrockModels } from '../shared/runtimeConfig';
import { normalizeVendorName } from '../shared/vendorNormalizer';
import {
  MAX_BEDROCK_PDF_BYTES,
  MAX_RAW_TEXT_PREVIEW_CHARS,
  MAX_SNS_SUBJECT_CHARS,
  buildDeepAuditPrompt,
  buildDuplicateAlertPayload,
  buildFastNormalizationPrompt,
  buildMultimodalPdfExtractionPrompt,
  buildRiskAlertPayload,
  extractConverseText,
  extractConverseTokenUsage,
  extractTextractExpenseData,
  extractTextractLinesText,
  formatPipelineError,
  inferDocumentBootstrapMetadata,
  isPdfDocument,
  isUnsupportedDocumentError,
  mergeDocumentMetadata,
  parseMultimodalPdfExtractionResponse,
  sanitizeBedrockDocumentName,
  selectOriginalDuplicate,
  shouldTriggerRiskAlert,
  truncateText,
  type DuplicateCandidate,
  type ExtractedOcrData,
  type SnsAlertPayload,
  type SupportedDocumentType,
} from './pipelineHelpers';

/**
 * Detalle del evento Object Created emitido por Amazon S3 hacia Amazon EventBridge.
 */
export interface S3ObjectCreatedDetail {
  readonly bucket?: { readonly name?: string };
  readonly object?: { readonly key?: string; readonly size?: number; readonly etag?: string };
}

interface DocumentRecord {
  readonly id: string;
  readonly title?: string | null;
  readonly documentType?: SupportedDocumentType | null;
  readonly status?: string | null;
  readonly vendorName?: string | null;
  readonly vendorNormalized?: string | null;
  readonly currency?: string | null;
  readonly totalAmount?: number | null;
  readonly taxAmount?: number | null;
  readonly invoiceNumber?: string | null;
}

interface GraphQLErrorItem {
  readonly message?: string;
  readonly errorType?: string;
}

interface ExtractionResult {
  readonly ocrData: ExtractedOcrData;
  readonly extractionEngine: string;
  readonly textractOperation: TextractOperationKind;
  readonly textractPages: number;
  readonly multimodalNormalization?: ParsedFastNormalizationResult;
  readonly multimodalCallUsage?: BedrockTokenUsage;
}

const MAX_GSI_PAGES = 5;
const GSI_PAGE_LIMIT = 25;
const BOOTSTRAP_RETRY_DELAY_MS = 500;
const BEDROCK_CONVERSE_TIMEOUT_MS = 90_000;
const SYSTEM_ACTOR_EMAIL = 'system@docops.local';
const SYSTEM_ACTOR_ROLE = 'SYSTEM_PIPELINE';
const TERMINAL_DOCUMENT_STATUSES = new Set(['APPROVED', 'REJECTED', 'FLAGGED_DUPLICATE']);
const BEDROCK_INFERENCE_CONFIG = {
  maxTokens: 2048,
  temperature: 0.1,
  topP: 0.9,
} as const;

const awsRegion = process.env.AWS_REGION?.trim() || DEFAULT_AWS_REGION;
const s3Client = new S3Client({ region: awsRegion });
const textractClient = new TextractClient({ region: awsRegion });
const bedrockClient = new BedrockRuntimeClient({ region: awsRegion, maxAttempts: 2 });
const snsClient = new SNSClient({ region: awsRegion });

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function assertNoGraphQLErrors(
  errors: readonly GraphQLErrorItem[] | undefined,
  operation: string,
): void {
  if (!errors || errors.length === 0) {
    return;
  }

  const details = errors
    .map((err) => err.message?.trim() || err.errorType?.trim() || 'Error GraphQL desconocido')
    .join('; ');
  throw new Error(`Error GraphQL en ${operation}: ${details}`);
}

async function publishSnsAlertSafe(
  payload: SnsAlertPayload,
  context: { readonly documentId: string; readonly stage: string },
): Promise<void> {
  const topicArn = process.env.ALERT_TOPIC_ARN?.trim();
  if (!topicArn) {
    logStructured('WARN', {
      function: 'process-document',
      stage: 'SNS_ALERT_SKIPPED',
      reason: 'ALERT_TOPIC_ARN no configurado',
      documentId: context.documentId,
      triggerStage: context.stage,
    });
    return;
  }

  try {
    const response = await snsClient.send(
      new PublishCommand({
        TopicArn: topicArn,
        Subject: payload.subject.slice(0, MAX_SNS_SUBJECT_CHARS),
        Message: payload.message,
      }),
    );

    logStructured('INFO', {
      function: 'process-document',
      stage: 'SNS_ALERT_PUBLISHED',
      documentId: context.documentId,
      triggerStage: context.stage,
      messageId: response.MessageId ?? '',
    });
  } catch (error: unknown) {
    const formatted = formatPipelineError(error);
    logStructured('WARN', {
      function: 'process-document',
      stage: 'SNS_ALERT_FAILED',
      documentId: context.documentId,
      triggerStage: context.stage,
      errorName: formatted.errorName,
      errorMessage: formatted.errorMessage,
    });
  }
}

async function getOrBootstrapDocument(
  client: AppSyncDataClient,
  documentId: string,
  s3Key: string,
  fileName: string,
): Promise<{
  readonly document: DocumentRecord;
  readonly documentType: SupportedDocumentType;
  readonly title: string;
}> {
  let getResult = await client.models.Document.get({ id: documentId });
  assertNoGraphQLErrors(getResult.errors, 'Document.get');
  let documentRecord: DocumentRecord | null = getResult.data;

  if (documentRecord === null) {
    await delay(BOOTSTRAP_RETRY_DELAY_MS);
    getResult = await client.models.Document.get({ id: documentId });
    assertNoGraphQLErrors(getResult.errors, 'Document.get(retry)');
    documentRecord = getResult.data;
  }

  const bootstrap = inferDocumentBootstrapMetadata(fileName);

  if (documentRecord === null) {
    const createResult = await client.models.Document.create({
      id: documentId,
      title: bootstrap.title,
      fileName,
      s3Key,
      mimeType: bootstrap.mimeType,
      documentType: bootstrap.documentType,
      status: 'UPLOADED',
      currency: 'USD',
      cacheHit: false,
    });
    assertNoGraphQLErrors(createResult.errors, 'Document.create');
    if (!createResult.data) {
      throw new Error(`Document.create no devolvio datos para ${documentId}.`);
    }
    documentRecord = createResult.data;
  }

  const documentType: SupportedDocumentType =
    documentRecord.documentType === 'CONTRACT' || documentRecord.documentType === 'INVOICE'
      ? documentRecord.documentType
      : bootstrap.documentType;
  const title = documentRecord.title?.trim() || bootstrap.title;

  return {
    document: documentRecord,
    documentType,
    title,
  };
}

async function downloadS3ObjectBytes(bucketName: string, s3Key: string): Promise<Uint8Array> {
  const response = await s3Client.send(
    new GetObjectCommand({
      Bucket: bucketName,
      Key: s3Key,
    }),
  );
  const bytes = response.Body ? await response.Body.transformToByteArray() : undefined;
  if (!bytes || bytes.byteLength === 0) {
    throw new Error(`El objeto S3 ${s3Key} en el bucket ${bucketName} esta vacio.`);
  }
  return bytes;
}

async function queryDocumentsByFileHash(
  client: AppSyncDataClient,
  fileHash: string,
): Promise<readonly DuplicateCandidate[]> {
  const matches: DuplicateCandidate[] = [];
  let nextToken: string | null | undefined;

  for (let page = 0; page < MAX_GSI_PAGES; page += 1) {
    const result = await client.models.Document.listDocumentsByFileHash(
      { fileHash },
      {
        limit: GSI_PAGE_LIMIT,
        ...(nextToken ? { nextToken } : {}),
      },
    );
    assertNoGraphQLErrors(result.errors, 'Document.listDocumentsByFileHash');
    matches.push(...result.data);
    nextToken = result.nextToken;
    if (!nextToken) {
      break;
    }
  }

  return matches;
}

async function queryContractsByVendorNormalized(
  client: AppSyncDataClient,
  vendorNormalized: string,
  excludeDocumentId: string,
): Promise<readonly ContractCrossCheckCandidate[]> {
  const contracts: ContractCrossCheckCandidate[] = [];
  let nextToken: string | null | undefined;

  for (let page = 0; page < MAX_GSI_PAGES; page += 1) {
    const result = await client.models.Document.listDocumentsByVendorNormalized(
      { vendorNormalized },
      {
        limit: GSI_PAGE_LIMIT,
        ...(nextToken ? { nextToken } : {}),
      },
    );
    assertNoGraphQLErrors(result.errors, 'Document.listDocumentsByVendorNormalized');
    for (const item of result.data) {
      if (item.documentType === 'CONTRACT' && item.id !== excludeDocumentId) {
        contracts.push(item);
      }
    }
    nextToken = result.nextToken;
    if (!nextToken) {
      break;
    }
  }

  return contracts;
}

async function handleDuplicateDocument(params: {
  readonly client: AppSyncDataClient;
  readonly documentId: string;
  readonly documentTitle: string;
  readonly fileName: string;
  readonly documentType: SupportedDocumentType;
  readonly documentRecord: DocumentRecord;
  readonly original: DuplicateCandidate;
  readonly fileHash: string;
  readonly startedAt: number;
}): Promise<void> {
  const {
    client,
    documentId,
    documentTitle,
    fileName,
    documentType,
    documentRecord,
    original,
    fileHash,
    startedAt,
  } = params;

  const cacheSavedUsd = calculateCacheSavedUsd(documentType);
  const vendorName = documentRecord.vendorName?.trim() || original.vendorName?.trim() || undefined;
  const vendorNormalized =
    documentRecord.vendorNormalized?.trim() ||
    original.vendorNormalized?.trim() ||
    (vendorName ? normalizeVendorName(vendorName) : undefined) ||
    undefined;
  const totalAmount =
    typeof documentRecord.totalAmount === 'number' && Number.isFinite(documentRecord.totalAmount)
      ? documentRecord.totalAmount
      : typeof original.totalAmount === 'number' && Number.isFinite(original.totalAmount)
        ? original.totalAmount
        : undefined;
  const currency = documentRecord.currency?.trim() || original.currency?.trim() || 'USD';
  const processingMs = Math.max(0, Math.round(Date.now() - startedAt));
  const originalLabel = original.title?.trim() || original.id;
  const summary = `Documento duplicado detectado por huella SHA-256 (${fileHash.slice(0, 12)}...). Coincide con "${originalLabel}" (${original.id}); bloqueado antes de OCR o LLM con ahorro estimado de $${cacheSavedUsd.toFixed(4)} USD.`;

  const dupUpdateResult = await client.models.Document.update({
    id: documentId,
    status: 'FLAGGED_DUPLICATE',
    fileHash,
    cacheHit: true,
    duplicateOfDocumentId: original.id,
    ...(vendorName ? { vendorName } : {}),
    ...(vendorNormalized ? { vendorNormalized } : {}),
    ...(totalAmount !== undefined ? { totalAmount } : {}),
    currency,
    riskLevel: 'CRITICAL',
    riskScore: 95,
    estimatedAiCostUsd: 0,
    extractionEngine: 'SHA256_CACHE',
    modelUsed: 'SHA256_CACHE',
    processingMs,
    summary,
  });
  assertNoGraphQLErrors(dupUpdateResult.errors, 'Document.update(FLAGGED_DUPLICATE)');

  const findingResult = await client.models.AuditFinding.create({
    documentId,
    category: 'DUPLICATE_INVOICE',
    severity: 'CRITICAL',
    title: 'Documento duplicado detectado por huella SHA-256',
    explanation: `El archivo cargado coincide byte a byte con el documento "${originalLabel}" (${original.id}) y fue interceptado antes de consumir Textract o Amazon Bedrock.`,
    evidenceQuote: `SHA-256: ${fileHash} | Documento original: ${original.id}`,
    ...(totalAmount !== undefined && totalAmount >= 0 ? { estimatedImpactUsd: totalAmount } : {}),
    recommendedAction:
      'Rechazar el documento duplicado y verificar que no exista un pago previo o en tramite.',
  });
  assertNoGraphQLErrors(findingResult.errors, 'AuditFinding.create(DUPLICATE_INVOICE)');

  const eventResult = await client.models.AuditEvent.create({
    documentId,
    actorEmail: SYSTEM_ACTOR_EMAIL,
    actorRole: SYSTEM_ACTOR_ROLE,
    action: 'DUPLICATE_DETECTED',
    details: `Coincidencia exacta SHA-256 con ${original.id}; ahorro IA $${cacheSavedUsd.toFixed(4)} USD.`,
  });
  assertNoGraphQLErrors(eventResult.errors, 'AuditEvent.create(DUPLICATE_DETECTED)');

  const metricResult = await client.models.TelemetryMetric.create({
    operation: 'CACHE_DEDUP',
    modelId: 'SHA256_CACHE',
    latencyMs: processingMs,
    inputTokens: 0,
    outputTokens: 0,
    estimatedCostUsd: 0,
    cacheSavedUsd,
  });
  assertNoGraphQLErrors(metricResult.errors, 'TelemetryMetric.create(CACHE_DEDUP)');

  const alertPayload = buildDuplicateAlertPayload({
    documentId,
    originalDocumentId: original.id,
    fileName,
    title: documentTitle,
    vendorName: vendorName ?? null,
    totalAmount: totalAmount ?? null,
    currency,
    fileHash,
    cacheSavedUsd,
  });
  await publishSnsAlertSafe(alertPayload, { documentId, stage: 'DUPLICATE_FLAGGED' });

  logStructured('INFO', {
    function: 'process-document',
    stage: 'DUPLICATE_FLAGGED',
    documentId,
    duplicateOfDocumentId: original.id,
    fileHash,
    cacheSavedUsd,
    latencyMs: processingMs,
  });
}

async function extractDocumentContent(params: {
  readonly client: AppSyncDataClient;
  readonly documentId: string;
  readonly fileName: string;
  readonly documentType: SupportedDocumentType;
  readonly bytes: Uint8Array;
  readonly reasoningModelId: string;
}): Promise<ExtractionResult> {
  const { client, documentId, fileName, documentType, bytes, reasoningModelId } = params;

  try {
    if (documentType === 'INVOICE') {
      const expenseResponse = await textractClient.send(
        new AnalyzeExpenseCommand({
          Document: { Bytes: bytes },
        }),
      );
      const ocrData = extractTextractExpenseData(expenseResponse);
      return {
        ocrData,
        extractionEngine: 'TEXTRACT_ANALYZE_EXPENSE',
        textractOperation: 'ANALYZE_EXPENSE',
        textractPages: ocrData.pageCount,
      };
    }

    const detectResponse = await textractClient.send(
      new DetectDocumentTextCommand({
        Document: { Bytes: bytes },
      }),
    );
    const ocrData = extractTextractLinesText(detectResponse);
    return {
      ocrData,
      extractionEngine: 'TEXTRACT_DETECT_TEXT',
      textractOperation: 'DETECT_DOCUMENT_TEXT',
      textractPages: ocrData.pageCount,
    };
  } catch (textractError: unknown) {
    if (!isUnsupportedDocumentError(textractError)) {
      throw textractError;
    }

    if (!isPdfDocument(bytes)) {
      throw new Error(
        `Textract rechazo el formato de "${fileName}" y el archivo no posee firma valida PDF para fallback multimodal.`,
      );
    }

    if (bytes.byteLength > MAX_BEDROCK_PDF_BYTES) {
      throw new Error(
        `El archivo PDF (${bytes.byteLength} bytes) excede el limite de ${MAX_BEDROCK_PDF_BYTES} bytes para fallback multimodal en Bedrock.`,
      );
    }

    logStructured('INFO', {
      function: 'process-document',
      stage: 'TEXTRACT_FALLBACK_PDF',
      documentId,
      fileName,
      bytesLength: bytes.byteLength,
      modelId: reasoningModelId,
    });

    const pdfStartedAt = Date.now();
    const pdfOutput = await bedrockClient.send(
      new ConverseCommand({
        modelId: reasoningModelId,
        messages: [
          {
            role: 'user',
            content: [
              {
                document: {
                  format: 'pdf',
                  name: sanitizeBedrockDocumentName(fileName),
                  source: { bytes },
                },
              },
              {
                text: buildMultimodalPdfExtractionPrompt(documentType),
              },
            ],
          },
        ],
        inferenceConfig: BEDROCK_INFERENCE_CONFIG,
      }),
      { abortSignal: AbortSignal.timeout(BEDROCK_CONVERSE_TIMEOUT_MS) },
    );

    const pdfLatencyMs = Math.max(0, Math.round(Date.now() - pdfStartedAt));
    const pdfRawText = extractConverseText(pdfOutput);
    const pdfTokenUsage = extractConverseTokenUsage(pdfOutput);
    const pdfParsed = parseMultimodalPdfExtractionResponse(pdfRawText);
    const pdfCallUsage: BedrockTokenUsage = {
      modelId: reasoningModelId,
      inputTokens: pdfTokenUsage.inputTokens,
      outputTokens: pdfTokenUsage.outputTokens,
    };
    const pdfCostUsd = calculateBedrockCallCostUsd(pdfCallUsage);

    const metricResult = await client.models.TelemetryMetric.create({
      operation: 'PDF_MULTIMODAL_EXTRACT',
      modelId: reasoningModelId,
      latencyMs: pdfLatencyMs,
      inputTokens: pdfTokenUsage.inputTokens,
      outputTokens: pdfTokenUsage.outputTokens,
      estimatedCostUsd: pdfCostUsd,
      cacheSavedUsd: 0,
    });
    assertNoGraphQLErrors(metricResult.errors, 'TelemetryMetric.create(PDF_MULTIMODAL_EXTRACT)');

    const ocrData: ExtractedOcrData = {
      rawText: pdfParsed.extractedText,
      pageCount: 1,
      ...(pdfParsed.normalized.vendorName !== undefined
        ? { vendorName: pdfParsed.normalized.vendorName }
        : {}),
      ...(pdfParsed.normalized.vendorNormalized !== undefined
        ? { vendorNormalized: pdfParsed.normalized.vendorNormalized }
        : {}),
      ...(pdfParsed.normalized.currency !== undefined
        ? { currency: pdfParsed.normalized.currency }
        : {}),
      ...(pdfParsed.normalized.totalAmount !== undefined
        ? { totalAmount: pdfParsed.normalized.totalAmount }
        : {}),
      ...(pdfParsed.normalized.taxAmount !== undefined
        ? { taxAmount: pdfParsed.normalized.taxAmount }
        : {}),
      ...(pdfParsed.normalized.invoiceNumber !== undefined
        ? { invoiceNumber: pdfParsed.normalized.invoiceNumber }
        : {}),
      ...(pdfParsed.normalized.issueDate !== undefined
        ? { issueDate: pdfParsed.normalized.issueDate }
        : {}),
      ...(pdfParsed.normalized.dueDate !== undefined
        ? { dueDate: pdfParsed.normalized.dueDate }
        : {}),
      lineItems: [],
      summaryFields: {},
    };

    return {
      ocrData,
      extractionEngine: 'BEDROCK_MULTIMODAL_PDF',
      textractOperation: 'NONE',
      textractPages: 0,
      multimodalNormalization: pdfParsed.normalized,
      multimodalCallUsage: pdfCallUsage,
    };
  }
}

async function runFastNormalization(params: {
  readonly client: AppSyncDataClient;
  readonly documentId: string;
  readonly documentType: SupportedDocumentType;
  readonly ocrData: ExtractedOcrData;
  readonly fastModelId: string;
}): Promise<{
  readonly result?: ParsedFastNormalizationResult;
  readonly callUsage?: BedrockTokenUsage;
}> {
  const { client, documentId, documentType, ocrData, fastModelId } = params;
  const liteStartedAt = Date.now();
  let liteLatencyMs = 0;
  let parsedFast: ParsedFastNormalizationResult;
  let callUsage: BedrockTokenUsage;

  try {
    const prompt = buildFastNormalizationPrompt(documentType, ocrData);
    const liteOutput = await bedrockClient.send(
      new ConverseCommand({
        modelId: fastModelId,
        messages: [
          {
            role: 'user',
            content: [{ text: prompt }],
          },
        ],
        inferenceConfig: BEDROCK_INFERENCE_CONFIG,
      }),
      { abortSignal: AbortSignal.timeout(BEDROCK_CONVERSE_TIMEOUT_MS) },
    );

    liteLatencyMs = Math.max(0, Math.round(Date.now() - liteStartedAt));
    const liteRawText = extractConverseText(liteOutput);
    const liteUsage = extractConverseTokenUsage(liteOutput);
    parsedFast = parseFastNormalizationResponse(liteRawText);
    callUsage = {
      modelId: fastModelId,
      inputTokens: liteUsage.inputTokens,
      outputTokens: liteUsage.outputTokens,
    };
  } catch (error: unknown) {
    const formatted = formatPipelineError(error);
    logStructured('WARN', {
      function: 'process-document',
      stage: 'FAST_NORMALIZATION_DEGRADED',
      documentId,
      modelId: fastModelId,
      errorName: formatted.errorName,
      errorMessage: formatted.errorMessage,
      latencyMs: Math.max(0, Math.round(Date.now() - liteStartedAt)),
    });
    return {};
  }

  const liteCostUsd = calculateBedrockCallCostUsd(callUsage);
  const metricResult = await client.models.TelemetryMetric.create({
    operation: 'DOCUMENT_NORMALIZE',
    modelId: fastModelId,
    latencyMs: liteLatencyMs,
    inputTokens: callUsage.inputTokens ?? 0,
    outputTokens: callUsage.outputTokens ?? 0,
    estimatedCostUsd: liteCostUsd,
    cacheSavedUsd: 0,
  });
  assertNoGraphQLErrors(metricResult.errors, 'TelemetryMetric.create(DOCUMENT_NORMALIZE)');

  return {
    result: parsedFast,
    callUsage,
  };
}

async function persistFailureSafe(params: {
  readonly client: AppSyncDataClient | undefined;
  readonly documentId: string;
  readonly lastStage: string;
  readonly errorName: string;
  readonly errorMessage: string;
  readonly processingMs: number;
}): Promise<void> {
  const { client, documentId, lastStage, errorName, errorMessage, processingMs } = params;

  try {
    const appSyncClient = client ?? (await getAppSyncClient());
    const failureSummary = truncateText(
      `Error en etapa ${lastStage}: ${errorMessage}`,
      300,
    );

    const failedUpdateResult = await appSyncClient.models.Document.update({
      id: documentId,
      status: 'FAILED',
      summary: failureSummary,
      processingMs,
    });
    assertNoGraphQLErrors(failedUpdateResult.errors, 'Document.update(FAILED)');

    const failedEventResult = await appSyncClient.models.AuditEvent.create({
      documentId,
      actorEmail: SYSTEM_ACTOR_EMAIL,
      actorRole: SYSTEM_ACTOR_ROLE,
      action: 'PIPELINE_FAILED',
      details: truncateText(`${lastStage}: [${errorName}] ${errorMessage}`, 500),
    });
    assertNoGraphQLErrors(failedEventResult.errors, 'AuditEvent.create(PIPELINE_FAILED)');
  } catch (persistError: unknown) {
    const formattedPersistError = formatPipelineError(persistError);
    logStructured('WARN', {
      function: 'process-document',
      stage: 'FAILED_STATUS_PERSIST_ERROR',
      documentId,
      lastStage,
      errorName: formattedPersistError.errorName,
      errorMessage: formattedPersistError.errorMessage,
    });
  }
}

/**
 * Pipeline completo de auditoria documental disparado por Amazon EventBridge ante cargas en S3.
 */
export const handler: EventBridgeHandler<'Object Created', S3ObjectCreatedDetail, void> = async (
  event,
) => {
  const startedAt = Date.now();
  const parsedKey = parseDocumentS3Key(event.detail?.object?.key);
  const bucketName = event.detail?.bucket?.name?.trim() ?? '';

  if (!parsedKey || !bucketName) {
    logStructured('WARN', {
      function: 'process-document',
      stage: 'IGNORED_S3_KEY',
      s3Key: event.detail?.object?.key ?? '',
      bucketName,
      latencyMs: Math.max(0, Math.round(Date.now() - startedAt)),
    });
    return;
  }

  const { documentId, fileName, s3Key } = parsedKey;
  const { fastModelId, reasoningModelId } = resolveBedrockModels(process.env);
  let client: AppSyncDataClient | undefined;
  let lastStage = 'BOOTSTRAP_DOCUMENT';

  try {
    client = await getAppSyncClient();

    const { document: documentRecord, documentType, title: documentTitle } =
      await getOrBootstrapDocument(client, documentId, s3Key, fileName);

    if (documentRecord.status && TERMINAL_DOCUMENT_STATUSES.has(documentRecord.status)) {
      logStructured('INFO', {
        function: 'process-document',
        stage: 'SKIPPED_TERMINAL_STATUS',
        documentId,
        status: documentRecord.status,
        latencyMs: Math.max(0, Math.round(Date.now() - startedAt)),
      });
      return;
    }

    lastStage = 'HASH_CHECKING';
    const hashStatusResult = await client.models.Document.update({
      id: documentId,
      status: 'HASH_CHECKING',
    });
    assertNoGraphQLErrors(hashStatusResult.errors, 'Document.update(HASH_CHECKING)');

    const bytes = await downloadS3ObjectBytes(bucketName, s3Key);
    const fileHash = computeSha256Hex(bytes);

    const hashMatches = await queryDocumentsByFileHash(client, fileHash);
    const originalDuplicate = selectOriginalDuplicate(hashMatches, documentId);

    if (originalDuplicate !== undefined) {
      lastStage = 'DUPLICATE_FLAGGED';
      await handleDuplicateDocument({
        client,
        documentId,
        documentTitle,
        fileName,
        documentType,
        documentRecord,
        original: originalDuplicate,
        fileHash,
        startedAt,
      });
      return;
    }

    lastStage = 'EXTRACTING_OCR';
    const ocrStatusResult = await client.models.Document.update({
      id: documentId,
      status: 'EXTRACTING_OCR',
      fileHash,
    });
    assertNoGraphQLErrors(ocrStatusResult.errors, 'Document.update(EXTRACTING_OCR)');

    const extraction = await extractDocumentContent({
      client,
      documentId,
      fileName,
      documentType,
      bytes,
      reasoningModelId,
    });

    const { ocrData, extractionEngine, textractOperation, textractPages } = extraction;
    const rawTextPreview = truncateText(ocrData.rawText, MAX_RAW_TEXT_PREVIEW_CHARS);
    const bedrockCalls: BedrockTokenUsage[] = [];
    if (extraction.multimodalCallUsage) {
      bedrockCalls.push(extraction.multimodalCallUsage);
    }

    lastStage = 'AUDITING_AI';
    const auditStatusResult = await client.models.Document.update({
      id: documentId,
      status: 'AUDITING_AI',
      extractionEngine,
      rawTextPreview,
    });
    assertNoGraphQLErrors(auditStatusResult.errors, 'Document.update(AUDITING_AI)');

    let fastNormalization = extraction.multimodalNormalization;
    let fastModelRan = false;

    if (extractionEngine !== 'BEDROCK_MULTIMODAL_PDF' && ocrData.rawText.trim().length > 0) {
      const fastOutcome = await runFastNormalization({
        client,
        documentId,
        documentType,
        ocrData,
        fastModelId,
      });
      if (fastOutcome.result) {
        fastNormalization = fastOutcome.result;
      }
      if (fastOutcome.callUsage) {
        bedrockCalls.push(fastOutcome.callUsage);
        fastModelRan = true;
      }
    }

    const preliminaryMetadata = mergeDocumentMetadata({
      ocrData,
      fastNormalization,
      existingVendorName: documentRecord.vendorName,
      existingCurrency: documentRecord.currency,
    });

    let applicableContracts: readonly ContractCrossCheckCandidate[] = [];
    let crossCheckResult: CrossCheckResult | undefined;

    if (documentType === 'INVOICE' && preliminaryMetadata.vendorNormalized) {
      applicableContracts = await queryContractsByVendorNormalized(
        client,
        preliminaryMetadata.vendorNormalized,
        documentId,
      );
      crossCheckResult = crossCheckInvoiceAgainstContracts(
        {
          id: documentId,
          title: documentTitle,
          invoiceNumber: preliminaryMetadata.invoiceNumber ?? documentRecord.invoiceNumber,
          vendorName: preliminaryMetadata.vendorName ?? documentRecord.vendorName,
          vendorNormalized: preliminaryMetadata.vendorNormalized,
          currency: preliminaryMetadata.currency,
          totalAmount: preliminaryMetadata.totalAmount ?? documentRecord.totalAmount,
          taxAmount: preliminaryMetadata.taxAmount ?? documentRecord.taxAmount,
        },
        applicableContracts,
      );
    }

    const deepPrompt = buildDeepAuditPrompt({
      documentType,
      metadata: preliminaryMetadata,
      rawText: ocrData.rawText,
      applicableContracts,
      ...(crossCheckResult ? { crossCheckResult } : {}),
    });

    const proStartedAt = Date.now();
    const proOutput = await bedrockClient.send(
      new ConverseCommand({
        modelId: reasoningModelId,
        messages: [
          {
            role: 'user',
            content: [{ text: deepPrompt }],
          },
        ],
        inferenceConfig: BEDROCK_INFERENCE_CONFIG,
      }),
      { abortSignal: AbortSignal.timeout(BEDROCK_CONVERSE_TIMEOUT_MS) },
    );
    const proLatencyMs = Math.max(0, Math.round(Date.now() - proStartedAt));
    const proRawText = extractConverseText(proOutput);
    const proTokenUsage = extractConverseTokenUsage(proOutput);

    const parsedAudit = parseAuditResponse(proRawText);
    const finalAudit = mergeAuditFindings(parsedAudit, crossCheckResult?.findings ?? []);
    const finalMetadata = mergeDocumentMetadata({
      ocrData,
      fastNormalization,
      auditResponse: finalAudit,
      existingVendorName: documentRecord.vendorName,
      existingCurrency: documentRecord.currency,
    });

    const proCallUsage: BedrockTokenUsage = {
      modelId: reasoningModelId,
      inputTokens: proTokenUsage.inputTokens,
      outputTokens: proTokenUsage.outputTokens,
    };
    bedrockCalls.push(proCallUsage);

    const totalCostBreakdown = calculateEstimatedAiCostUsd({
      bedrockCalls,
      textractOperation,
      textractPages,
    });
    const auditOnlyCostBreakdown = calculateEstimatedAiCostUsd({
      bedrockCalls: [proCallUsage],
      textractOperation,
      textractPages,
    });

    const modelUsed =
      fastModelRan && fastModelId !== reasoningModelId
        ? `${fastModelId} + ${reasoningModelId}`
        : reasoningModelId;
    const processingMs = Math.max(0, Math.round(Date.now() - startedAt));
    const finalSummary = finalMetadata.summary ?? finalAudit.summary;

    const extractedPayload = {
      documentType,
      extractionEngine,
      metadata: finalMetadata,
      lineItems: ocrData.lineItems,
      summaryFields: ocrData.summaryFields,
      crossCheck: crossCheckResult
        ? {
            matchedContractId: crossCheckResult.matchedContract?.id ?? null,
            currencyMismatch: crossCheckResult.currencyMismatch,
            overchargeAmountUsd: crossCheckResult.overchargeAmountUsd ?? null,
            overchargePercent: crossCheckResult.overchargePercent ?? null,
          }
        : null,
      audit: {
        riskScore: finalAudit.riskScore,
        riskLevel: finalAudit.riskLevel,
        findingsCount: finalAudit.findings.length,
        usedFallback: finalAudit.usedFallback,
      },
      tokens: {
        inputTokens: totalCostBreakdown.totalInputTokens,
        outputTokens: totalCostBreakdown.totalOutputTokens,
      },
    };

    lastStage = 'PERSIST_AUDIT_RESULTS';
    const finalUpdateResult = await client.models.Document.update({
      id: documentId,
      status: 'PENDING_APPROVAL',
      fileHash,
      cacheHit: false,
      ...(finalMetadata.vendorName !== undefined ? { vendorName: finalMetadata.vendorName } : {}),
      ...(finalMetadata.vendorNormalized !== undefined
        ? { vendorNormalized: finalMetadata.vendorNormalized }
        : {}),
      currency: finalMetadata.currency,
      ...(finalMetadata.totalAmount !== undefined
        ? { totalAmount: finalMetadata.totalAmount }
        : {}),
      ...(finalMetadata.taxAmount !== undefined ? { taxAmount: finalMetadata.taxAmount } : {}),
      ...(finalMetadata.invoiceNumber !== undefined
        ? { invoiceNumber: finalMetadata.invoiceNumber }
        : {}),
      ...(finalMetadata.issueDate !== undefined ? { issueDate: finalMetadata.issueDate } : {}),
      ...(finalMetadata.dueDate !== undefined ? { dueDate: finalMetadata.dueDate } : {}),
      ...(finalMetadata.renewalDate !== undefined
        ? { renewalDate: finalMetadata.renewalDate }
        : {}),
      ...(finalMetadata.contractMonthlyCap !== undefined
        ? { contractMonthlyCap: finalMetadata.contractMonthlyCap }
        : {}),
      riskScore: finalAudit.riskScore,
      riskLevel: finalAudit.riskLevel,
      summary: finalSummary,
      extractedJson: JSON.stringify(extractedPayload),
      rawTextPreview,
      extractionEngine,
      modelUsed,
      processingMs,
      estimatedAiCostUsd: totalCostBreakdown.totalCostUsd,
    });
    assertNoGraphQLErrors(finalUpdateResult.errors, 'Document.update(PENDING_APPROVAL)');

    for (const finding of finalAudit.findings) {
      const findingResult = await client.models.AuditFinding.create({
        documentId,
        category: finding.category,
        severity: finding.severity,
        title: finding.title,
        explanation: finding.explanation,
        ...(finding.evidenceQuote !== undefined ? { evidenceQuote: finding.evidenceQuote } : {}),
        ...(finding.estimatedImpactUsd !== undefined
          ? { estimatedImpactUsd: finding.estimatedImpactUsd }
          : {}),
        ...(finding.relatedContractId !== undefined
          ? { relatedContractId: finding.relatedContractId }
          : {}),
        ...(finding.recommendedAction !== undefined
          ? { recommendedAction: finding.recommendedAction }
          : {}),
      });
      assertNoGraphQLErrors(findingResult.errors, 'AuditFinding.create');
    }

    const auditEventResult = await client.models.AuditEvent.create({
      documentId,
      actorEmail: SYSTEM_ACTOR_EMAIL,
      actorRole: SYSTEM_ACTOR_ROLE,
      action: 'AI_AUDIT_COMPLETED',
      details: `Auditoria completada (${finalAudit.riskLevel}, puntaje ${finalAudit.riskScore}/100, ${finalAudit.findings.length} hallazgo(s), costo IA $${totalCostBreakdown.totalCostUsd.toFixed(4)} USD).`,
    });
    assertNoGraphQLErrors(auditEventResult.errors, 'AuditEvent.create(AI_AUDIT_COMPLETED)');

    const auditMetricResult = await client.models.TelemetryMetric.create({
      operation: 'DOCUMENT_AUDIT',
      modelId: reasoningModelId,
      latencyMs: proLatencyMs,
      inputTokens: proTokenUsage.inputTokens,
      outputTokens: proTokenUsage.outputTokens,
      estimatedCostUsd: auditOnlyCostBreakdown.totalCostUsd,
      cacheSavedUsd: 0,
    });
    assertNoGraphQLErrors(auditMetricResult.errors, 'TelemetryMetric.create(DOCUMENT_AUDIT)');

    if (shouldTriggerRiskAlert(finalAudit.riskLevel, finalAudit.findings)) {
      const riskAlertPayload = buildRiskAlertPayload({
        documentId,
        title: documentTitle,
        fileName,
        documentType,
        vendorName: finalMetadata.vendorName ?? null,
        currency: finalMetadata.currency,
        totalAmount: finalMetadata.totalAmount ?? null,
        contractMonthlyCap:
          finalMetadata.contractMonthlyCap ??
          crossCheckResult?.matchedContract?.contractMonthlyCap ??
          null,
        riskScore: finalAudit.riskScore,
        riskLevel: finalAudit.riskLevel,
        summary: finalSummary,
        findings: finalAudit.findings,
        ...(crossCheckResult?.overchargeAmountUsd !== undefined
          ? { overchargeAmountUsd: crossCheckResult.overchargeAmountUsd }
          : {}),
        ...(crossCheckResult?.overchargePercent !== undefined
          ? { overchargePercent: crossCheckResult.overchargePercent }
          : {}),
      });
      await publishSnsAlertSafe(riskAlertPayload, { documentId, stage: 'AI_AUDIT_COMPLETED' });
    }

    logStructured('INFO', {
      function: 'process-document',
      stage: 'AI_AUDIT_COMPLETED',
      documentId,
      documentType,
      extractionEngine,
      modelUsed,
      riskScore: finalAudit.riskScore,
      riskLevel: finalAudit.riskLevel,
      findingsCount: finalAudit.findings.length,
      estimatedAiCostUsd: totalCostBreakdown.totalCostUsd,
      matchedContractId: crossCheckResult?.matchedContract?.id ?? null,
      overchargeAmountUsd: crossCheckResult?.overchargeAmountUsd ?? null,
      latencyMs: processingMs,
    });
  } catch (error: unknown) {
    const formatted = formatPipelineError(error);
    const processingMs = Math.max(0, Math.round(Date.now() - startedAt));

    await persistFailureSafe({
      client,
      documentId,
      lastStage,
      errorName: formatted.errorName,
      errorMessage: formatted.errorMessage,
      processingMs,
    });

    logStructured('ERROR', {
      function: 'process-document',
      stage: 'PIPELINE_FAILED',
      documentId,
      lastStage,
      errorName: formatted.errorName,
      errorMessage: formatted.errorMessage,
      latencyMs: processingMs,
    });
  }
};
