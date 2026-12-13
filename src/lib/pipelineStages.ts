import type { DocOpsDocumentStatus, DocOpsRiskLevel } from './types';

export type PipelineStepKey = 'UPLOADED' | 'HASH' | 'OCR' | 'AUDIT' | 'FINAL';

export type PipelineStepState = 'complete' | 'active' | 'pending' | 'skipped' | 'failed';

export type PipelineFinalVariant = 'ok' | 'warn' | 'critical' | 'neutral';

export interface PipelineStep {
  readonly key: PipelineStepKey;
  readonly label: string;
  readonly state: PipelineStepState;
}

export interface PipelineStepperModel {
  readonly steps: readonly PipelineStep[];
  readonly finalLabel: string;
  readonly finalVariant: PipelineFinalVariant;
  readonly isProcessing: boolean;
  readonly isTerminal: boolean;
}

const STEP_BASE_DEFINITIONS: readonly {
  readonly key: Exclude<PipelineStepKey, 'FINAL'>;
  readonly label: string;
}[] = [
  { key: 'UPLOADED', label: 'Subido' },
  { key: 'HASH', label: 'Hash SHA-256' },
  { key: 'OCR', label: 'OCR Textract' },
  { key: 'AUDIT', label: 'Auditoría Bedrock' },
];

const ORDERED_STEP_KEYS: readonly PipelineStepKey[] = [
  'UPLOADED',
  'HASH',
  'OCR',
  'AUDIT',
  'FINAL',
];

const PROCESSING_STATUSES = new Set([
  'UPLOADED',
  'HASH_CHECKING',
  'EXTRACTING_OCR',
  'AUDITING_AI',
]);

const FAILED_STAGE_REGEX = /Error en etapa\s+([A-Za-z0-9_]+)/i;

const FAILED_STAGE_TO_KEY: Readonly<Record<string, PipelineStepKey>> = {
  BOOTSTRAP_DOCUMENT: 'UPLOADED',
  BOOTSTRAP: 'UPLOADED',
  UPLOADED: 'UPLOADED',
  HASH_CHECKING: 'HASH',
  DUPLICATE_FLAGGED: 'HASH',
  EXTRACTING_OCR: 'OCR',
  AUDITING_AI: 'AUDIT',
  PERSIST_AUDIT_RESULTS: 'AUDIT',
};

function makeSteps(
  states: readonly [
    PipelineStepState,
    PipelineStepState,
    PipelineStepState,
    PipelineStepState,
    PipelineStepState,
  ],
  finalLabel: string,
): readonly PipelineStep[] {
  return [
    { key: STEP_BASE_DEFINITIONS[0].key, label: STEP_BASE_DEFINITIONS[0].label, state: states[0] },
    { key: STEP_BASE_DEFINITIONS[1].key, label: STEP_BASE_DEFINITIONS[1].label, state: states[1] },
    { key: STEP_BASE_DEFINITIONS[2].key, label: STEP_BASE_DEFINITIONS[2].label, state: states[2] },
    { key: STEP_BASE_DEFINITIONS[3].key, label: STEP_BASE_DEFINITIONS[3].label, state: states[3] },
    { key: 'FINAL', label: finalLabel, state: states[4] },
  ];
}

/**
 * Extrae la etapa del pipeline donde ocurrió un fallo a partir de `Document.summary`.
 */
export function parseFailedStageFromSummary(
  summary: string | null | undefined,
): PipelineStepKey | null {
  if (typeof summary !== 'string' || summary.trim().length === 0) {
    return null;
  }

  const match = FAILED_STAGE_REGEX.exec(summary);
  if (!match || !match[1]) {
    return null;
  }

  const stageToken = match[1].trim().toUpperCase();
  return FAILED_STAGE_TO_KEY[stageToken] ?? null;
}

/**
 * Construye el modelo visual de 5 etapas del pipeline AWS para la tabla en vivo y el drawer.
 */
