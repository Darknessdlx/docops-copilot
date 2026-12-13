import { getDataClient } from './amplifyClient';
import {
  DEMO_FALLBACK_FETCH_EVERY_MS,
  DEMO_POLL_INTERVAL_MS,
  DEMO_SCENARIO_STEPS,
  DEMO_STEP_TIMEOUT_MS,
  computeSha256Hex,
  evaluateDemoStep,
  formatDemoProgressLabel,
  type DemoPhase,
  type DemoPreflightMatch,
  type DemoScenarioStep,
  type DemoStepOutcome,
} from './demoKit';
import { createDocumentAndUpload } from './documentUpload';
import { formatAiCostUsd, formatLatencyMs, getDocumentStatusLabel } from './formatters';
import type { DocOpsDocument } from './types';

export interface DemoAsset {
  readonly step: DemoScenarioStep;
  readonly blob: Blob;
  readonly fileHash: string;
}

export interface DemoStepState {
  readonly step: DemoScenarioStep;
  readonly status: 'pending' | 'running' | 'completed' | 'duplicate' | 'unexpected' | 'failed';
  readonly documentId?: string;
  readonly detail?: string;
}

export interface DemoRunState {
  readonly phase: DemoPhase;
  readonly activeStepIndex: number;
  readonly label: string;
  readonly uploadPercent?: number;
  readonly stepStates: readonly DemoStepState[];
  readonly errorMessage?: string;
}

export interface RunDemoScenarioOptions {
  readonly uploadedByEmail: string;
  readonly readLiveDocument: (documentId: string) => DocOpsDocument | null;
  readonly onProgress: (state: DemoRunState) => void;
  readonly signal?: AbortSignal;
}

export interface DemoScenarioResult {
  readonly ok: boolean;
  readonly finalState: DemoRunState;
  readonly errorMessage?: string;
}

interface GraphQLErrorItem {
  readonly message?: string;
  readonly errorType?: string;
}

interface HashIndexRecord {
  readonly id: string;
  readonly status?: string | null;
}

interface DocumentGetSnapshot {
  readonly id: string;
  readonly status?: string | null;
  readonly fileHash?: string | null;
  readonly summary?: string | null;
  readonly processingMs?: number | null;
  readonly estimatedAiCostUsd?: number | null;
}

interface DocumentReadModel {
  listDocumentsByFileHash: (
    input: { readonly fileHash: string },
    options?: { readonly limit?: number; readonly nextToken?: string },
  ) => Promise<{
    readonly data: readonly HashIndexRecord[];
    readonly nextToken?: string | null;
    readonly errors?: readonly GraphQLErrorItem[];
  }>;
  get: (identifier: { readonly id: string }) => Promise<{
    readonly data: DocumentGetSnapshot | null;
    readonly errors?: readonly GraphQLErrorItem[];
  }>;
}

interface WaitStepResult {
  readonly outcome: Exclude<DemoStepOutcome, 'waiting'> | 'timeout';
  readonly doc: DocumentGetSnapshot | null;
  readonly elapsedMs: number;
}

const PREFLIGHT_PAGE_LIMIT = 25;
const PREFLIGHT_MAX_PAGES = 4;

function createAbortError(message = 'Espera del escenario demo cancelada por el usuario.'): Error {
  const error = new Error(message);
  error.name = 'AbortError';
  return error;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw createAbortError();
  }
}

export function isAbortError(error: unknown): boolean {
  if (error instanceof Error && error.name === 'AbortError') {
    return true;
  }
  if (typeof error === 'object' && error !== null && 'name' in error) {
    return error.name === 'AbortError';
  }
  return false;
}

function extractErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    const trimmed = error.message.trim();
    return trimmed.length > 0 ? trimmed : error.name;
  }
  if (typeof error === 'string') {
    const trimmed = error.trim();
    return trimmed.length > 0 ? trimmed : 'Error inesperado';
  }
  return 'Error inesperado durante la ejecución en AWS';
}

