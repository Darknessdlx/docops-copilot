import type { ReactElement } from 'react';
import { formatAiCostUsd, formatCurrencyUsd, formatTokenCount } from '../../lib/formatters';
import type { FinOpsKpiSummary } from '../../lib/kpiMetrics';

export interface KpiStripProps {
  readonly summary: FinOpsKpiSummary;
  readonly isLoading: boolean;
}

const SKELETON_CELL_KEYS = ['audited', 'risk', 'pending', 'finops'] as const;

function computeSavingsRatePercent(totalCacheSavedUsd: number, totalAiCostUsd: number): number {
  const safeSaved =
    typeof totalCacheSavedUsd === 'number' && Number.isFinite(totalCacheSavedUsd) && totalCacheSavedUsd > 0
      ? totalCacheSavedUsd
      : 0;
  const safeCost =
    typeof totalAiCostUsd === 'number' && Number.isFinite(totalAiCostUsd) && totalAiCostUsd > 0
      ? totalAiCostUsd
      : 0;

  const denominator = safeSaved + safeCost;
  if (denominator <= 0) {
    return 0;
  }

  const rounded = Math.round(((safeSaved / denominator) * 100 + Number.EPSILON) * 10) / 10;
  return rounded === 0 ? 0 : rounded;
}

/**
 * Tira ejecutiva unificada de 4 KPIs FinOps dividida por hairlines de 1px.
 */
export function KpiStrip({ summary, isLoading }: KpiStripProps): ReactElement {
  if (isLoading) {
    return (
      <section
        aria-label="Indicadores FinOps en tiempo real"
        aria-busy="true"
        className="finops-strip"
      >
        <div className="grid grid-cols-1 gap-px bg-border-subtle sm:grid-cols-2 xl:grid-cols-4">
          {SKELETON_CELL_KEYS.map((key) => (
            <div key={key} className="bg-surface px-4 py-3.5 sm:px-5 sm:py-4">
              <div className="h-3.5 w-32 rounded bg-surface-elevated" />
              <div className="mt-2.5 h-7 w-28 rounded bg-surface-elevated" />
              <div className="mt-2.5 h-3.5 w-44 rounded bg-surface-elevated" />
            </div>
          ))}
        </div>
      </section>
    );
  }

  const hasRiskImpact = summary.totalRiskImpactUsd > 0;
  const savingsRatePercent = computeSavingsRatePercent(
    summary.totalCacheSavedUsd,
    summary.totalAiCostUsd,
  );
  const hasSavings = summary.totalCacheSavedUsd > 0;

  return (
    <section
      aria-label="Indicadores FinOps en tiempo real"
      className="finops-strip"
    >
      <div className="grid grid-cols-1 gap-px bg-border-subtle sm:grid-cols-2 xl:grid-cols-4">
        {/* 1. Monto Total Auditado */}
        <article className="flex flex-col justify-between gap-2 bg-surface px-4 py-3.5 sm:px-5 sm:py-4">
          <div>
            <h2 className="text-xs font-medium text-slate-400">
              Monto total auditado
            </h2>
            <p className="mt-1.5 font-mono-nums text-2xl font-semibold tracking-tight text-slate-50">
              {formatCurrencyUsd(summary.totalAuditedAmountUsd)}
            </p>
          </div>

          <p className="text-xs text-slate-400">
            <span className="font-mono-nums text-slate-200">{summary.auditedDocumentCount}</span>{' '}
            docs ({summary.invoiceCount} fact. · {summary.contractCount} contr.)
            {summary.excludedDuplicateCount > 0 ? (
              <span className="text-amber-300">
                {' '}· excl. {summary.excludedDuplicateCount} dup.
              </span>
            ) : null}
          </p>
        </article>

        {/* 2. Sobrecobros / Riesgo Detectado */}
        <article className="flex flex-col justify-between gap-2 bg-surface px-4 py-3.5 sm:px-5 sm:py-4">
          <div>
            <h2 className="text-xs font-medium text-slate-400">
              Sobrecobros y riesgo detectado
            </h2>
            <p
              className={`mt-1.5 font-mono-nums text-2xl font-semibold tracking-tight ${
                hasRiskImpact ? 'text-status-critical' : 'text-slate-50'
              }`}
            >
              {formatCurrencyUsd(summary.totalRiskImpactUsd)}
            </p>
          </div>

          <p className="text-xs text-slate-400">
            <span className="font-mono-nums text-slate-200">
              {formatCurrencyUsd(summary.overchargeImpactUsd)}
            </span>{' '}
            en {summary.overchargeCount} sobrecobro(s) ·{' '}
            <span className="font-mono-nums text-slate-200">
              {summary.highOrCriticalDocumentCount}
            </span>{' '}
            riesgo alto/crítico
          </p>
        </article>

        {/* 3. Pendientes de Aprobación */}
        <article className="flex flex-col justify-between gap-2 bg-surface px-4 py-3.5 sm:px-5 sm:py-4">
          <div>
            <h2 className="text-xs font-medium text-slate-400">
              Pendientes de aprobación
            </h2>
            <p
              className={`mt-1.5 font-mono-nums text-2xl font-semibold tracking-tight ${
                summary.pendingApprovalCount > 0 ? 'text-status-warn' : 'text-slate-50'
              }`}
            >
              {summary.pendingApprovalCount}
            </p>
          </div>

          <p className="text-xs text-slate-400">
            <span
              className={`font-mono-nums ${
                summary.flaggedDuplicateCount > 0 ? 'text-rose-300' : 'text-slate-200'
              }`}
            >
              {summary.flaggedDuplicateCount}
            </span>{' '}
            duplicado(s) ·{' '}
            <span
              className={`font-mono-nums ${
                summary.inProgressCount > 0 ? 'text-accent-cyan' : 'text-slate-200'
              }`}
            >
              {summary.inProgressCount}
            </span>{' '}
            en proceso
          </p>
        </article>

        {/* 4. Ahorro Caché SHA-256 / Costo IA */}
        <article className="flex flex-col justify-between gap-2 bg-surface px-4 py-3.5 sm:px-5 sm:py-4">
          <div>
            <h2 className="text-xs font-medium text-slate-400">
              Ahorro caché SHA-256
            </h2>
            <div className="mt-1.5 flex flex-wrap items-baseline gap-2">
              <span
                className={`font-mono-nums text-2xl font-semibold tracking-tight ${
                  hasSavings ? 'text-status-ok' : 'text-slate-50'
                }`}
              >
                {formatAiCostUsd(summary.totalCacheSavedUsd)}
              </span>
              <span
                title="Tasa de ahorro por deduplicación frente al costo IA total"
                className={hasSavings ? 'badge-ok font-mono-nums' : 'badge-neutral font-mono-nums'}
              >
                {savingsRatePercent.toFixed(1)}% ahorro
              </span>
            </div>
          </div>

          <p className="text-xs text-slate-400">
            Costo IA{' '}
            <span className="font-mono-nums text-slate-200">
              {formatAiCostUsd(summary.totalAiCostUsd)}
            </span>{' '}
            ·{' '}
            <span className="font-mono-nums text-slate-200">
              {formatTokenCount(summary.totalTokensUsed)}
            </span>{' '}
            tokens
          </p>
        </article>
      </div>
    </section>
  );
}
