import { useEffect, useRef, useState, type ReactElement } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  CopyCheck,
  Loader2,
  Play,
  Sparkles,
  StopCircle,
  XCircle,
} from 'lucide-react';
import {
  DEMO_SCENARIO_STEPS,
  formatDemoProgressLabel,
  summarizePreflight,
  type DemoPreflightMatch,
  type DemoPreflightSummary,
} from '../../lib/demoKit';
import {
  fetchDemoAssets,
  isAbortError,
  runDemoPreflight,
  runDemoScenario,
  type DemoAsset,
  type DemoRunState,
  type DemoStepState,
} from '../../lib/demoKitRunner';
import { getDocumentTypeLabel } from '../../lib/formatters';
import type { DocOpsDocument } from '../../lib/types';

export interface DemoKitButtonProps {
  readonly uploadedByEmail: string;
  readonly documents: readonly DocOpsDocument[];
}

interface PendingPreflightState {
  readonly assets: readonly DemoAsset[];
  readonly matches: readonly DemoPreflightMatch[];
  readonly summary: DemoPreflightSummary;
}

const COMPACT_STEP_CHIPS = [
  { index: 1, prefix: '1.', label: 'Contrato $1,200', indexClass: 'text-accent-indigo' },
  { index: 2, prefix: '2.', label: 'Sobrecobro $1,550', indexClass: 'text-status-warn' },
  { index: 3, prefix: '3.', label: 'Duplicado $0', indexClass: 'text-status-ok' },
] as const;

function createInitialStepStates(): readonly DemoStepState[] {
  return DEMO_SCENARIO_STEPS.map((step) => ({
    step,
    status: 'pending',
  }));
}

function getStepStatusBadge(status: DemoStepState['status']): {
  readonly label: string;
  readonly badgeClass: string;
} {
  switch (status) {
    case 'pending':
      return { label: 'Pendiente', badgeClass: 'badge-neutral' };
    case 'running':
      return { label: 'En ejecución', badgeClass: 'badge-cyan' };
    case 'completed':
      return { label: 'Completado', badgeClass: 'badge-ok' };
    case 'duplicate':
      return { label: 'Duplicado SHA-256', badgeClass: 'badge-warn' };
    case 'unexpected':
      return { label: 'Inesperado', badgeClass: 'badge-critical' };
    case 'failed':
      return { label: 'Error', badgeClass: 'badge-critical' };
  }
}

function renderStepStatusIcon(status: DemoStepState['status']): ReactElement {
  switch (status) {
    case 'pending':
      return <Clock className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />;
    case 'running':
      return (
        <Loader2 className="h-3.5 w-3.5 text-accent-cyan motion-safe:animate-spin" aria-hidden="true" />
      );
    case 'completed':
      return <CheckCircle2 className="h-3.5 w-3.5 text-status-ok" aria-hidden="true" />;
    case 'duplicate':
      return <CopyCheck className="h-3.5 w-3.5 text-status-warn" aria-hidden="true" />;
    case 'unexpected':
    case 'failed':
      return <XCircle className="h-3.5 w-3.5 text-status-critical" aria-hidden="true" />;
  }
}

function extractDemoErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    const trimmed = error.message.trim();
    return trimmed.length > 0 ? trimmed : error.name;
  }
  if (typeof error === 'string') {
    const trimmed = error.trim();
    return trimmed.length > 0 ? trimmed : 'Error inesperado al ejecutar el escenario demo.';
  }
  return 'No se pudo completar el escenario demo en AWS.';
}

/**
 * Ejecutor en 1 clic del escenario demo real CloudHosting LATAM (Contrato -> Factura sobrecobro -> Duplicado SHA-256)
 * con pre-chequeo de hashes y espera secuencial sobre AWS real.
 */