function formatGraphQLErrors(errors: readonly GraphQLErrorItem[]): string {
  const parts = errors
    .map((err) => err.message?.trim() || err.errorType?.trim() || 'Error GraphQL desconocido')
    .filter((msg) => msg.length > 0);
  return parts.length > 0 ? parts.join('; ') : 'Error desconocido en AWS AppSync';
}

function waitWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(createAbortError());
  }

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);

    const onAbort = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      reject(createAbortError());
    };

    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function fetchDocumentSnapshotSafe(
  documentModel: DocumentReadModel,
  documentId: string,
): Promise<DocumentGetSnapshot | null> {
  try {
    const result = await documentModel.get({ id: documentId });
    if (result.errors && result.errors.length > 0) {
      return null;
    }
    return result.data;
  } catch {
    return null;
  }
}

function buildCompletedStepDetail(
  step: DemoScenarioStep,
  doc: DocumentGetSnapshot | null,
  elapsedMs: number,
): string {
  const latencyLabel = formatLatencyMs(doc?.processingMs ?? elapsedMs);
  if (step.expectation === 'DUPLICATE') {
    const aiCostLabel = formatAiCostUsd(doc?.estimatedAiCostUsd ?? 0);
    return `Duplicado interceptado por caché SHA-256 (costo IA ${aiCostLabel} · ${latencyLabel})`;
  }
  const statusLabel = getDocumentStatusLabel(doc?.status);
  const aiCostPart =
    typeof doc?.estimatedAiCostUsd === 'number' && Number.isFinite(doc.estimatedAiCostUsd)
      ? ` · costo IA ${formatAiCostUsd(doc.estimatedAiCostUsd)}`
      : '';
  return `${statusLabel} (${latencyLabel}${aiCostPart})`;
}

async function waitForDemoStep(params: {
  readonly step: DemoScenarioStep;
  readonly stepNumber: number;
  readonly totalSteps: number;
  readonly documentId: string;
  readonly documentModel: DocumentReadModel;
  readonly readLiveDocument: (documentId: string) => DocOpsDocument | null;
  readonly onStatusLabel: (statusLabel: string) => void;
  readonly signal?: AbortSignal;
}): Promise<WaitStepResult> {
  const { step, documentId, documentModel, readLiveDocument, onStatusLabel, signal } = params;
  const startedAt = Date.now();
  let lastFallbackFetchAt = startedAt;
  let lastSeenDoc: DocumentGetSnapshot | null = null;
  let lastNotifiedStatus = '';

  while (Date.now() - startedAt < DEMO_STEP_TIMEOUT_MS) {
    throwIfAborted(signal);

    const liveDoc = readLiveDocument(documentId);
    let currentDoc: DocumentGetSnapshot | null = liveDoc ?? lastSeenDoc;
    let outcome = evaluateDemoStep(step, currentDoc);

    if (outcome === 'waiting' && Date.now() - lastFallbackFetchAt >= DEMO_FALLBACK_FETCH_EVERY_MS) {
      const fetchedDoc = await fetchDocumentSnapshotSafe(documentModel, documentId);
      throwIfAborted(signal);
      lastFallbackFetchAt = Date.now();
      if (fetchedDoc !== null) {
        currentDoc = fetchedDoc;
        outcome = evaluateDemoStep(step, currentDoc);
      }
    }

    if (currentDoc !== null) {
      lastSeenDoc = currentDoc;
      const statusLabel = currentDoc.status
        ? getDocumentStatusLabel(currentDoc.status)
        : 'En espera';
      if (statusLabel !== lastNotifiedStatus) {
        lastNotifiedStatus = statusLabel;
        onStatusLabel(statusLabel);
      }
    }

    if (outcome !== 'waiting') {
      return {
        outcome,
        doc: currentDoc,
        elapsedMs: Date.now() - startedAt,
      };
    }

    const remainingMs = DEMO_STEP_TIMEOUT_MS - (Date.now() - startedAt);
    if (remainingMs <= 0) {
      break;
    }

    await waitWithAbort(Math.min(DEMO_POLL_INTERVAL_MS, remainingMs), signal);
  }

  return {
    outcome: 'timeout',
    doc: lastSeenDoc,
    elapsedMs: Date.now() - startedAt,
  };
}

