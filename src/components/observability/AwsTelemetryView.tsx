import { useMemo, type ReactElement } from 'react';
import {
  Activity,
  BellRing,
  Clock,
  Coins,
  Cpu,
  Database,
  Globe,
  HardDrive,
  Layers,
  Radio,
  ScanText,
  Server,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  formatAiCostUsd,
  formatLatencyMs,
  formatTokenCount,
} from '../../lib/formatters';
import {
  buildAwsArchitectureSummary,
  buildCostVsSavingsData,
  buildModelRoutingData,
  buildOperationLatencyData,
  computeTelemetryOverview,
  type AwsServiceSummaryItem,
  type CostVsSavingsBar,
  type ModelRoutingSlice,
  type OperationLatencyBar,
} from '../../lib/telemetryAnalytics';
import type { DocOpsDocument, DocOpsTelemetryMetric } from '../../lib/types';

export interface AwsTelemetryViewProps {
  readonly telemetryMetrics: readonly DocOpsTelemetryMetric[];
  readonly documents: readonly DocOpsDocument[];
  readonly isLoading: boolean;
  readonly isSynced: boolean;
}

interface CustomTooltipPayloadItem {
  readonly name?: string | number;
  readonly value?: number | string | readonly (number | string)[];
  readonly color?: string;
  readonly fill?: string;
  readonly dataKey?: string | number | ((entry: unknown) => unknown);
  readonly payload?: unknown;
}

interface CustomTooltipProps {
  readonly active?: boolean;
  readonly label?: string | number;
  readonly payload?: readonly CustomTooltipPayloadItem[];
}

const SKELETON_KPI_KEYS = ['events', 'latency', 'tokens', 'cost'] as const;
const SKELETON_CHART_KEYS = ['routing', 'latencies', 'savings'] as const;
const AXIS_TICK_STYLE = {
  fill: '#94A3B8',
  fontSize: 11,
  fontFamily: 'var(--font-mono)',
} as const;

function readTooltipNumericValue(
  value: CustomTooltipPayloadItem['value'],
): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'string') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function isModelRoutingSlice(value: unknown): value is ModelRoutingSlice {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as Partial<ModelRoutingSlice>;
  return (
    typeof candidate.key === 'string' &&
    typeof candidate.label === 'string' &&
    typeof candidate.count === 'number' &&
    typeof candidate.percentage === 'number' &&
    typeof candidate.tokens === 'number' &&
    typeof candidate.costUsd === 'number' &&
    typeof candidate.savedUsd === 'number' &&
    typeof candidate.fill === 'string'
  );
}

function isOperationLatencyBar(value: unknown): value is OperationLatencyBar {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as Partial<OperationLatencyBar>;
  return (
    typeof candidate.operation === 'string' &&
    typeof candidate.label === 'string' &&
    typeof candidate.count === 'number' &&
    typeof candidate.avgLatencyMs === 'number' &&
    typeof candidate.maxLatencyMs === 'number' &&
    typeof candidate.minLatencyMs === 'number'
  );
}

function isCostVsSavingsBar(value: unknown): value is CostVsSavingsBar {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as Partial<CostVsSavingsBar>;
  return (
    typeof candidate.operation === 'string' &&
    typeof candidate.label === 'string' &&
    typeof candidate.estimatedCostUsd === 'number' &&
    typeof candidate.cacheSavedUsd === 'number' &&
    typeof candidate.count === 'number'
  );
}

function formatLatencyAxisTick(value: unknown): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return '0 ms';
  }
  return `${Math.round(value)} ms`;
}

function formatUsdAxisTick(value: unknown): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return '$0.0000';
  }
  return `$${value.toFixed(4)}`;
}

function formatCompactOperationTick(value: unknown): string {
  if (typeof value !== 'string') {
    return '';
  }
  if (value.length <= 18) {
    return value;
  }
  return value
    .replace('Normalización', 'Norm.')
    .replace('PDF Multimodal', 'PDF Multi.');
}

