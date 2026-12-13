import type { DocOpsDocumentType } from './types';

export type DemoStepExpectation = 'PROCESSED' | 'PROCESSED_WITH_HASH' | 'DUPLICATE';

export type DemoStepOutcome =
  | 'waiting'
  | 'completed'
  | 'completed_duplicate'
  | 'unexpected'
  | 'failed';

export type DemoPhase =
  | 'PREFLIGHT'
  | 'REGISTERING'
  | 'UPLOADING'
  | 'PROCESSING'
  | 'DONE'
  | 'FAILED';

export interface DemoScenarioStep {
  readonly index: 1 | 2 | 3;
  readonly fileName: string;
  readonly publicPath: string;
  readonly documentType: DocOpsDocumentType;
  readonly title: string;
  readonly expectation: DemoStepExpectation;
  readonly description: string;
}

export interface DemoPreflightMatch {
  readonly fileName: string;
  readonly fileHash: string;
  readonly existingCount: number;
}

export interface DemoPreflightSummary {
  readonly hasExistingOriginals: boolean;
  readonly message: string;
}

export const DEMO_STEP_TIMEOUT_MS = 180_000;
export const DEMO_POLL_INTERVAL_MS = 1_500;
export const DEMO_FALLBACK_FETCH_EVERY_MS = 5_000;

export const DEMO_SCENARIO_STEPS: readonly DemoScenarioStep[] = [
  {
    index: 1,
    fileName: 'contrato-cloudhosting-latam.png',
    publicPath: '/demo-docs/contrato-cloudhosting-latam.png',
    documentType: 'CONTRACT',
    title: 'Contrato CloudHosting LATAM',
    expectation: 'PROCESSED',
    description:
      'Contrato marco con tope mensual de $1,200.00 USD, renovación automática y penalización por cancelación.',
  },
  {
    index: 2,
    fileName: 'factura-cloudhosting-sobrecobro.png',
    publicPath: '/demo-docs/factura-cloudhosting-sobrecobro.png',
    documentType: 'INVOICE',
    title: 'Factura CloudHosting CH-2026-0891',
    expectation: 'PROCESSED_WITH_HASH',
    description:
      'Factura de $1,550.00 USD que dispara el cruce automático contra contrato (+$350.00 USD / +29.17%).',
  },
  {
    index: 3,
    fileName: 'factura-cloudhosting-duplicada.png',
    publicPath: '/demo-docs/factura-cloudhosting-duplicada.png',
    documentType: 'INVOICE',
    title: 'Factura CloudHosting CH-2026-0891 (reenvío)',
    expectation: 'DUPLICATE',
    description:
      'Reenvío idéntico en bytes interceptado por huella SHA-256 antes de consumir Textract o Bedrock.',
  },
] as const;

const PROCESSED_TERMINAL_STATUSES = new Set(['PENDING_APPROVAL', 'APPROVED', 'REJECTED']);

/**
 * Evalúa si el documento en vivo ya cumplió la condición esperada para un paso del Kit Demo.
 */
export function evaluateDemoStep(
  step: Pick<DemoScenarioStep, 'expectation'>,
  doc: { readonly status?: string | null; readonly fileHash?: string | null } | null,
): DemoStepOutcome {
  if (!doc) {
    return 'waiting';
  }

  const normalizedStatus = typeof doc.status === 'string' ? doc.status.trim().toUpperCase() : '';
  if (!normalizedStatus) {
    return 'waiting';
  }

  if (normalizedStatus === 'FAILED') {
    return 'failed';
  }

  switch (step.expectation) {
    case 'PROCESSED': {
      if (PROCESSED_TERMINAL_STATUSES.has(normalizedStatus)) {
        return 'completed';
      }
      if (normalizedStatus === 'FLAGGED_DUPLICATE') {
        return 'completed_duplicate';
      }
      return 'waiting';
    }
    case 'PROCESSED_WITH_HASH': {
      if (PROCESSED_TERMINAL_STATUSES.has(normalizedStatus)) {
        const hasHash = typeof doc.fileHash === 'string' && doc.fileHash.trim().length > 0;
        return hasHash ? 'completed' : 'waiting';
      }
      if (normalizedStatus === 'FLAGGED_DUPLICATE') {
        return 'completed_duplicate';
      }
      return 'waiting';
    }
    case 'DUPLICATE': {
      if (normalizedStatus === 'FLAGGED_DUPLICATE') {
        return 'completed';
      }
      if (PROCESSED_TERMINAL_STATUSES.has(normalizedStatus)) {
        return 'unexpected';
      }
      return 'waiting';
    }
  }
}