/**
 * Descarga secuencialmente los activos PNG reales de `public/demo-docs/` y calcula su SHA-256.
 */
export async function fetchDemoAssets(signal?: AbortSignal): Promise<readonly DemoAsset[]> {
  const assets: DemoAsset[] = [];

  for (const step of DEMO_SCENARIO_STEPS) {
    throwIfAborted(signal);

    const response = await fetch(step.publicPath, signal ? { signal } : {});
    if (!response.ok) {
      throw new Error(
        `No se pudo cargar el archivo demo "${step.fileName}" desde ${step.publicPath} (HTTP ${response.status}).`,
      );
    }

    const blob = await response.blob();
    if (blob.size <= 0) {
      throw new Error(`El archivo demo "${step.fileName}" está vacío.`);
    }

    const bytes = await blob.arrayBuffer();
    throwIfAborted(signal);

    const fileHash = await computeSha256Hex(bytes);
    assets.push({ step, blob, fileHash });
  }

  return assets;
}

/**
 * Verifica secuencialmente en AppSync/DynamoDB (`listDocumentsByFileHash`) si existen copias previas no fallidas.
 */
export async function runDemoPreflight(
  assets: readonly DemoAsset[],
): Promise<readonly DemoPreflightMatch[]> {
  const client = getDataClient();
  const documentModel: DocumentReadModel = client.models.Document;
  const countByHash = new Map<string, number>();
  const matches: DemoPreflightMatch[] = [];

  for (const asset of assets) {
    let existingCount = countByHash.get(asset.fileHash);

    if (existingCount === undefined) {
      let count = 0;
      let nextToken: string | undefined;

      for (let page = 0; page < PREFLIGHT_MAX_PAGES; page += 1) {
        const result = await documentModel.listDocumentsByFileHash(
          { fileHash: asset.fileHash },
          {
            limit: PREFLIGHT_PAGE_LIMIT,
            ...(nextToken ? { nextToken } : {}),
          },
        );

        if (result.errors && result.errors.length > 0) {
          throw new Error(
            `Error al verificar duplicados previos en AppSync: ${formatGraphQLErrors(result.errors)}`,
          );
        }

        for (const item of result.data) {
          if (item.status !== 'FAILED') {
            count += 1;
          }
        }

        const nextPageToken = typeof result.nextToken === 'string' ? result.nextToken.trim() : '';
        if (nextPageToken.length === 0) {
          break;
        }
        nextToken = nextPageToken;
      }

      existingCount = count;
      countByHash.set(asset.fileHash, existingCount);
    }

    if (existingCount > 0) {
      matches.push({
        fileName: asset.step.fileName,
        fileHash: asset.fileHash,
        existingCount,
      });
    }
  }

  return matches;
}

/**
 * Ejecuta de manera estrictamente secuencial (sin ejecucion paralela) los 3 archivos demo reales
 * contra S3, EventBridge, Textract, Bedrock y AppSync, garantizando el orden para probar el cache SHA-256.
 */
