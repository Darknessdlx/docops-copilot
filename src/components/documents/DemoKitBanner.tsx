import { useState, type ReactElement } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  CopyCheck,
  Loader2,
  Play,
  RotateCcw,
  StopCircle,
  X,
  XCircle,
} from 'lucide-react';
import type { UseDemoKitRunnerResult } from '../../hooks/useDemoKitRunner';
import { DEMO_SCENARIO_STEPS } from '../../lib/demoKit';
import type { DemoStepState } from '../../lib/demoKitRunner';
import { getDocumentTypeLabel } from '../../lib/formatters';

export interface DemoKitBannerProps {
  readonly runner: UseDemoKitRunnerResult;
  readonly onResetAndRunDemo?: () => Promise<void>;
  readonly isResetting?: boolean;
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
      return <Loader2 className="h-3.5 w-3.5 animate-spin text-accent-cyan" aria-hidden="true" />;
    case 'completed':
      return <CheckCircle2 className="h-3.5 w-3.5 text-status-ok" aria-hidden="true" />;
    case 'duplicate':
      return <CopyCheck className="h-3.5 w-3.5 text-status-warn" aria-hidden="true" />;
    case 'unexpected':
    case 'failed':
      return <XCircle className="h-3.5 w-3.5 text-status-critical" aria-hidden="true" />;
  }
}

/**
 * Banda inline compacta para mostrar el progreso en vivo del Escenario Demo Real
 * únicamente cuando está activo, esperando confirmación o recién finalizado.
 */