/**
 * Calcula el digest SHA-256 en hexadecimal minúsculas (64 caracteres) usando Web Crypto.
 */
export async function computeSha256Hex(bytes: ArrayBuffer | Uint8Array): Promise<string> {
  const sourceView = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const copy = new Uint8Array(sourceView.byteLength);
  copy.set(sourceView);

  const digest = await globalThis.crypto.subtle.digest('SHA-256', copy);
  const digestBytes = new Uint8Array(digest);

  let hex = '';
  for (const byte of digestBytes) {
    hex += byte.toString(16).padStart(2, '0');
  }
  return hex;
}

/**
 * Resume las coincidencias previas detectadas durante el preflight SHA-256 del Kit Demo.
 */
export function summarizePreflight(matches: readonly DemoPreflightMatch[]): DemoPreflightSummary {
  const activeMatches = matches.filter((match) => match.existingCount > 0);
  if (activeMatches.length === 0) {
    return {
      hasExistingOriginals: false,
      message: '',
    };
  }

  const totalExisting = activeMatches.reduce((acc, match) => acc + match.existingCount, 0);
  const fileNames = activeMatches.map((match) => match.fileName).join(', ');

  return {
    hasExistingOriginals: true,
    message: `Ya existen ${totalExisting} documento(s) previo(s) en la bandeja con la misma huella SHA-256 (${fileNames}). Si decides continuar, al reenviarse serán marcados como duplicados (FLAGGED_DUPLICATE) sin volver a ejecutar OCR ni Bedrock.`,
  };
}

/**
 * Formatea una etiqueta ejecutiva en español del progreso actual del Kit Demo.
 */
export function formatDemoProgressLabel(
  stepIndex: number,
  total: number,
  phase: DemoPhase,
  uploadPercent?: number,
  statusLabel?: string,
): string {
  const safeTotal = Number.isFinite(total) && total > 0 ? Math.floor(total) : DEMO_SCENARIO_STEPS.length;
  const safeStep =
    Number.isFinite(stepIndex) && stepIndex > 0 ? Math.min(safeTotal, Math.floor(stepIndex)) : 1;
  const trimmedStatus = typeof statusLabel === 'string' ? statusLabel.trim() : '';

  switch (phase) {
    case 'PREFLIGHT':
      return trimmedStatus
        ? `Pre-chequeo: ${trimmedStatus}`
        : 'Verificando huellas SHA-256 previas en AppSync...';
    case 'REGISTERING':
      return `Paso ${safeStep}/${safeTotal} · Registrando documento en AppSync`;
    case 'UPLOADING': {
      if (typeof uploadPercent === 'number' && Number.isFinite(uploadPercent)) {
        const clamped = Math.min(100, Math.max(0, Math.round(uploadPercent)));
        return `Paso ${safeStep}/${safeTotal} · Subiendo a S3 (${clamped}%)`;
      }
      return `Paso ${safeStep}/${safeTotal} · Subiendo a S3`;
    }
    case 'PROCESSING':
      return trimmedStatus
        ? `Paso ${safeStep}/${safeTotal} · Procesando: ${trimmedStatus}`
        : `Paso ${safeStep}/${safeTotal} · Procesando en pipeline AWS`;
    case 'DONE':
      return trimmedStatus
        ? `Escenario demo completado (${safeTotal}/${safeTotal}) · ${trimmedStatus}`
        : `Escenario demo completado (${safeTotal}/${safeTotal})`;
    case 'FAILED':
      return trimmedStatus
        ? `Paso ${safeStep}/${safeTotal} · Error: ${trimmedStatus}`
        : `Paso ${safeStep}/${safeTotal} · Error en ejecución del escenario demo`;
  }
}