function RoutingTooltip({ active, payload }: CustomTooltipProps): ReactElement | null {
  if (!active || !payload || payload.length === 0) {
    return null;
  }

  const firstItem = payload[0];
  const slice = isModelRoutingSlice(firstItem?.payload) ? firstItem.payload : null;
  if (!slice) {
    return null;
  }

  return (
    <div className="min-w-[210px] rounded-xl border border-border-strong bg-surface-elevated p-3 text-xs shadow-lg shadow-black/40">
      <div className="flex items-center gap-2 border-b border-border-subtle pb-2">
        <span
          className="h-2.5 w-2.5 shrink-0 rounded-full"
          style={{ backgroundColor: slice.fill }}
          aria-hidden="true"
        />
        <span className="font-semibold text-slate-100">{slice.label}</span>
      </div>
      <dl className="mt-2 space-y-1 text-slate-300">
        <div className="flex items-center justify-between gap-4">
          <dt className="text-slate-400">Invocaciones</dt>
          <dd className="font-mono font-semibold tabular-nums text-slate-100">
            {slice.count} ({slice.percentage.toFixed(1)}%)
          </dd>
        </div>
        <div className="flex items-center justify-between gap-4">
          <dt className="text-slate-400">Tokens totales</dt>
          <dd className="font-mono tabular-nums text-slate-200">
            {formatTokenCount(slice.tokens)}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-4">
          <dt className="text-slate-400">Costo IA</dt>
          <dd className="font-mono tabular-nums text-indigo-300">
            {formatAiCostUsd(slice.costUsd)}
          </dd>
        </div>
        {slice.savedUsd > 0 ? (
          <div className="flex items-center justify-between gap-4">
            <dt className="text-slate-400">Ahorro caché</dt>
            <dd className="font-mono font-semibold tabular-nums text-status-ok">
              {formatAiCostUsd(slice.savedUsd)}
            </dd>
          </div>
        ) : null}
      </dl>
    </div>
  );
}

function LatencyTooltip({
  active,
  label,
  payload,
}: CustomTooltipProps): ReactElement | null {
  if (!active || !payload || payload.length === 0) {
    return null;
  }

  const firstItem = payload[0];
  const bar = isOperationLatencyBar(firstItem?.payload) ? firstItem.payload : null;
  const heading = bar ? bar.label : typeof label === 'string' ? label : 'Operación';

  return (
    <div className="min-w-[220px] rounded-xl border border-border-strong bg-surface-elevated p-3 text-xs shadow-lg shadow-black/40">
      <div className="border-b border-border-subtle pb-2">
        <p className="font-semibold text-slate-100">{heading}</p>
        {bar ? (
          <p className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-400">
            {bar.count} {bar.count === 1 ? 'evento' : 'eventos'} · Mín.{' '}
            {formatLatencyMs(bar.minLatencyMs)}
          </p>
        ) : null}
      </div>
      <dl className="mt-2 space-y-1">
        {payload.map((entry, idx) => {
          const numericValue = readTooltipNumericValue(entry.value);
          const itemName =
            typeof entry.name === 'string' || typeof entry.name === 'number'
              ? String(entry.name)
              : `Serie ${idx + 1}`;
          const dotColor = entry.color ?? entry.fill ?? '#38BDF8';

          return (
            <div key={`${itemName}-${idx}`} className="flex items-center justify-between gap-4">
              <dt className="flex items-center gap-1.5 text-slate-300">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: dotColor }}
                  aria-hidden="true"
                />
                <span>{itemName}</span>
              </dt>
              <dd className="font-mono font-semibold tabular-nums text-slate-100">
                {formatLatencyMs(numericValue)}
              </dd>
            </div>
          );
        })}
      </dl>
    </div>
  );
}