export async function runDemoScenario(
  assets: readonly DemoAsset[],
  options: RunDemoScenarioOptions,
): Promise<DemoScenarioResult> {
  const stepStates: DemoStepState[] = assets.map((asset) => ({
    step: asset.step,
    status: 'pending',
  }));

  const buildSnapshot = (params: {
    readonly phase: DemoPhase;
    readonly activeStepIndex: number;
    readonly label: string;
    readonly uploadPercent?: number;
    readonly errorMessage?: string;
  }): DemoRunState => ({
    phase: params.phase,
    activeStepIndex: params.activeStepIndex,
    label: params.label,
    ...(params.uploadPercent !== undefined ? { uploadPercent: params.uploadPercent } : {}),
    stepStates: [...stepStates],
    ...(params.errorMessage !== undefined ? { errorMessage: params.errorMessage } : {}),
  });

  if (assets.length === 0) {
    const emptyError = 'No hay activos demo cargados para iniciar el escenario.';
    const finalState = buildSnapshot({
      phase: 'FAILED',
      activeStepIndex: 0,
      label: formatDemoProgressLabel(1, 1, 'FAILED'),
      errorMessage: emptyError,
    });
    options.onProgress(finalState);
    return { ok: false, finalState, errorMessage: emptyError };
  }

  const totalSteps = assets.length;
  const client = getDataClient();
  const documentModel: DocumentReadModel = client.models.Document;

  for (let idx = 0; idx < totalSteps; idx += 1) {
    throwIfAborted(options.signal);

    const asset = assets[idx];
    if (!asset) {
      continue;
    }

    const { step } = asset;
    const stepNumber = idx + 1;

    stepStates[idx] = {
      step,
      status: 'running',
      detail: 'Registrando documento en AWS AppSync...',
    };
    options.onProgress(
      buildSnapshot({
        phase: 'REGISTERING',
        activeStepIndex: idx,
        label: formatDemoProgressLabel(stepNumber, totalSteps, 'REGISTERING'),
      }),
    );

    let documentId = '';
    try {
      const uploadResult = await createDocumentAndUpload({
        file: asset.blob,
        fileName: step.fileName,
        mimeTypeHint: 'image/png',
        documentType: step.documentType,
        title: step.title,
        uploadedByEmail: options.uploadedByEmail,
        onProgress: (update) => {
          if (options.signal?.aborted) {
            return;
          }

          if (update.phase === 'REGISTERING') {
            options.onProgress(
              buildSnapshot({
                phase: 'REGISTERING',
                activeStepIndex: idx,
                label: formatDemoProgressLabel(stepNumber, totalSteps, 'REGISTERING'),
              }),
            );
            return;
          }

          if (update.phase === 'UPLOADING') {
            stepStates[idx] = {
              step,
              status: 'running',
              detail:
                update.percent !== undefined
                  ? `Subiendo archivo PNG a S3 (${update.percent}%)...`
                  : 'Subiendo archivo PNG a Amazon S3...',
            };
            options.onProgress(
              buildSnapshot({
                phase: 'UPLOADING',
                activeStepIndex: idx,
                label: formatDemoProgressLabel(
                  stepNumber,
                  totalSteps,
                  'UPLOADING',
                  update.percent,
                ),
                ...(update.percent !== undefined ? { uploadPercent: update.percent } : {}),
              }),
            );
            return;
          }

          stepStates[idx] = {
            step,
            status: 'running',
            detail: 'Archivo en S3; esperando activación del pipeline AWS...',
          };
          options.onProgress(
            buildSnapshot({
              phase: 'PROCESSING',
              activeStepIndex: idx,
              label: formatDemoProgressLabel(
                stepNumber,
                totalSteps,
                'PROCESSING',
                undefined,
                getDocumentStatusLabel('UPLOADED'),
              ),
              uploadPercent: 100,
            }),
          );
        },
      });
      documentId = uploadResult.documentId;
    } catch (uploadError: unknown) {
      if (isAbortError(uploadError) || options.signal?.aborted) {
        throw createAbortError();
      }

      const detail = extractErrorMessage(uploadError);
      stepStates[idx] = {
        step,
        status: 'failed',
        detail,
      };
      const errorMessage = `No se pudo iniciar el paso ${stepNumber}/${totalSteps} (${step.title}): ${detail}`;
      const finalState = buildSnapshot({
        phase: 'FAILED',
        activeStepIndex: idx,
        label: formatDemoProgressLabel(stepNumber, totalSteps, 'FAILED'),
        errorMessage,
      });
      options.onProgress(finalState);
      return { ok: false, finalState, errorMessage };
    }

    throwIfAborted(options.signal);

    stepStates[idx] = {
      step,
      status: 'running',
      documentId,
      detail: 'En cola de EventBridge y Textract/Bedrock...',
    };
    options.onProgress(
      buildSnapshot({
        phase: 'PROCESSING',
        activeStepIndex: idx,
        label: formatDemoProgressLabel(
          stepNumber,
          totalSteps,
          'PROCESSING',
          undefined,
          getDocumentStatusLabel('UPLOADED'),
        ),
      }),
    );

    const waitResult = await waitForDemoStep({
      step,
      stepNumber,
      totalSteps,
      documentId,
      documentModel,
      readLiveDocument: options.readLiveDocument,
      signal: options.signal,
      onStatusLabel: (statusLabel) => {
        stepStates[idx] = {
          step,
          status: 'running',
          documentId,
          detail: `Procesando en AWS: ${statusLabel}`,
        };
        options.onProgress(
          buildSnapshot({
            phase: 'PROCESSING',
            activeStepIndex: idx,
            label: formatDemoProgressLabel(
              stepNumber,
              totalSteps,
              'PROCESSING',
              undefined,
              statusLabel,
            ),
          }),
        );
      },
    });

    if (waitResult.outcome === 'completed') {
      stepStates[idx] = {
        step,
        status: 'completed',
        documentId,
        detail: buildCompletedStepDetail(step, waitResult.doc, waitResult.elapsedMs),
      };
      continue;
    }

    if (waitResult.outcome === 'completed_duplicate') {
      stepStates[idx] = {
        step,
        status: 'duplicate',
        documentId,
        detail: 'Marcado como duplicado por huella SHA-256 ya existente en DynamoDB.',
      };
      continue;
    }

    if (waitResult.outcome === 'unexpected') {
      const observedStatus = getDocumentStatusLabel(waitResult.doc?.status);
      const detail = `Se esperaba estado Duplicado detectado, pero AWS concluyó en "${observedStatus}".`;
      stepStates[idx] = {
        step,
        status: 'unexpected',
        documentId,
        detail,
      };
      const errorMessage = `Resultado inesperado en paso ${stepNumber}/${totalSteps} (${step.title}): ${detail}`;
      const finalState = buildSnapshot({
        phase: 'FAILED',
        activeStepIndex: idx,
        label: formatDemoProgressLabel(stepNumber, totalSteps, 'FAILED'),
        errorMessage,
      });
      options.onProgress(finalState);
      return { ok: false, finalState, errorMessage };
    }

    const failureDetail =
      waitResult.outcome === 'timeout'
        ? `Tiempo de espera agotado (${formatLatencyMs(DEMO_STEP_TIMEOUT_MS)}) esperando respuesta del pipeline AWS.`
        : waitResult.doc?.summary?.trim() || 'El pipeline serverless de AWS reportó estado Error.';

    stepStates[idx] = {
      step,
      status: 'failed',
      documentId,
      detail: failureDetail,
    };

    const errorMessage = `El paso ${stepNumber}/${totalSteps} (${step.title}) falló: ${failureDetail}`;
    const finalState = buildSnapshot({
      phase: 'FAILED',
      activeStepIndex: idx,
      label: formatDemoProgressLabel(stepNumber, totalSteps, 'FAILED'),
      errorMessage,
    });
    options.onProgress(finalState);
    return { ok: false, finalState, errorMessage };
  }

  const finalState = buildSnapshot({
    phase: 'DONE',
    activeStepIndex: totalSteps - 1,
    label: formatDemoProgressLabel(totalSteps, totalSteps, 'DONE'),
  });
  options.onProgress(finalState);
  return { ok: true, finalState };
}
