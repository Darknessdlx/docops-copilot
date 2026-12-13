import type { ReactElement } from 'react';
import { Clock, Cpu, DollarSign, ShieldAlert } from 'lucide-react';
import { formatAiCostUsd, formatCurrencyUsd, formatTokenCount } from '../../lib/formatters';
import type { FinOpsKpiSummary } from '../../lib/kpiMetrics';

export interface KpiStripProps {
  readonly summary: FinOpsKpiSummary;
  readonly isLoading: boolean;
}

const SKELETON_CARD_KEYS = ['audited', 'risk', 'pending', 'finops'] as const;

/**
 * Tira ejecutiva de 4 KPIs FinOps calculados en tiempo real desde AppSync/DynamoDB.
 */
export function KpiStrip({ summary, isLoading }: KpiStripProps): ReactElement {
  if (isLoading) {
    return (
      <section
        aria-label="Indicadores FinOps en tiempo real"
        aria-busy="true"
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        {SKELETON_CARD_KEYS.map((key) => (
          <div
            key={key}
            className="animate-pulse rounded-xl border border-border-subtle bg-surface p-5"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="h-3.5 w-36 rounded bg-surface-elevated" />
              <div className="h-8 w-8 rounded-lg bg-surface-elevated" />
            </div>
            <div className="mt-4 h-7 w-32 rounded bg-surface-elevated" />
            <div className="mt-3 space-y-2">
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

  return (
    <section
      aria-label="Indicadores FinOps en tiempo real"
      className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
    >
      {/* 1. Monto Total Auditado */}
      <article className="flex flex-col justify-between rounded-xl border border-border-subtle bg-surface p-5 transition-colors hover:border-border-strong">
        <div>
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Monto Total Auditado
            </h2>
            <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-accent-cyan/30 bg-accent-cyan/10">
              <DollarSign className="h-4 w-4 text-accent-cyan" aria-hidden="true" />
            </span>
          </div>

          <p className="mt-3 font-mono text-2xl font-semibold tracking-tight tabular-nums text-slate-50">
            {formatCurrencyUsd(summary.totalAuditedAmountUsd)}
          </p>
        </div>

        <div className="mt-4 space-y-1 border-t border-border-subtle pt-3 text-xs text-slate-400">
          <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
            <span className="font-mono font-medium tabular-nums text-slate-200">
              {summary.auditedDocumentCount}
            </span>
            <span>docs auditados</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums text-slate-300">
              {summary.invoiceCount}
            </span>
            <span>facturas</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums text-slate-300">
              {summary.contractCount}
            </span>
            <span>contratos</span>
          </p>
          {summary.excludedDuplicateCount > 0 ? (
            <p className="text-[11px] text-status-warn">
              Excluye{' '}
              <span className="font-mono font-medium tabular-nums">
                {summary.excludedDuplicateCount}
              </span>{' '}
              duplicado(s) para evitar doble conteo
            </p>
          ) : (
            <p className="text-[11px] text-slate-500">
              Consolidado neto de cartera activa
            </p>
          )}
        </div>
      </article>

      {/* 2. Sobrecobros / Riesgo Detectado */}
      <article className="flex flex-col justify-between rounded-xl border border-border-subtle bg-surface p-5 transition-colors hover:border-border-strong">
        <div>
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Sobrecobros / Riesgo Detectado
            </h2>
            <span
              className={`flex h-8 w-8 items-center justify-center rounded-lg border ${
                hasRiskImpact
                  ? 'border-status-critical/35 bg-status-critical/10'
                  : 'border-status-ok/30 bg-status-ok/10'
              }`}
            >
              <ShieldAlert
                className={`h-4 w-4 ${hasRiskImpact ? 'text-status-critical' : 'text-status-ok'}`}
                aria-hidden="true"
              />
            </span>
          </div>

          <p
            className={`mt-3 font-mono text-2xl font-semibold tracking-tight tabular-nums ${
              hasRiskImpact ? 'text-status-critical' : 'text-slate-50'
            }`}
          >
            {formatCurrencyUsd(summary.totalRiskImpactUsd)}
          </p>
        </div>

        <div className="mt-4 space-y-1 border-t border-border-subtle pt-3 text-xs text-slate-400">
          <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
            <span className="font-mono font-medium tabular-nums text-slate-200">
              {formatCurrencyUsd(summary.overchargeImpactUsd)}
            </span>
            <span>
              en{' '}
              <span className="font-mono tabular-nums text-slate-200">
                {summary.overchargeCount}
              </span>{' '}
              sobrecobro(s)
            </span>
            <span aria-hidden="true">vs</span>
            <span className="font-mono tabular-nums text-slate-300">
              {formatCurrencyUsd(summary.duplicateImpactUsd)}
            </span>
            <span>duplicados</span>
          </p>
          <p className="text-[11px] text-slate-400">
            <span className="font-mono font-medium tabular-nums text-slate-200">
              {summary.highOrCriticalDocumentCount}
            </span>{' '}
            docs riesgo alto/crítico
          </p>
        </div>
      </article>

      {/* 3. Pendientes de Aprobación */}
      <article className="flex flex-col justify-between rounded-xl border border-border-subtle bg-surface p-5 transition-colors hover:border-border-strong">
        <div>
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Pendientes de Aprobación
            </h2>
            <span
              className={`flex h-8 w-8 items-center justify-center rounded-lg border ${
                hasPendingItems
                  ? 'border-status-warn/35 bg-status-warn/10'
                  : 'border-border-strong bg-surface-elevated'
              }`}
            >
              <Clock
                className={`h-4 w-4 ${hasPendingItems ? 'text-status-warn' : 'text-slate-400'}`}
                aria-hidden="true"
              />
            </span>
          </div>

          <p
            className={`mt-3 font-mono text-2xl font-semibold tracking-tight tabular-nums ${
              summary.pendingApprovalCount > 0 ? 'text-status-warn' : 'text-slate-50'
            }`}
          >
            {summary.pendingApprovalCount}
          </p>
        </div>

        <div className="mt-4 space-y-1 border-t border-border-subtle pt-3 text-xs text-slate-400">
          <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
            <span className="font-mono font-medium tabular-nums text-status-critical">
              {summary.flaggedDuplicateCount}
            </span>
            <span>duplicados en alerta</span>
          </p>
          <p className="text-[11px] text-slate-400">
            <span className="font-mono font-medium tabular-nums text-accent-cyan">
              {summary.inProgressCount}
            </span>{' '}
            en procesamiento
          </p>
        </div>
      </article>

      {/* 4. Ahorro Caché SHA-256 / Costo IA */}
      <article className="flex flex-col justify-between rounded-xl border border-border-subtle bg-surface p-5 transition-colors hover:border-border-strong">
        <div>
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Ahorro Caché SHA-256 / Costo IA
            </h2>
            <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-status-ok/30 bg-status-ok/10">
              <Cpu className="h-4 w-4 text-status-ok" aria-hidden="true" />
            </span>
          </div>

          <div className="mt-3 flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className="font-mono text-2xl font-semibold tracking-tight tabular-nums text-status-ok">
              {formatAiCostUsd(summary.totalCacheSavedUsd)}
            </span>
            <span className="text-xs text-slate-500">vs</span>
            <span className="font-mono text-sm font-medium tabular-nums text-slate-200">
              {formatAiCostUsd(summary.totalAiCostUsd)}
            </span>
          </div>
        </div>

        <div className="mt-4 space-y-1 border-t border-border-subtle pt-3 text-xs text-slate-400">
          <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
            <span className="font-mono font-medium tabular-nums text-status-ok">
              {summary.cacheHitCount}
            </span>
            <span>caché hits</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums text-slate-200">
              {formatTokenCount(summary.totalTokensUsed)}
            </span>
            <span>tokens</span>
          </p>
          <p className="text-[11px] text-slate-500">
            Ahorro por deduplicación vs consumo Bedrock/Textract
          </p>
        </div>
      </article>
    </section>
  );
}