export function buildPipelineStepper(
  status: DocOpsDocumentStatus | string | null | undefined,
  summary?: string | null,
): PipelineStepperModel {
  const normalized = typeof status === 'string' ? status.trim().toUpperCase() : '';

  switch (normalized) {
    case 'UPLOADED':
      return {
        steps: makeSteps(['active', 'pending', 'pending', 'pending', 'pending'], 'En espera'),
        finalLabel: 'En espera',
        finalVariant: 'neutral',
        isProcessing: true,
        isTerminal: false,
      };
    case 'HASH_CHECKING':
      return {
        steps: makeSteps(['complete', 'active', 'pending', 'pending', 'pending'], 'En espera'),
        finalLabel: 'En espera',
        finalVariant: 'neutral',
        isProcessing: true,
        isTerminal: false,
      };
    case 'EXTRACTING_OCR':
      return {
        steps: makeSteps(['complete', 'complete', 'active', 'pending', 'pending'], 'En espera'),
        finalLabel: 'En espera',
        finalVariant: 'neutral',
        isProcessing: true,
        isTerminal: false,
      };
    case 'AUDITING_AI':
      return {
        steps: makeSteps(['complete', 'complete', 'complete', 'active', 'pending'], 'En espera'),
        finalLabel: 'En espera',
        finalVariant: 'neutral',
        isProcessing: true,
        isTerminal: false,
      };
    case 'PENDING_APPROVAL':
      return {
        steps: makeSteps(['complete', 'complete', 'complete', 'complete', 'complete'], 'Listo'),
        finalLabel: 'Listo',
        finalVariant: 'warn',
        isProcessing: false,
        isTerminal: true,
      };
    case 'APPROVED':
      return {
        steps: makeSteps(['complete', 'complete', 'complete', 'complete', 'complete'], 'Aprobado'),
        finalLabel: 'Aprobado',
        finalVariant: 'ok',
        isProcessing: false,
        isTerminal: true,
      };
    case 'REJECTED':
      return {
        steps: makeSteps(['complete', 'complete', 'complete', 'complete', 'complete'], 'Rechazado'),
        finalLabel: 'Rechazado',
        finalVariant: 'critical',
        isProcessing: false,
        isTerminal: true,
      };
    case 'FLAGGED_DUPLICATE':
      return {
        steps: makeSteps(['complete', 'complete', 'skipped', 'skipped', 'complete'], 'Duplicado'),
        finalLabel: 'Duplicado',
        finalVariant: 'critical',
        isProcessing: false,
        isTerminal: true,
      };
    case 'FAILED': {
      const failedKey = parseFailedStageFromSummary(summary);
      if (failedKey === null) {
        return {
          steps: makeSteps(['pending', 'pending', 'pending', 'pending', 'failed'], 'Error'),
          finalLabel: 'Error',
          finalVariant: 'critical',
          isProcessing: false,
          isTerminal: true,
        };
      }

      const failedIndex = ORDERED_STEP_KEYS.indexOf(failedKey);
      const states: [
        PipelineStepState,
        PipelineStepState,
        PipelineStepState,
        PipelineStepState,
        PipelineStepState,
      ] = ['pending', 'pending', 'pending', 'pending', 'pending'];

      for (let index = 0; index < ORDERED_STEP_KEYS.length; index += 1) {
        if (index < failedIndex) {
          states[index] = 'complete';
        } else if (index === failedIndex) {
          states[index] = 'failed';
        } else {
          states[index] = 'pending';
        }
      }

      return {
        steps: makeSteps(states, 'Error'),
        finalLabel: 'Error',
        finalVariant: 'critical',
        isProcessing: false,
        isTerminal: true,
      };
    }
    default:
      return {
        steps: makeSteps(['pending', 'pending', 'pending', 'pending', 'pending'], 'Sin estado'),
        finalLabel: 'Sin estado',
        finalVariant: 'neutral',
        isProcessing: false,
        isTerminal: false,
      };
  }
}

/**
 * Indica si el documento sigue en alguna etapa activa del pipeline asíncrono.
 */
export function isDocumentProcessing(
  status: DocOpsDocumentStatus | string | null | undefined,
): boolean {
  if (typeof status !== 'string') {
    return false;
  }
  return PROCESSING_STATUSES.has(status.trim().toUpperCase());
}

/**
 * Mapea el nivel de riesgo de un documento o hallazgo a su variante visual semántica.
 */
export function getRiskBadgeVariant(
  riskLevel: DocOpsRiskLevel | string | null | undefined,
): PipelineFinalVariant {
  const normalized = typeof riskLevel === 'string' ? riskLevel.trim().toUpperCase() : '';
  switch (normalized) {
    case 'LOW':
      return 'ok';
    case 'MEDIUM':
      return 'warn';
    case 'HIGH':
    case 'CRITICAL':
      return 'critical';
    default:
      return 'neutral';
  }
}