function CostSavingsTooltip({
  active,
  label,
  payload,
}: CustomTooltipProps): ReactElement | null {
  if (!active || !payload || payload.length === 0) {
    return null;
  }

  const firstItem = payload[0];
  const bar = isCostVsSavingsBar(firstItem?.payload) ? firstItem.payload : null;
  const heading = bar ? bar.label : typeof label === 'string' ? label : 'Operación';

  return (
    <div className="min-w-[230px] rounded-xl border border-border-strong bg-surface-elevated p-3 text-xs shadow-lg shadow-black/40">
      <div className="border-b border-border-subtle pb-2">
        <p className="font-semibold text-slate-100">{heading}</p>
        {bar ? (
          <p className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-400">
            {bar.count} {bar.count === 1 ? 'operación registrada' : 'operaciones registradas'}
          </p>
        ) : null}
      </div>
      <dl className="mt-2 space-y-1">
        {payload.map((entry, idx) => {
          const numericValue = readTooltipNumericValue(entry.value);
          const itemName =
            typeof entry.name === 'string' || typeof entry.name === 'number'
              ? String(entry.name)
              : `Serie ${idx + 1}`;
          const dotColor = entry.color ?? entry.fill ?? '#6366F1';

          return (
            <div key={`${itemName}-${idx}`} className="flex items-center justify-between gap-4">
              <dt className="flex items-center gap-1.5 text-slate-300">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: dotColor }}
                  aria-hidden="true"
                />
                <span>{itemName}</span>
              </dt>
              <dd className="font-mono font-semibold tabular-nums text-slate-100">
                {formatAiCostUsd(numericValue)}
              </dd>
            </div>
          );
        })}
      </dl>
    </div>
  );
}

function renderServiceIcon(serviceId: string): ReactElement {
  switch (serviceId) {
    case 'amplify':
      return <Globe className="h-4 w-4 text-accent-cyan" aria-hidden="true" />;
    case 'cognito':
      return <ShieldCheck className="h-4 w-4 text-accent-indigo" aria-hidden="true" />;
    case 's3':
      return <HardDrive className="h-4 w-4 text-accent-cyan" aria-hidden="true" />;
    case 'eventbridge':
      return <Zap className="h-4 w-4 text-status-warn" aria-hidden="true" />;
    case 'lambda':
      return <Cpu className="h-4 w-4 text-accent-indigo" aria-hidden="true" />;
    case 'textract':
      return <ScanText className="h-4 w-4 text-accent-cyan" aria-hidden="true" />;
    case 'bedrock':
      return <Sparkles className="h-4 w-4 text-accent-indigo" aria-hidden="true" />;
    case 'appsync':
      return <Radio className="h-4 w-4 text-status-ok" aria-hidden="true" />;
    case 'dynamodb':
      return <Database className="h-4 w-4 text-status-ok" aria-hidden="true" />;
    case 'sns':
      return <BellRing className="h-4 w-4 text-status-warn" aria-hidden="true" />;
    case 'cloudwatch':
      return <Activity className="h-4 w-4 text-status-ok" aria-hidden="true" />;
    default:
      return <Server className="h-4 w-4 text-slate-300" aria-hidden="true" />;
  }
}

function formatServiceIndex(index: number): string {
  return index < 10 ? `0${index}` : `${index}`;
}

/**
 * Vista de observabilidad FinOps y telemetría AWS en tiempo real con gráficas Recharts e inventario de los 11 servicios.
 */
