import type { ReactElement } from 'react';
import { Clock, Cpu, DollarSign, ShieldAlert } from 'lucide-react';
import { formatAiCostUsd, formatCurrencyUsd, formatTokenCount } from '../../lib/formatters';
import type { FinOpsKpiSummary } from '../../lib/kpiMetrics';

export interface KpiStripProps {
  readonly summary: FinOpsKpiSummary;
  readonly isLoading: boolean;
}

const SKELETON_CARD_KEYS = ['audited', 'risk', 'pending', 'finops'] as const;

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
 * Tira ejecutiva de 4 KPIs FinOps calculados en tiempo real desde AppSync/DynamoDB.
 */
export function KpiStrip({ summary, isLoading }: KpiStripProps): ReactElement {
  if (isLoading) {
    return (
      <section
        aria-label="Indicadores FinOps en tiempo real"
        aria-busy="true"
        className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4"
      >
        {SKELETON_CARD_KEYS.map((key) => (
          <div
            key={key}
            className="motion-safe:animate-pulse rounded-xl border border-border-subtle bg-surface p-4"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="h-3.5 w-36 rounded bg-surface-elevated" />
              <div className="h-4 w-4 rounded bg-surface-elevated" />
            </div>
            <div className="mt-3 h-7 w-32 rounded bg-surface-elevated" />
            <div className="mt-3 space-y-2 border-t border-border-subtle pt-2.5">
              <div className="h-3 w-full rounded bg-surface-elevated" />
              <div className="h-3 w-3/4 rounded bg-surface-elevated" />
            </div>
          </div>
        ))}
      </section>
    );
  }

  const hasRiskImpact = summary.totalRiskImpactUsd > 0;
  const hasPendingItems = summary.pendingApprovalCount > 0 || summary.flaggedDuplicateCount > 0;
  const savingsRatePercent = computeSavingsRatePercent(
    summary.totalCacheSavedUsd,
    summary.totalAiCostUsd,
  );
  const hasSavings = summary.totalCacheSavedUsd > 0;

  return (
    <section
      aria-label="Indicadores FinOps en tiempo real"
      className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4"
    >
      {/* 1. Monto Total Auditado */}
      <article className="flex flex-col justify-between rounded-xl border border-border-subtle bg-surface p-4 transition-colors hover:border-border-strong">
        <div>
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-medium text-slate-400">
              Monto Total Auditado
            </h2>
            <DollarSign className="h-4 w-4 shrink-0 text-accent-cyan" aria-hidden="true" />
          </div>

          <p className="mt-2.5 font-mono font-mono-nums text-2xl font-semibold tracking-tight tabular-nums text-slate-50">
            {formatCurrencyUsd(summary.totalAuditedAmountUsd)}
          </p>
        </div>

        <div className="mt-3 space-y-1 border-t border-border-subtle pt-2.5 text-xs text-slate-400">
          <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
            <span className="font-mono font-mono-nums font-medium tabular-nums text-slate-200">
              {summary.auditedDocumentCount}
            </span>
            <span>docs auditados</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono font-mono-nums tabular-nums text-slate-300">
              {summary.invoiceCount}
            </span>
            <span>facturas</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono font-mono-nums tabular-nums text-slate-300">
              {summary.contractCount}
            </span>
            <span>contratos</span>
          </p>
          {summary.excludedDuplicateCount > 0 ? (
            <p className="text-[11px] text-status-warn">
              Excluye{' '}
              <span className="font-mono font-mono-nums font-medium tabular-nums">
                {summary.excludedDuplicateCount}
              </span>{' '}
              duplicado(s) para evitar doble conteo
            </p>
          ) : (
            <p className="text-[11px] text-slate-400">
              Consolidado neto de cartera activa
            </p>
          )}
        </div>
      </article>

      {/* 2. Sobrecobros / Riesgo Detectado */}
      <article className="flex flex-col justify-between rounded-xl border border-border-subtle bg-surface p-4 transition-colors hover:border-border-strong">
        <div>
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-medium text-slate-400">
              Sobrecobros / Riesgo Detectado
            </h2>
            <ShieldAlert
              className={`h-4 w-4 shrink-0 ${hasRiskImpact ? 'text-status-critical' : 'text-status-ok'}`}
              aria-hidden="true"
            />
          </div>

          <p
            className={`mt-2.5 font-mono font-mono-nums text-2xl font-semibold tracking-tight tabular-nums ${
              hasRiskImpact ? 'text-status-critical' : 'text-slate-50'
            }`}
          >
            {formatCurrencyUsd(summary.totalRiskImpactUsd)}
          </p>
        </div>

        <div className="mt-3 space-y-1 border-t border-border-subtle pt-2.5 text-xs text-slate-400">
          <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
            <span className="font-mono font-mono-nums font-medium tabular-nums text-slate-200">
              {formatCurrencyUsd(summary.overchargeImpactUsd)}
            </span>
            <span>
              en{' '}
              <span className="font-mono font-mono-nums tabular-nums text-slate-200">
                {summary.overchargeCount}
              </span>{' '}
              sobrecobro(s)
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono font-mono-nums tabular-nums text-slate-300">
              {formatCurrencyUsd(summary.duplicateImpactUsd)}
            </span>
            <span>duplicados</span>
          </p>
          <p className="text-[11px] text-slate-400">
            <span className="font-mono font-mono-nums font-medium tabular-nums text-slate-200">
              {summary.highOrCriticalDocumentCount}
            </span>{' '}
            docs riesgo alto/crítico
          </p>
        </div>
      </article>

      {/* 3. Pendientes de Aprobación */}
      <article className="flex flex-col justify-between rounded-xl border border-border-subtle bg-surface p-4 transition-colors hover:border-border-strong">
        <div>
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-medium text-slate-400">
              Pendientes de Aprobación
            </h2>
            <Clock
              className={`h-4 w-4 shrink-0 ${hasPendingItems ? 'text-status-warn' : 'text-slate-400'}`}
              aria-hidden="true"
            />
          </div>

          <p
            className={`mt-2.5 font-mono font-mono-nums text-2xl font-semibold tracking-tight tabular-nums ${
              summary.pendingApprovalCount > 0 ? 'text-status-warn' : 'text-slate-50'
            }`}
          >
            {summary.pendingApprovalCount}
          </p>
        </div>

        <div className="mt-3 space-y-1 border-t border-border-subtle pt-2.5 text-xs text-slate-400">
          <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
            <span className="font-mono font-mono-nums font-medium tabular-nums text-status-critical">
              {summary.flaggedDuplicateCount}
            </span>
            <span>duplicados en alerta</span>
          </p>
          <p className="text-[11px] text-slate-400">
            <span className="font-mono font-mono-nums font-medium tabular-nums text-accent-cyan">
              {summary.inProgressCount}
            </span>{' '}
            en procesamiento
          </p>
        </div>
      </article>

      {/* 4. Ahorro Caché SHA-256 / Costo IA */}
      <article className="flex flex-col justify-between rounded-xl border border-border-subtle bg-surface p-4 transition-colors hover:border-border-strong">
        <div>
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-medium text-slate-400">
              Ahorro Caché SHA-256
            </h2>
            <Cpu className="h-4 w-4 shrink-0 text-status-ok" aria-hidden="true" />
          </div>

          <div className="mt-2.5 flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className="whitespace-nowrap font-mono font-mono-nums text-xl font-semibold tracking-tight tabular-nums text-status-ok xl:text-[22px]">
              {formatAiCostUsd(summary.totalCacheSavedUsd)}
            </span>
            <span
              title="Tasa de ahorro por deduplicación frente al costo IA total"
              className={`whitespace-nowrap font-mono font-mono-nums text-[11px] tabular-nums ${
                hasSavings ? 'badge-ok' : 'badge-neutral'
              }`}
            >
              {savingsRatePercent.toFixed(1)}% ahorro
            </span>
          </div>

          <p className="mt-1.5 text-xs text-slate-300">
            Costo IA real:{' '}
            <span className="whitespace-nowrap font-mono font-mono-nums font-medium tabular-nums text-slate-100">
              {formatAiCostUsd(summary.totalAiCostUsd)}
            </span>
          </p>
        </div>

        <div className="mt-3 space-y-1 border-t border-border-subtle pt-2.5 text-xs text-slate-400">
          <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
            <span className="font-mono font-mono-nums font-medium tabular-nums text-status-ok">
              {summary.cacheHitCount}
            </span>
            <span>caché hits</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono font-mono-nums tabular-nums text-slate-200">
              {formatTokenCount(summary.totalTokensUsed)}
            </span>
            <span>tokens</span>
          </p>
          <p className="text-[11px] text-slate-400">
            Deduplicación previa a Textract y Bedrock
          </p>
        </div>
      </article>
    </section>
  );
}