export function DemoKitButton({ uploadedByEmail, documents }: DemoKitButtonProps): ReactElement {
  const [isRunning, setIsRunning] = useState(false);
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  const [runState, setRunState] = useState<DemoRunState | null>(null);
  const [pendingPreflight, setPendingPreflight] = useState<PendingPreflightState | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [cancelledNotice, setCancelledNotice] = useState<string | null>(null);

  const documentsRef = useRef<readonly DocOpsDocument[]>(documents);
  const uploadedByEmailRef = useRef(uploadedByEmail);
  const runningLockRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    documentsRef.current = documents;
  }, [documents]);

  useEffect(() => {
    uploadedByEmailRef.current = uploadedByEmail;
  }, [uploadedByEmail]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      runningLockRef.current = false;
    };
  }, []);

  const hasAutoExpandCondition =
    isRunning ||
    pendingPreflight !== null ||
    runState?.phase === 'DONE' ||
    runState?.phase === 'FAILED' ||
    errorMessage !== null ||
    cancelledNotice !== null;

  useEffect(() => {
    if (hasAutoExpandCondition) {
      setIsDetailOpen(true);
    }
  }, [hasAutoExpandCondition]);

  const readLiveDocument = (documentId: string): DocOpsDocument | null => {
    return documentsRef.current.find((doc) => doc.id === documentId) ?? null;
  };

  const executeScenario = async (
    assets: readonly DemoAsset[],
    controller: AbortController,
  ): Promise<void> => {
    const result = await runDemoScenario(assets, {
      uploadedByEmail: uploadedByEmailRef.current,
      readLiveDocument,
      onProgress: (nextState) => {
        if (isMountedRef.current) {
          setRunState(nextState);
        }
      },
      signal: controller.signal,
    });

    if (!isMountedRef.current) {
      return;
    }

    setRunState(result.finalState);
    if (!result.ok && result.errorMessage) {
      setErrorMessage(result.errorMessage);
    }
  };

  const runLockedTask = async (
    task: (controller: AbortController) => Promise<void>,
  ): Promise<void> => {
    if (runningLockRef.current || isRunning) {
      return;
    }

    runningLockRef.current = true;
    setIsRunning(true);
    setErrorMessage(null);
    setCancelledNotice(null);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      await task(controller);
    } catch (error: unknown) {
      if (!isMountedRef.current) {
        return;
      }
      if (isAbortError(error)) {
        setCancelledNotice(
          'Espera del escenario demo cancelada. Los documentos ya subidos continúan procesándose en la bandeja en vivo.',
        );
        setRunState((prev) =>
          prev
            ? {
                ...prev,
                label: 'Espera cancelada por el usuario',
                stepStates: prev.stepStates.map((stepItem) =>
                  stepItem.status === 'running'
                    ? {
                        ...stepItem,
                        status: 'pending',
                        detail: 'Espera cancelada; revisa el estado en la bandeja en vivo.',
                      }
                    : stepItem,
                ),
              }
            : null,
        );
      } else {
        const message = extractDemoErrorMessage(error);
        const total = DEMO_SCENARIO_STEPS.length;
        setErrorMessage(message);
        setRunState((prev) => ({
          phase: 'FAILED',
          activeStepIndex: prev?.activeStepIndex ?? 0,
          label: formatDemoProgressLabel((prev?.activeStepIndex ?? 0) + 1, total, 'FAILED'),
          stepStates: prev?.stepStates ?? createInitialStepStates(),
          errorMessage: message,
        }));
      }
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      runningLockRef.current = false;
      if (isMountedRef.current) {
        setIsRunning(false);
      }
    }
  };

  const handleStartDemoClick = async (): Promise<void> => {
    if (pendingPreflight !== null) {
      return;
    }

    setIsDetailOpen(true);

    await runLockedTask(async (controller) => {
      setPendingPreflight(null);

      const total = DEMO_SCENARIO_STEPS.length;
      setRunState({
        phase: 'PREFLIGHT',
        activeStepIndex: 0,
        label: formatDemoProgressLabel(1, total, 'PREFLIGHT'),
        stepStates: createInitialStepStates(),
      });

      const assets = await fetchDemoAssets(controller.signal);
      if (controller.signal.aborted || !isMountedRef.current) {
        return;
      }

      const matches = await runDemoPreflight(assets);
      if (controller.signal.aborted || !isMountedRef.current) {
        return;
      }

      const summary = summarizePreflight(matches);
      if (summary.hasExistingOriginals) {
        setPendingPreflight({ assets, matches, summary });
        return;
      }

      await executeScenario(assets, controller);
    });
  };

  const handleConfirmPreflightContinue = async (): Promise<void> => {
    if (!pendingPreflight) {
      return;
    }

    const assets = pendingPreflight.assets;
    setPendingPreflight(null);

    await runLockedTask(async (controller) => {
      await executeScenario(assets, controller);
    });
  };

  const handleCancelPreflight = (): void => {
    setPendingPreflight(null);
    setRunState(null);
    setErrorMessage(null);
    setIsDetailOpen(false);
  };

  const handleCancelWait = (): void => {
    abortControllerRef.current?.abort();
  };

  const stepStates = runState?.stepStates ?? createInitialStepStates();
  const totalSteps = stepStates.length;
  const completedStepsCount = stepStates.filter(
    (s) => s.status === 'completed' || s.status === 'duplicate',
  ).length;
  const activeStepDisplay = runState
    ? Math.min(totalSteps, runState.activeStepIndex + 1)
    : 0;
  const progressRatioPercent =
    runState?.phase === 'DONE'
      ? 100
      : totalSteps > 0
        ? Math.round((completedStepsCount / totalSteps) * 100)
        : 0;

  const isDone = runState?.phase === 'DONE';
  const duplicateStepsCount = stepStates.filter((s) => s.status === 'duplicate').length;
  const isLockedOpen = isRunning || pendingPreflight !== null;
  const isExpanded = isLockedOpen || isDetailOpen;

  return (
    <section
      aria-labelledby="demo-kit-heading"
      className="finops-card flex flex-col gap-3.5 p-4 sm:p-5"
    >
      {/* Cabecera compacta */}
      <div className="flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 shrink-0 text-accent-indigo" aria-hidden="true" />
          <h2 id="demo-kit-heading" className="text-sm font-semibold text-slate-50">
            Escenario Demo Real
          </h2>
        </div>

        <button
          type="button"
          disabled={isLockedOpen}
          aria-expanded={isExpanded}
          aria-controls="demo-kit-detail-panel"
          onClick={() => setIsDetailOpen((prev) => !prev)}
          className="inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-1 text-xs font-medium text-slate-300 transition-colors hover:bg-surface-elevated hover:text-slate-100 cursor-pointer disabled:cursor-default disabled:opacity-60"
        >
          <span>{isExpanded ? 'Ocultar detalle' : 'Ver detalle'}</span>
          {isExpanded ? (
            <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
          )}
        </button>
      </div>

      {/* Resumen ejecutivo de 1 línea */}
      <p className="text-xs text-slate-400">
        Sube secuencialmente 3 PNGs reales a Amazon S3 para validar Textract, Bedrock y caché SHA-256.
      </p>

      {/* Estado compacto inactivo vs detalle expandido */}
      {!isExpanded ? (
        <div className="flex flex-wrap items-center gap-1.5" aria-label="Pasos del escenario demo">
          {COMPACT_STEP_CHIPS.map((chip) => (
            <span
              key={chip.index}
              className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-border-subtle bg-canvas px-2 py-1 font-mono font-mono-nums text-[11px] tabular-nums text-slate-200"
            >
              <span className={chip.indexClass}>{chip.prefix}</span>
              <span>{chip.label}</span>
            </span>
          ))}
        </div>
      ) : (
        <div id="demo-kit-detail-panel" className="space-y-3">
          <ol className="divide-y divide-border-subtle border-t border-border-subtle">
            {stepStates.map((stepState) => {
              const { step } = stepState;
              const statusMeta = getStepStatusBadge(stepState.status);
              const showDetail =
                stepState.detail && stepState.detail.trim().length > 0
                  ? stepState.detail
                  : step.description;

              return (
                <li key={step.index} className="py-2.5 last:pb-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-border-strong bg-canvas font-mono font-mono-nums text-[11px] font-semibold tabular-nums text-slate-300">
                        {step.index}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-slate-100">{step.title}</p>
                        <p className="text-[11px] text-slate-400">
                          {getDocumentTypeLabel(step.documentType)} ·{' '}
                          <span className="font-mono">{step.fileName}</span>
                        </p>
                      </div>
                    </div>

                    <span className={statusMeta.badgeClass}>
                      {renderStepStatusIcon(stepState.status)}
                      <span>{statusMeta.label}</span>
                    </span>
                  </div>

                  <p className="mt-1 pl-7 text-[11px] leading-snug text-slate-300">{showDetail}</p>
                </li>
              );
            })}
          </ol>

          {pendingPreflight ? (
            <div
              role="alert"
              className="space-y-3 rounded-lg border border-status-warn/40 bg-status-warn/10 p-3 text-xs text-amber-100"
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle
                  className="mt-0.5 h-4 w-4 shrink-0 text-status-warn"
                  aria-hidden="true"
                />
                <div className="space-y-1.5">
                  <p className="font-semibold text-status-warn">
                    Documentos demo ya detectados en DynamoDB
                  </p>
                  <p className="leading-relaxed text-amber-100/95">
                    {pendingPreflight.summary.message}
                  </p>
                  <ul className="space-y-0.5 font-mono font-mono-nums text-[11px] tabular-nums text-amber-200">
                    {pendingPreflight.matches.map((match) => (
                      <li key={match.fileName}>
                        {match.fileName}: {match.existingCount} coincidencia(s) activa(s)
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    void handleConfirmPreflightContinue();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-status-warn/50 bg-status-warn/20 px-3 py-1.5 text-xs font-semibold text-amber-50 transition-colors hover:bg-status-warn/30 cursor-pointer"
                >
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Continuar de todos modos</span>
                </button>

                <button
                  type="button"
                  onClick={handleCancelPreflight}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border-strong bg-surface-elevated px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-slate-500 hover:text-white cursor-pointer"
                >
                  <span>Cancelar</span>
                </button>
              </div>
            </div>
          ) : null}

          {runState && !pendingPreflight ? (
            <div className="space-y-2 border-t border-border-subtle pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-medium text-slate-200">{runState.label}</span>
                <span className="font-mono font-mono-nums font-semibold tabular-nums text-accent-cyan">
                  {activeStepDisplay}/{totalSteps}
                </span>
              </div>

              <div
                role="progressbar"
                aria-label="Progreso global del escenario demo"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={
                  runState.phase === 'UPLOADING' && runState.uploadPercent !== undefined
                    ? runState.uploadPercent
                    : progressRatioPercent
                }
                className="h-1.5 w-full overflow-hidden rounded-full bg-canvas"
              >
                <div
                  className={`h-full motion-safe:transition-all motion-safe:duration-300 ${
                    runState.phase === 'FAILED'
                      ? 'bg-status-critical'
                      : runState.phase === 'DONE'
                        ? 'bg-status-ok'
                        : 'bg-accent-indigo'
                  }`}
                  style={{
                    width: `${
                      runState.phase === 'UPLOADING' && runState.uploadPercent !== undefined
                        ? runState.uploadPercent
                        : progressRatioPercent
                    }%`,
                  }}
                />
              </div>
            </div>
          ) : null}

          {isDone ? (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-lg border border-status-ok/40 bg-status-ok/10 p-3 text-xs text-emerald-100"
            >
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-status-ok" aria-hidden="true" />
              <div className="space-y-1">
                <p className="font-semibold text-status-ok">
                  Escenario demo real completado en AWS ({completedStepsCount}/{totalSteps})
                </p>
                <p className="leading-relaxed text-emerald-100/95">
                  {duplicateStepsCount > 0
                    ? `Se procesaron los ${totalSteps} archivos en orden real (${duplicateStepsCount} paso(s) previo(s) marcado(s) como duplicado SHA-256 y reenvío validado en caché). Revisa la tabla y el detalle en vivo.`
                    : `Los ${totalSteps} archivos reales completaron el pipeline secuencial en AWS (Textract, Bedrock y caché SHA-256). Abre cada fila en la tabla para revisar hallazgos y aprobar o rechazar.`}
                </p>
              </div>
            </div>
          ) : null}

          {cancelledNotice ? (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-lg border border-status-warn/40 bg-status-warn/10 p-3 text-xs text-amber-100"
            >
              <AlertTriangle
                className="mt-0.5 h-4 w-4 shrink-0 text-status-warn"
                aria-hidden="true"
              />
              <p className="leading-relaxed">{cancelledNotice}</p>
            </div>
          ) : null}

          {errorMessage ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-status-critical/40 bg-status-critical/10 p-3 text-xs text-rose-100"
            >
              <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-status-critical" aria-hidden="true" />
              <p className="leading-relaxed">{errorMessage}</p>
            </div>
          ) : null}
        </div>
      )}

      {/* CTA principal */}
      <div className="flex flex-col gap-2 border-t border-border-subtle pt-3">
        <button
          type="button"
          disabled={isRunning || pendingPreflight !== null}
          aria-busy={isRunning}
          onClick={() => {
            void handleStartDemoClick();
          }}
          className="inline-flex w-full items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-accent-indigo px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-500 cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 sm:text-sm"
        >
          {isRunning ? (
            <>
              <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" />
              <span>Ejecutando escenario en AWS...</span>
            </>
          ) : (
            <>
              <Play className="h-4 w-4" aria-hidden="true" />
              <span>Cargar Escenario Demo Real (3 archivos)</span>
            </>
          )}
        </button>

        {isRunning ? (
          <button
            type="button"
            onClick={handleCancelWait}
            className="inline-flex w-full items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-border-strong bg-surface-elevated px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-status-warn/50 hover:text-amber-100 cursor-pointer"
          >
            <StopCircle className="h-3.5 w-3.5 text-status-warn" aria-hidden="true" />
            <span>Cancelar espera</span>
          </button>
        ) : null}
      </div>
    </section>
  );
}