export function DemoKitBanner({
  runner,
  onResetAndRunDemo,
  isResetting = false,
}: DemoKitBannerProps): ReactElement | null {
  const [isStepsOpen, setIsStepsOpen] = useState(true);

  if (!runner.isBannerVisible) {
    return null;
  }

  const {
    isRunning,
    isLocked,
    runState,
    pendingPreflight,
    errorMessage,
    cancelledNotice,
    confirmPreflightContinue,
    cancelPreflight,
    cancelWait,
    dismissBanner,
  } = runner;

  const stepStates: readonly DemoStepState[] =
    runState?.stepStates ??
    DEMO_SCENARIO_STEPS.map((step) => ({
      step,
      status: 'pending',
    }));

  const totalSteps = stepStates.length;
  const completedStepsCount = stepStates.filter(
    (s) => s.status === 'completed' || s.status === 'duplicate',
  ).length;
  const activeStepDisplay = runState ? Math.min(totalSteps, runState.activeStepIndex + 1) : 0;
  const rawProgressPct =
    runState?.phase === 'DONE'
      ? 100
      : runState?.phase === 'UPLOADING' && runState.uploadPercent !== undefined
        ? runState.uploadPercent
        : totalSteps > 0
          ? Math.round((completedStepsCount / totalSteps) * 100)
          : 0;

  const isDone = runState?.phase === 'DONE';
  const duplicateStepsCount = stepStates.filter((s) => s.status === 'duplicate').length;

  return (
    <section
      aria-label="Progreso del Escenario Demo Real"
      className="finops-strip divide-y divide-border-subtle"
    >
      {/* Cabecera inline compacta */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          {isRunning ? (
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-accent-cyan" aria-hidden="true" />
          ) : isDone ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-status-ok" aria-hidden="true" />
          ) : pendingPreflight ? (
            <AlertTriangle className="h-4 w-4 shrink-0 text-status-warn" aria-hidden="true" />
          ) : errorMessage ? (
            <XCircle className="h-4 w-4 shrink-0 text-status-critical" aria-hidden="true" />
          ) : (
            <AlertTriangle className="h-4 w-4 shrink-0 text-status-warn" aria-hidden="true" />
          )}

          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-slate-100 sm:text-sm">
              {runState?.label ?? 'Escenario Demo Real (3 archivos)'}
            </p>
            <p className="text-xs text-slate-400">
              {isDone
                ? duplicateStepsCount > 0
                  ? `Completado (${completedStepsCount}/${totalSteps}) · ${duplicateStepsCount} paso(s) validado(s) como duplicado SHA-256.`
                  : `Completado (${completedStepsCount}/${totalSteps}) en S3, Textract, Bedrock y caché SHA-256.`
                : pendingPreflight
                  ? 'Documentos demo previos detectados en DynamoDB.'
                  : 'Ejecución secuencial real sobre AWS Amplify Gen 2.'}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {runState && !pendingPreflight ? (
            <span className="font-mono-nums text-xs font-semibold text-accent-cyan">
              {activeStepDisplay}/{totalSteps}
            </span>
          ) : null}

          {isRunning ? (
            <button
              type="button"
              onClick={cancelWait}
              className="finops-press inline-flex items-center gap-1.5 rounded-md border border-border-strong bg-surface-elevated px-2.5 py-1 text-xs font-medium text-slate-200 hover:border-status-warn/50 hover:text-amber-100 cursor-pointer"
            >
              <StopCircle className="h-3.5 w-3.5 text-status-warn" aria-hidden="true" />
              <span>Cancelar espera</span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => setIsStepsOpen((prev) => !prev)}
            aria-expanded={isStepsOpen}
            className="finops-press inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-300 hover:bg-surface-elevated hover:text-slate-100 cursor-pointer"
          >
            <span>{isStepsOpen ? 'Ocultar pasos' : 'Ver pasos'}</span>
            {isStepsOpen ? (
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>

          {!isLocked ? (
            <button
              type="button"
              onClick={dismissBanner}
              aria-label="Cerrar resumen del escenario demo"
              className="finops-press inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-surface-elevated hover:text-slate-100 cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>

      {/* Barra de progreso GPU */}
      {runState && !pendingPreflight ? (
        <div
          role="progressbar"
          aria-label="Progreso global del escenario demo"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={rawProgressPct}
          className="h-1 w-full overflow-hidden bg-canvas"
        >
          <div
            className={`h-full origin-left transition-transform duration-300 ${
              runState.phase === 'FAILED'
                ? 'bg-status-critical'
                : runState.phase === 'DONE'
                  ? 'bg-status-ok'
                  : 'bg-accent-cyan'
            }`}
            style={{
              transform: `scaleX(${Math.max(0, Math.min(100, rawProgressPct)) / 100})`,
            }}
          />
        </div>
      ) : null}

      {/* Alerta preflight si ya existen hashes previos */}
      {pendingPreflight ? (
        <div
          role="alert"
          className="flex flex-col justify-between gap-3 bg-status-warn/10 px-4 py-3 text-xs text-amber-100 sm:flex-row sm:items-center sm:px-5"
        >
          <div className="space-y-1">
            <p className="font-semibold text-amber-300">{pendingPreflight.summary.message}</p>
            <p className="font-mono-nums text-amber-200/90">
              {pendingPreflight.matches
                .map((m) => `${m.fileName}: ${m.existingCount} coincidencia(s)`)
                .join(' · ')}
            </p>
          </div>

          <div className="flex flex-wrap shrink-0 items-center gap-2">
            {onResetAndRunDemo ? (
              <button
                type="button"
                disabled={isResetting || isRunning}
                onClick={() => {
                  void onResetAndRunDemo();
                }}
                className="finops-press inline-flex items-center gap-1.5 rounded-md bg-status-critical px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-500 cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isResetting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{isResetting ? 'Reiniciando...' : 'Reiniciar y ejecutar desde cero'}</span>
              </button>
            ) : null}
            <button
              type="button"
              disabled={isResetting || isRunning}
              onClick={() => {
                void confirmPreflightContinue();
              }}
              className="finops-press inline-flex items-center gap-1.5 rounded-md border border-status-warn/50 bg-status-warn/20 px-3 py-1.5 text-xs font-semibold text-amber-50 hover:bg-status-warn/30 cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Continuar de todos modos</span>
            </button>
            <button
              type="button"
              disabled={isResetting || isRunning}
              onClick={cancelPreflight}
              className="finops-press rounded-md border border-border-strong bg-surface-elevated px-3 py-1.5 text-xs font-medium text-slate-200 hover:text-white cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
            >
              Cancelar
            </button>
          </div>
        </div>
      ) : null}

      {/* Pasos horizontales en 3 columnas limpias */}
      {isStepsOpen ? (
        <ol className="grid grid-cols-1 gap-px bg-border-subtle md:grid-cols-3">
          {stepStates.map((stepState) => {
            const { step } = stepState;
            const statusMeta = getStepStatusBadge(stepState.status);
            const detail =
              stepState.detail && stepState.detail.trim().length > 0
                ? stepState.detail
                : step.description;

            return (
              <li key={step.index} className="bg-canvas/55 px-4 py-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-100">
                    <span className="mr-1.5 font-mono-nums text-slate-400">{step.index}.</span>
                    {step.title}
                  </span>
                  <span className={statusMeta.badgeClass}>
                    {renderStepStatusIcon(stepState.status)}
                    <span>{statusMeta.label}</span>
                  </span>
                </div>
                <p className="mt-1 font-mono text-[11px] text-slate-400">
                  {getDocumentTypeLabel(step.documentType)} · {step.fileName}
                </p>
                <p className="mt-1 text-xs leading-snug text-slate-300">{detail}</p>
              </li>
            );
          })}
        </ol>
      ) : null}

      {/* Avisos de error o cancelación */}
      {cancelledNotice ? (
        <div role="status" className="bg-status-warn/10 px-4 py-2.5 text-xs text-amber-100 sm:px-5">
          {cancelledNotice}
        </div>
      ) : null}

      {errorMessage ? (
        <div role="alert" className="bg-status-critical/10 px-4 py-2.5 text-xs text-rose-100 sm:px-5">
          {errorMessage}
        </div>
      ) : null}
    </section>
  );
}