export function AwsTelemetryView({
  telemetryMetrics,
  documents,
  isLoading,
  isSynced,
}: AwsTelemetryViewProps): ReactElement {
  const overview = useMemo(
    () => computeTelemetryOverview(telemetryMetrics, documents),
    [telemetryMetrics, documents],
  );

  const routingData = useMemo(
    () => buildModelRoutingData(telemetryMetrics),
    [telemetryMetrics],
  );

  const totalRoutingEvents = useMemo(
    () => routingData.reduce((acc, slice) => acc + slice.count, 0),
    [routingData],
  );

  const latencyData = useMemo(
    () => buildOperationLatencyData(telemetryMetrics),
    [telemetryMetrics],
  );

  const costSavingsData = useMemo(
    () => buildCostVsSavingsData(telemetryMetrics),
    [telemetryMetrics],
  );

  const awsServices: readonly AwsServiceSummaryItem[] = useMemo(
    () => buildAwsArchitectureSummary(documents, telemetryMetrics),
    [documents, telemetryMetrics],
  );

  const showSkeleton = isLoading && telemetryMetrics.length === 0;

  return (
    <div className="space-y-5">
      {/* Encabezado editorial limpio */}
      <header
        aria-labelledby="telemetry-view-heading"
        className="flex flex-wrap items-center justify-between gap-3"
      >
        <div>
          <h1
            id="telemetry-view-heading"
            className="text-lg font-semibold tracking-tight text-slate-50 sm:text-xl"
          >
            Telemetría AWS y FinOps
          </h1>
          <p className="mt-0.5 text-sm text-slate-400">
            Métricas en tiempo real de Model Routing, latencias por operación y ahorro por caché SHA-256.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isSynced ? (
            <span className="badge-cyan font-mono tabular-nums">Sincronizando...</span>
          ) : null}
          <span className="badge-neutral font-mono tabular-nums">
            {overview.totalEvents}{' '}
            {overview.totalEvents === 1 ? 'evento' : 'eventos'} · {awsServices.length} servicios AWS
          </span>
        </div>
      </header>

      {showSkeleton ? (
        <>
          <section
            aria-label="Cargando indicadores de telemetría"
            aria-busy="true"
            className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4"
          >
            {SKELETON_KPI_KEYS.map((key) => (
              <div key={key} className="finops-card motion-safe:animate-pulse p-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="h-3.5 w-32 rounded bg-surface-elevated" />
                  <div className="h-4 w-4 rounded bg-surface-elevated" />
                </div>
                <div className="mt-3 h-7 w-28 rounded bg-surface-elevated" />
                <div className="mt-4 h-3 w-full rounded bg-surface-elevated" />
              </div>
            ))}
          </section>

          <section
            aria-label="Cargando gráficas de telemetría"
            aria-busy="true"
            className="grid grid-cols-1 gap-5 xl:grid-cols-2"
          >
            {SKELETON_CHART_KEYS.map((key, idx) => (
              <div
                key={key}
                className={`finops-card motion-safe:animate-pulse p-5 ${
                  idx === 0 ? 'xl:col-span-2' : ''
                }`}
              >
                <div className="h-4 w-56 rounded bg-surface-elevated" />
                <div className="mt-4 h-[280px] w-full rounded-lg bg-surface-elevated/60" />
              </div>
            ))}
          </section>
        </>
      ) : (
        <>
          {/* Tira de 4 KPIs reales de telemetría */}
          <section
            aria-label="Indicadores de telemetría FinOps"
            className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4"
          >
            {/* 1. Eventos Registrados */}
            <article className="finops-card flex flex-col justify-between p-4 transition-colors hover:border-border-strong">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-xs font-medium text-slate-400">
                    Eventos Registrados
                  </h2>
                  <Activity className="h-4 w-4 shrink-0 text-accent-indigo" aria-hidden="true" />
                </div>
                <p className="mt-2.5 font-mono font-mono-nums text-2xl font-semibold tracking-tight tabular-nums text-slate-50">
                  {formatTokenCount(overview.totalEvents)}
                </p>
              </div>
              <div className="mt-3 space-y-1 border-t border-border-subtle pt-2.5 text-xs text-slate-400">
                <p className="flex flex-wrap items-center gap-x-1.5">
                  <span className="font-mono font-mono-nums font-medium tabular-nums text-status-ok">
                    {overview.cacheHitEvents}
                  </span>
                  <span>
                    {overview.cacheHitEvents === 1 ? 'caché hit' : 'caché hits'} SHA-256
                  </span>
                </p>
                <p className="text-[11px] text-slate-400">
                  Sobre{' '}
                  <span className="font-mono font-mono-nums tabular-nums text-slate-200">
                    {documents.length}
                  </span>{' '}
                  {documents.length === 1 ? 'documento' : 'documentos'} en cartera
                </p>
              </div>
            </article>

            {/* 2. Latencia Promedio */}
            <article className="finops-card flex flex-col justify-between p-4 transition-colors hover:border-border-strong">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-xs font-medium text-slate-400">
                    Latencia Promedio
                  </h2>
                  <Clock className="h-4 w-4 shrink-0 text-accent-cyan" aria-hidden="true" />
                </div>
                <p className="mt-2.5 font-mono font-mono-nums text-2xl font-semibold tracking-tight tabular-nums text-accent-cyan">
                  {overview.totalEvents > 0 ? formatLatencyMs(overview.avgLatencyMs) : '—'}
                </p>
              </div>
              <div className="mt-3 space-y-1 border-t border-border-subtle pt-2.5 text-xs text-slate-400">
                <p>Promedio por operación registrada</p>
                <p className="text-[11px] text-slate-400">
                  Costo prom./doc:{' '}
                  <span className="font-mono font-mono-nums tabular-nums text-slate-200">
                    {formatAiCostUsd(overview.avgCostPerDocumentUsd)}
                  </span>
                </p>
              </div>
            </article>

            {/* 3. Tokens Consumidos */}
            <article className="finops-card flex flex-col justify-between p-4 transition-colors hover:border-border-strong">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-xs font-medium text-slate-400">
                    Tokens Consumidos
                  </h2>
                  <Cpu className="h-4 w-4 shrink-0 text-accent-cyan" aria-hidden="true" />
                </div>
                <p className="mt-2.5 font-mono font-mono-nums text-2xl font-semibold tracking-tight tabular-nums text-slate-50">
                  {formatTokenCount(overview.totalTokens)}
                </p>
              </div>
              <div className="mt-3 space-y-1 border-t border-border-subtle pt-2.5 text-xs text-slate-400">
                <p className="flex flex-wrap items-center gap-x-1.5">
                  <span className="font-mono font-mono-nums font-medium tabular-nums text-slate-200">
                    {formatTokenCount(overview.totalInputTokens)}
                  </span>
                  <span>entrada</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono font-mono-nums font-medium tabular-nums text-slate-200">
                    {formatTokenCount(overview.totalOutputTokens)}
                  </span>
                  <span>salida</span>
                </p>
                <p className="text-[11px] text-slate-400">Conteo Bedrock Converse API</p>
              </div>
            </article>

            {/* 4. Ahorro Caché SHA-256 / Costo IA */}
            <article className="finops-card flex flex-col justify-between p-4 transition-colors hover:border-border-strong">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-xs font-medium text-slate-400">
                    Ahorro Caché SHA-256
                  </h2>
                  <Coins className="h-4 w-4 shrink-0 text-status-ok" aria-hidden="true" />
                </div>
                <div className="mt-2.5 flex flex-wrap items-baseline gap-x-2 gap-y-1">
                  <span className="whitespace-nowrap font-mono font-mono-nums text-xl font-semibold tracking-tight tabular-nums text-status-ok xl:text-[22px]">
                    {formatAiCostUsd(overview.totalCacheSavedUsd)}
                  </span>
                  <span
                    className={`whitespace-nowrap font-mono font-mono-nums text-[11px] tabular-nums ${
                      overview.totalCacheSavedUsd > 0 ? 'badge-ok' : 'badge-neutral'
                    }`}
                  >
                    {overview.savingsRatePercent.toFixed(1)}% ahorro
                  </span>
                </div>
                <p className="mt-1.5 text-xs text-slate-300">
                  Costo IA real:{' '}
                  <span className="whitespace-nowrap font-mono font-mono-nums font-medium tabular-nums text-slate-100">
                    {formatAiCostUsd(overview.totalAiCostUsd)}
                  </span>
                </p>
              </div>
              <div className="mt-3 space-y-1 border-t border-border-subtle pt-2.5 text-xs text-slate-400">
                <p className="text-[11px] text-slate-400">
                  Deduplicación frente a consumo Bedrock/Textract
                </p>
              </div>
            </article>
          </section>

          {/* Estado vacío honesto o 3 Gráficas Recharts */}
          {telemetryMetrics.length === 0 ? (
            <section
              aria-label="Sin métricas de telemetría registradas"
              className="finops-card flex flex-col items-center justify-center px-6 py-12 text-center"
            >
              <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-border-strong bg-surface-elevated">
                <Layers className="h-5 w-5 text-accent-cyan" aria-hidden="true" />
              </div>
              <h2 className="mt-4 text-base font-semibold text-slate-100">
                Aún no existen eventos en TelemetryMetric
              </h2>
              <p className="mt-2 max-w-xl text-sm text-slate-400">
                Las gráficas se alimentan exclusivamente de ejecuciones reales en AWS Lambda,
                Amazon Textract, Amazon Bedrock y caché SHA-256. Sube un documento o ejecuta el
                escenario demo desde{' '}
                <span className="font-medium text-slate-200">Auditoría</span> o realiza una
                consulta en <span className="font-medium text-slate-200">Copiloto IA</span> para
                observar la telemetría en vivo.
              </p>
            </section>
          ) : (
            <div className="space-y-5">
              {/* Gráfica 1: Distribución Model Routing */}
              <section
                aria-labelledby="chart-routing-heading"
                className="finops-card p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border-subtle pb-4">
                  <div>
                    <h2
                      id="chart-routing-heading"
                      className="text-sm font-semibold text-slate-100 sm:text-base"
                    >
                      Distribución Model Routing (Nova Lite vs. Nova Pro vs. Caché SHA-256)
                    </h2>
                    <p className="mt-1 text-xs text-slate-400">
                      Proporción de invocaciones entre normalización rápida, auditoría profunda e
                      intercepción determinística sin consumo IA.
                    </p>
                  </div>
                  <span className="badge-cyan font-mono tabular-nums">
                    {routingData.length}{' '}
                    {routingData.length === 1 ? 'ruta activa' : 'rutas activas'}
                  </span>
                </div>

                <div className="mt-5 grid grid-cols-1 items-center gap-6 lg:grid-cols-12">
                  <div className="lg:col-span-5">
                    <div className="relative h-[280px] w-full">
                      <ResponsiveContainer width="100%" height={280} minWidth={0}>
                        <PieChart>
                          <Pie
                            data={routingData}
                            dataKey="count"
                            nameKey="label"
                            cx="50%"
                            cy="50%"
                            innerRadius={62}
                            outerRadius={94}
                            paddingAngle={3}
                            stroke="#0B1120"
                            strokeWidth={2}
                          >
                            {routingData.map((entry) => (
                              <Cell key={entry.key} fill={entry.fill} />
                            ))}
                          </Pie>
                          <Tooltip content={<RoutingTooltip />} />
                        </PieChart>
                      </ResponsiveContainer>

                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center"
                      >
                        <span className="font-mono font-mono-nums text-2xl font-semibold tracking-tight tabular-nums text-slate-50">
                          {formatTokenCount(totalRoutingEvents)}
                        </span>
                        <span className="text-xs font-medium text-slate-400">
                          {totalRoutingEvents === 1 ? 'evento' : 'eventos'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="lg:col-span-7">
                    <ul className="divide-y divide-border-subtle">
                      {routingData.map((slice) => {
                        const barWidthPct = Math.min(100, Math.max(2, slice.percentage));

                        return (
                          <li
                            key={slice.key}
                            className="space-y-2 py-3.5 first:pt-0 last:pb-0"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2.5">
                                <span
                                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                                  style={{ backgroundColor: slice.fill }}
                                  aria-hidden="true"
                                />
                                <span className="text-sm font-medium text-slate-100">
                                  {slice.label}
                                </span>
                              </div>
                              <span className="font-mono text-sm font-semibold tabular-nums text-slate-100">
                                {slice.percentage.toFixed(1)}%
                              </span>
                            </div>

                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-elevated">
                              <div
                                className="h-full rounded-full transition-all motion-reduce:transition-none"
                                style={{
                                  width: `${barWidthPct}%`,
                                  backgroundColor: slice.fill,
                                }}
                              />
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs tabular-nums text-slate-400">
                              <span>
                                {slice.count}{' '}
                                {slice.count === 1 ? 'invocación' : 'invocaciones'} ·{' '}
                                {formatTokenCount(slice.tokens)} tokens
                              </span>

                              <span>
                                {slice.savedUsd > 0 && slice.costUsd === 0 ? (
                                  <span className="text-status-ok">
                                    Ahorro {formatAiCostUsd(slice.savedUsd)}
                                  </span>
                                ) : (
                                  <>
                                    Costo {formatAiCostUsd(slice.costUsd)}
                                    {slice.savedUsd > 0
                                      ? ` · Ahorro ${formatAiCostUsd(slice.savedUsd)}`
                                      : ''}
                                  </>
                                )}
                              </span>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                </div>
              </section>

              {/* Gráficas 2 y 3: Latencias + Costo vs Ahorro */}
              <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
                {/* Gráfica 2: Latencias por Operación */}
                <section
                  aria-labelledby="chart-latency-heading"
                  className="finops-card p-5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border-subtle pb-4">
                    <div>
                      <h2
                        id="chart-latency-heading"
                        className="text-sm font-semibold text-slate-100 sm:text-base"
                      >
                        Latencias por Operación (ms)
                      </h2>
                      <p className="mt-1 text-xs text-slate-400">
                        Comparación entre tiempo promedio y pico máximo por etapa del pipeline.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-300">
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          className="h-2.5 w-2.5 rounded-sm bg-accent-cyan"
                          aria-hidden="true"
                        />
                        Promedio (ms)
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          className="h-2.5 w-2.5 rounded-sm bg-accent-indigo"
                          aria-hidden="true"
                        />
                        Máxima (ms)
                      </span>
                    </div>
                  </div>

                  <div className="mt-4 h-[280px] w-full">
                    <ResponsiveContainer width="100%" height={280} minWidth={0}>
                      <BarChart
                        data={latencyData}
                        margin={{ top: 12, right: 12, left: 4, bottom: 8 }}
                      >
                        <CartesianGrid
                          stroke="#1F2937"
                          strokeDasharray="3 3"
                          vertical={false}
                        />
                        <XAxis
                          dataKey="label"
                          tick={AXIS_TICK_STYLE}
                          axisLine={{ stroke: '#1F2937' }}
                          tickLine={false}
                          interval={0}
                          height={44}
                          tickMargin={8}
                          tickFormatter={formatCompactOperationTick}
                        />
                        <YAxis
                          tick={AXIS_TICK_STYLE}
                          axisLine={false}
                          tickLine={false}
                          width={64}
                          tickFormatter={formatLatencyAxisTick}
                        />
                        <Tooltip
                          content={<LatencyTooltip />}
                          cursor={{ fill: 'rgba(56, 189, 248, 0.08)' }}
                        />
                        <Bar
                          dataKey="avgLatencyMs"
                          name="Promedio (ms)"
                          fill="#38BDF8"
                          radius={[6, 6, 0, 0]}
                          maxBarSize={34}
                        />
                        <Bar
                          dataKey="maxLatencyMs"
                          name="Máxima (ms)"
                          fill="#6366F1"
                          radius={[6, 6, 0, 0]}
                          maxBarSize={34}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </section>

                {/* Gráfica 3: Comparativa Costo IA vs Ahorro por Deduplicación */}
                <section
                  aria-labelledby="chart-cost-savings-heading"
                  className="finops-card p-5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border-subtle pb-4">
                    <div>
                      <h2
                        id="chart-cost-savings-heading"
                        className="text-sm font-semibold text-slate-100 sm:text-base"
                      >
                        Costo IA vs. Ahorro por Deduplicación (USD)
                      </h2>
                      <p className="mt-1 text-xs text-slate-400">
                        Consumo real acumulado frente al gasto evitado por caché SHA-256.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-300">
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          className="h-2.5 w-2.5 rounded-sm bg-accent-indigo"
                          aria-hidden="true"
                        />
                        Costo IA (USD)
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          className="h-2.5 w-2.5 rounded-sm bg-status-ok"
                          aria-hidden="true"
                        />
                        Ahorro Caché SHA-256 (USD)
                      </span>
                    </div>
                  </div>

                  <div className="mt-4 h-[280px] w-full">
                    <ResponsiveContainer width="100%" height={280} minWidth={0}>
                      <BarChart
                        data={costSavingsData}
                        margin={{ top: 12, right: 12, left: 8, bottom: 8 }}
                      >
                        <CartesianGrid
                          stroke="#1F2937"
                          strokeDasharray="3 3"
                          vertical={false}
                        />
                        <XAxis
                          dataKey="label"
                          tick={AXIS_TICK_STYLE}
                          axisLine={{ stroke: '#1F2937' }}
                          tickLine={false}
                          interval={0}
                          height={44}
                          tickMargin={8}
                          tickFormatter={formatCompactOperationTick}
                        />
                        <YAxis
                          tick={AXIS_TICK_STYLE}
                          axisLine={false}
                          tickLine={false}
                          width={74}
                          tickFormatter={formatUsdAxisTick}
                        />
                        <Tooltip
                          content={<CostSavingsTooltip />}
                          cursor={{ fill: 'rgba(16, 185, 129, 0.08)' }}
                        />
                        <Bar
                          dataKey="estimatedCostUsd"
                          name="Costo IA (USD)"
                          fill="#6366F1"
                          radius={[6, 6, 0, 0]}
                          maxBarSize={34}
                        />
                        <Bar
                          dataKey="cacheSavedUsd"
                          name="Ahorro Caché SHA-256 (USD)"
                          fill="#10B981"
                          radius={[6, 6, 0, 0]}
                          maxBarSize={34}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </section>
              </div>
            </div>
          )}
        </>
      )}

      {/* Sección inferior: Arquitectura de 11 Servicios AWS Integrados */}
      <section aria-labelledby="aws-services-heading" className="finops-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle px-5 py-4">
          <div>
            <h2
              id="aws-services-heading"
              className="text-sm font-semibold text-slate-100 sm:text-base"
            >
              Arquitectura de 11 Servicios AWS Integrados
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Topología serverless orientada a eventos sobre AWS Amplify Gen 2 con métricas en vivo.
            </p>
          </div>
          <span className="badge-ok font-mono tabular-nums">
            {awsServices.length} servicios activos
          </span>
        </div>

        <div className="grid grid-cols-1 gap-px bg-border-subtle sm:grid-cols-2 lg:grid-cols-3">
          {awsServices.map((service) => (
            <article
              key={service.id}
              className="flex flex-col justify-between bg-surface p-4 transition-colors hover:bg-surface-elevated/45"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    {renderServiceIcon(service.id)}
                    <div>
                      <h3 className="text-sm font-semibold text-slate-100">{service.name}</h3>
                      <p className="text-xs text-slate-400">{service.category}</p>
                    </div>
                  </div>
                  <span className="font-mono text-xs font-semibold tabular-nums text-slate-400">
                    #{formatServiceIndex(service.index)}
                  </span>
                </div>

                <p className="mt-2.5 text-xs leading-relaxed text-slate-300">{service.role}</p>
              </div>

              <p className="mt-3 font-mono text-[11px] font-medium tabular-nums text-accent-cyan">
                {service.liveMetricLabel}
              </p>
            </article>
          ))}
          <div aria-hidden="true" className="hidden bg-surface/75 sm:block" />
        </div>
      </section>
    </div>
  );
}
