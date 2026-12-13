import type { DocOpsDocument, DocOpsTelemetryMetric } from './types';

export type ModelRouteKey = 'NOVA_LITE' | 'NOVA_PRO' | 'CACHE_SHA256' | 'OTHER';

export interface ModelRoutingSlice {
  readonly key: ModelRouteKey;
  readonly label: string;
  readonly count: number;
  readonly percentage: number;
  readonly tokens: number;
  readonly costUsd: number;
  readonly savedUsd: number;
  readonly fill: string;
}

export interface OperationLatencyBar {
  readonly operation: string;
  readonly label: string;
  readonly count: number;
  readonly avgLatencyMs: number;
  readonly maxLatencyMs: number;
  readonly minLatencyMs: number;
}

export interface CostVsSavingsBar {
  readonly operation: string;
  readonly label: string;
  readonly estimatedCostUsd: number;
  readonly cacheSavedUsd: number;
  readonly count: number;
}

export interface TelemetryOverviewSummary {
  readonly totalEvents: number;
  readonly totalAiCostUsd: number;
  readonly totalCacheSavedUsd: number;
  readonly savingsRatePercent: number;
  readonly avgLatencyMs: number;
  readonly totalInputTokens: number;
  readonly totalOutputTokens: number;
  readonly totalTokens: number;
  readonly cacheHitEvents: number;
  readonly avgCostPerDocumentUsd: number;
}

export interface AwsServiceSummaryItem {
  readonly id: string;
  readonly index: number;
  readonly name: string;
  readonly category: string;
  readonly role: string;
  readonly liveMetricLabel: string;
}

interface ModelRouteMeta {
  readonly label: string;
  readonly fill: string;
}

const MODEL_ROUTE_ORDER: readonly ModelRouteKey[] = [
  'NOVA_LITE',
  'NOVA_PRO',
  'CACHE_SHA256',
  'OTHER',
];

const MODEL_ROUTE_META: Readonly<Record<ModelRouteKey, ModelRouteMeta>> = {
  NOVA_LITE: {
    label: 'Amazon Nova Lite',
    fill: '#38BDF8',
  },
  NOVA_PRO: {
    label: 'Amazon Nova Pro',
    fill: '#6366F1',
  },
  CACHE_SHA256: {
    label: 'Caché SHA-256',
    fill: '#10B981',
  },
  OTHER: {
    label: 'Otros Motores',
    fill: '#F59E0B',
  },
};

const OPERATION_ORDER: readonly string[] = [
  'CACHE_DEDUP',
  'DOCUMENT_NORMALIZE',
  'DOCUMENT_AUDIT',
  'PDF_MULTIMODAL_EXTRACT',
  'COPILOT_CHAT',
];

const OPERATION_LABELS: Readonly<Record<string, string>> = {
  CACHE_DEDUP: 'Caché SHA-256',
  DOCUMENT_NORMALIZE: 'Normalización (Lite)',
  DOCUMENT_AUDIT: 'Auditoría IA (Pro)',
  PDF_MULTIMODAL_EXTRACT: 'PDF Multimodal (Pro)',
  COPILOT_CHAT: 'Copiloto IA (Pro)',
};

const NOVA_PRO_OPERATIONS: ReadonlySet<string> = new Set([
  'DOCUMENT_AUDIT',
  'COPILOT_CHAT',
  'PDF_MULTIMODAL_EXTRACT',
]);

const INTEGER_FORMATTER = new Intl.NumberFormat('en-US', {
  maximumFractionDigits: 0,
});

function readNonNegativeFinite(value: number | null | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return 0;
  }
  return value;
}

function readNonNegativeInt(value: number | null | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return 0;
  }
  return Math.round(value);
}

function readValidLatencyMs(value: number | null | undefined): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return null;
  }
  return Math.round(value);
}

function round1(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 0;
  }
  const rounded = Math.round((value + Number.EPSILON) * 10) / 10;
  return rounded === 0 ? 0 : rounded;
}

function round4(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 0;
  }
  const rounded = Math.round((value + Number.EPSILON) * 10_000) / 10_000;
  return rounded === 0 ? 0 : rounded;
}

function round6(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 0;
  }
  const rounded = Math.round((value + Number.EPSILON) * 1_000_000) / 1_000_000;
  return rounded === 0 ? 0 : rounded;
}

function normalizeOperationKey(operation: string): string {
  const trimmed = typeof operation === 'string' ? operation.trim() : '';
  if (trimmed.length === 0) {
    return 'SIN_OPERACION';
  }
  const upper = trimmed.toUpperCase();
  if (Object.prototype.hasOwnProperty.call(OPERATION_LABELS, upper)) {
    return upper;
  }
  return trimmed;
}

function collectOrderedOperations(metrics: readonly DocOpsTelemetryMetric[]): string[] {
  const present = new Set<string>();
  for (const metric of metrics) {
    present.add(normalizeOperationKey(metric.operation));
  }

  const ordered: string[] = [];
  for (const knownOp of OPERATION_ORDER) {
    if (present.has(knownOp)) {
      ordered.push(knownOp);
      present.delete(knownOp);
    }
  }

  const extras = Array.from(present).sort((left, right) => left.localeCompare(right));
  return [...ordered, ...extras];
}

function pluralizeEs(count: number, singular: string, plural: string): string {
  return count === 1 ? singular : plural;
}

function formatInteger(value: number): string {
  return INTEGER_FORMATTER.format(Math.max(0, Math.round(value)));
}

/**
 * Clasifica un registro de telemetria dentro de las rutas de ejecucion (Nova Lite, Nova Pro, Cache SHA-256 u Otros).
 */
export function classifyTelemetryRoute(metric: DocOpsTelemetryMetric): ModelRouteKey {
  const modelNormalized = typeof metric.modelId === 'string' ? metric.modelId.trim().toLowerCase() : '';
  const opNormalized = typeof metric.operation === 'string' ? metric.operation.trim().toUpperCase() : '';

  if (modelNormalized === 'sha256_cache' || opNormalized === 'CACHE_DEDUP') {
    return 'CACHE_SHA256';
  }

  if (modelNormalized.includes('nova-lite')) {
    return 'NOVA_LITE';
  }

  if (modelNormalized.includes('nova-pro')) {
    return 'NOVA_PRO';
  }

  if (opNormalized === 'DOCUMENT_NORMALIZE') {
    return 'NOVA_LITE';
  }

  if (NOVA_PRO_OPERATIONS.has(opNormalized)) {
    return 'NOVA_PRO';
  }

  return 'OTHER';
}

/**
 * Traduce el codigo de operacion de telemetria a una etiqueta legible en espanol.
 */
export function getTelemetryOperationLabel(operation: string): string {
  if (typeof operation !== 'string') {
    return '';
  }

  const trimmed = operation.trim();
  if (trimmed.length === 0) {
    return '';
  }

  const upper = trimmed.toUpperCase();
  if (Object.prototype.hasOwnProperty.call(OPERATION_LABELS, upper)) {
    return OPERATION_LABELS[upper] ?? trimmed;
  }

  return trimmed;
}

/**
 * Construye la distribucion de invocaciones, tokens y costos por ruta de Model Routing y Cache SHA-256.
 */
export function buildModelRoutingData(
  metrics: readonly DocOpsTelemetryMetric[],
): ModelRoutingSlice[] {
  if (metrics.length === 0) {
    return [];
  }

  interface MutableRouteBucket {
    count: number;
    tokens: number;
    costUsd: number;
    savedUsd: number;
  }

  const buckets = new Map<ModelRouteKey, MutableRouteBucket>();
  for (const key of MODEL_ROUTE_ORDER) {
    buckets.set(key, {
      count: 0,
      tokens: 0,
      costUsd: 0,
      savedUsd: 0,
    });
  }

  for (const metric of metrics) {
    const route = classifyTelemetryRoute(metric);
    const bucket = buckets.get(route);
    if (!bucket) {
      continue;
    }

    bucket.count += 1;
    bucket.tokens +=
      readNonNegativeInt(metric.inputTokens) + readNonNegativeInt(metric.outputTokens);
    bucket.costUsd += readNonNegativeFinite(metric.estimatedCostUsd);
    bucket.savedUsd += readNonNegativeFinite(metric.cacheSavedUsd);
  }

  const totalEvents = metrics.length;
  const slices: ModelRoutingSlice[] = [];

  for (const key of MODEL_ROUTE_ORDER) {
    const bucket = buckets.get(key);
    if (!bucket || bucket.count === 0) {
      continue;
    }

    const meta = MODEL_ROUTE_META[key];
    slices.push({
      key,
      label: meta.label,
      count: bucket.count,
      percentage: round1((bucket.count / totalEvents) * 100),
      tokens: bucket.tokens,
      costUsd: round4(bucket.costUsd),
      savedUsd: round4(bucket.savedUsd),
      fill: meta.fill,
    });
  }

  return slices;
}

/**
 * Agrupa latencias promedio, minima y maxima (en milisegundos enteros) por operacion en orden determinista.
 */
export function buildOperationLatencyData(
  metrics: readonly DocOpsTelemetryMetric[],
): OperationLatencyBar[] {
  if (metrics.length === 0) {
    return [];
  }

  interface MutableLatencyBucket {
    count: number;
    validLatencyCount: number;
    sumLatencyMs: number;
    minLatencyMs: number;
    maxLatencyMs: number;
  }

  const buckets = new Map<string, MutableLatencyBucket>();

  for (const metric of metrics) {
    const opKey = normalizeOperationKey(metric.operation);
    let bucket = buckets.get(opKey);
    if (!bucket) {
      bucket = {
        count: 0,
        validLatencyCount: 0,
        sumLatencyMs: 0,
        minLatencyMs: Number.POSITIVE_INFINITY,
        maxLatencyMs: 0,
      };
      buckets.set(opKey, bucket);
    }

    bucket.count += 1;
    const validLatency = readValidLatencyMs(metric.latencyMs);
    if (validLatency !== null) {
      bucket.validLatencyCount += 1;
      bucket.sumLatencyMs += validLatency;
      if (validLatency < bucket.minLatencyMs) {
        bucket.minLatencyMs = validLatency;
      }
      if (validLatency > bucket.maxLatencyMs) {
        bucket.maxLatencyMs = validLatency;
      }
    }
  }

  const orderedOperations = collectOrderedOperations(metrics);
  const bars: OperationLatencyBar[] = [];

  for (const operation of orderedOperations) {
    const bucket = buckets.get(operation);
    if (!bucket || bucket.count === 0) {
      continue;
    }

    const hasValidLatencies = bucket.validLatencyCount > 0;
    const label =
      operation === 'SIN_OPERACION' ? 'Sin operación' : getTelemetryOperationLabel(operation);

    bars.push({
      operation,
      label,
      count: bucket.count,
      avgLatencyMs: hasValidLatencies
        ? Math.round(bucket.sumLatencyMs / bucket.validLatencyCount)
        : 0,
      maxLatencyMs: hasValidLatencies ? bucket.maxLatencyMs : 0,
      minLatencyMs: hasValidLatencies ? bucket.minLatencyMs : 0,
    });
  }

  return bars;
}

/**
 * Agrupa costos reales de IA frente al ahorro por deduplicacion SHA-256 por operacion.
 */
export function buildCostVsSavingsData(
  metrics: readonly DocOpsTelemetryMetric[],
): CostVsSavingsBar[] {
  if (metrics.length === 0) {
    return [];
  }

  interface MutableCostBucket {
    count: number;
    estimatedCostUsd: number;
    cacheSavedUsd: number;
  }

  const buckets = new Map<string, MutableCostBucket>();

  for (const metric of metrics) {
    const opKey = normalizeOperationKey(metric.operation);
    let bucket = buckets.get(opKey);
    if (!bucket) {
      bucket = {
        count: 0,
        estimatedCostUsd: 0,
        cacheSavedUsd: 0,
      };
      buckets.set(opKey, bucket);
    }

    bucket.count += 1;
    bucket.estimatedCostUsd += readNonNegativeFinite(metric.estimatedCostUsd);
    bucket.cacheSavedUsd += readNonNegativeFinite(metric.cacheSavedUsd);
  }

  const orderedOperations = collectOrderedOperations(metrics);
  const bars: CostVsSavingsBar[] = [];

  for (const operation of orderedOperations) {
    const bucket = buckets.get(operation);
    if (!bucket || bucket.count === 0) {
      continue;
    }

    const label =
      operation === 'SIN_OPERACION' ? 'Sin operación' : getTelemetryOperationLabel(operation);

    bars.push({
      operation,
      label,
      estimatedCostUsd: round4(bucket.estimatedCostUsd),
      cacheSavedUsd: round4(bucket.cacheSavedUsd),
      count: bucket.count,
    });
  }

  return bars;
}

/**
 * Calcula los totales reales de telemetria FinOps, latencia media, tokens y tasa de ahorro.
 */
export function computeTelemetryOverview(
  metrics: readonly DocOpsTelemetryMetric[],
  documents: readonly DocOpsDocument[],
): TelemetryOverviewSummary {
  let rawCostUsd = 0;
  let rawSavedUsd = 0;
  let sumLatencyMs = 0;
  let validLatencyCount = 0;
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let cacheHitEvents = 0;

  for (const metric of metrics) {
    rawCostUsd += readNonNegativeFinite(metric.estimatedCostUsd);
    rawSavedUsd += readNonNegativeFinite(metric.cacheSavedUsd);

    const validLatency = readValidLatencyMs(metric.latencyMs);
    if (validLatency !== null) {
      sumLatencyMs += validLatency;
      validLatencyCount += 1;
    }

    totalInputTokens += readNonNegativeInt(metric.inputTokens);
    totalOutputTokens += readNonNegativeInt(metric.outputTokens);

    if (classifyTelemetryRoute(metric) === 'CACHE_SHA256') {
      cacheHitEvents += 1;
    }
  }

  const totalAiCostUsd = round6(rawCostUsd);
  const totalCacheSavedUsd = round6(rawSavedUsd);
  const denominator = totalAiCostUsd + totalCacheSavedUsd;
  const savingsRatePercent =
    denominator > 0 ? round1((totalCacheSavedUsd / denominator) * 100) : 0;

  const avgLatencyMs =
    validLatencyCount > 0 ? Math.round(sumLatencyMs / validLatencyCount) : 0;
  const totalTokens = totalInputTokens + totalOutputTokens;
  const avgCostPerDocumentUsd =
    documents.length > 0 ? round6(totalAiCostUsd / documents.length) : 0;

  return {
    totalEvents: metrics.length,
    totalAiCostUsd,
    totalCacheSavedUsd,
    savingsRatePercent,
    avgLatencyMs,
    totalInputTokens,
    totalOutputTokens,
    totalTokens,
    cacheHitEvents,
    avgCostPerDocumentUsd,
  };
}

/**
 * Construye el inventario de los 11 servicios AWS integrados con metricas derivadas exclusivamente de datos reales.
 */
export function buildAwsArchitectureSummary(
  documents: readonly DocOpsDocument[],
  metrics: readonly DocOpsTelemetryMetric[],
): AwsServiceSummaryItem[] {
  const overview = computeTelemetryOverview(metrics, documents);
  const totalDocs = documents.length;
  const totalMetrics = metrics.length;

  let reviewedDocsCount = 0;
  let textractDocsCount = 0;
  let pdfFallbackDocsCount = 0;
  let cacheHitDocsCount = 0;
  let alertEligibleDocsCount = 0;

  for (const doc of documents) {
    if (typeof doc.reviewedByEmail === 'string' && doc.reviewedByEmail.trim().length > 0) {
      reviewedDocsCount += 1;
    }

    const engine =
      typeof doc.extractionEngine === 'string' ? doc.extractionEngine.trim().toUpperCase() : '';
    if (engine.includes('TEXTRACT')) {
      textractDocsCount += 1;
    } else if (engine.includes('MULTIMODAL_PDF')) {
      pdfFallbackDocsCount += 1;
    }

    if (doc.cacheHit === true || doc.status === 'FLAGGED_DUPLICATE') {
      cacheHitDocsCount += 1;
    }

    if (
      doc.riskLevel === 'HIGH' ||
      doc.riskLevel === 'CRITICAL' ||
      doc.status === 'FLAGGED_DUPLICATE' ||
      doc.status === 'APPROVED' ||
      doc.status === 'REJECTED'
    ) {
      alertEligibleDocsCount += 1;
    }
  }

  let novaCallsCount = 0;
  let pdfFallbackMetricsCount = 0;
  for (const metric of metrics) {
    const route = classifyTelemetryRoute(metric);
    if (route === 'NOVA_LITE' || route === 'NOVA_PRO') {
      novaCallsCount += 1;
    }
    if (normalizeOperationKey(metric.operation) === 'PDF_MULTIMODAL_EXTRACT') {
      pdfFallbackMetricsCount += 1;
    }
  }

  const effectiveCacheHits =
    overview.cacheHitEvents > 0 ? overview.cacheHitEvents : cacheHitDocsCount;
  const effectivePdfFallbacks = Math.max(pdfFallbackDocsCount, pdfFallbackMetricsCount);

  return [
    {
      id: 'amplify',
      index: 1,
      name: 'AWS Amplify Hosting + Gen 2',
      category: 'Frontend & IaC',
      role: 'Hosting HTTPS del frontend Vite y definición IaC en TypeScript/CDK de los stacks.',
      liveMetricLabel: `us-east-1 · ${formatInteger(totalDocs)} ${pluralizeEs(totalDocs, 'doc', 'docs')} en consola`,
    },
    {
      id: 'cognito',
      index: 2,
      name: 'Amazon Cognito',
      category: 'Identidad y RBAC',
      role: 'User Pool con grupos OPERATOR y FINANCE_APPROVER más trigger post-confirmation.',
      liveMetricLabel: `${formatInteger(reviewedDocsCount)} ${pluralizeEs(reviewedDocsCount, 'revisión RBAC', 'revisiones RBAC')} registradas`,
    },
    {
      id: 's3',
      index: 3,
      name: 'Amazon S3',
      category: 'Almacenamiento',
      role: 'Bucket cifrado documents/{id}/ con emisión de eventos y URLs firmadas para preview.',
      liveMetricLabel: `${formatInteger(totalDocs)} ${pluralizeEs(totalDocs, 'archivo almacenado', 'archivos almacenados')}`,
    },
    {
      id: 'eventbridge',
      index: 4,
      name: 'Amazon EventBridge',
      category: 'Orquestación',
      role: 'Regla Object Created que dispara process-document de forma asíncrona sin ciclos CDK.',
      liveMetricLabel: `${formatInteger(totalDocs)} ${pluralizeEs(totalDocs, 'evento S3 despachado', 'eventos S3 despachados')}`,
    },
    {
      id: 'lambda',
      index: 5,
      name: 'AWS Lambda',
      category: 'Cómputo Serverless',
      role: '4 funciones Node 22: post-confirmation, process-document, copilot-chat y approval-action.',
      liveMetricLabel: `${formatInteger(totalMetrics)} ${pluralizeEs(totalMetrics, 'ejecución trazada', 'ejecuciones trazadas')}`,
    },
    {
      id: 'textract',
      index: 6,
      name: 'Amazon Textract',
      category: 'Extracción OCR',
      role: 'AnalyzeExpense para facturas y DetectDocumentText para contratos con cifras exactas.',
      liveMetricLabel:
        effectivePdfFallbacks > 0
          ? `${formatInteger(textractDocsCount)} OCR · ${formatInteger(effectivePdfFallbacks)} fallback PDF`
          : `${formatInteger(textractDocsCount)} ${pluralizeEs(textractDocsCount, 'extracción OCR', 'extracciones OCR')}`,
    },
    {
      id: 'bedrock',
      index: 7,
      name: 'Amazon Bedrock',
      category: 'IA Generativa',
      role: 'Converse API con Model Routing (Nova Lite y Nova Pro) para auditoría y Copiloto.',
      liveMetricLabel: `${formatInteger(novaCallsCount)} ${pluralizeEs(novaCallsCount, 'llamada Nova', 'llamadas Nova')} · ${formatInteger(overview.totalTokens)} tokens`,
    },
    {
      id: 'appsync',
      index: 8,
      name: 'AWS AppSync',
      category: 'API en Tiempo Real',
      role: 'API GraphQL con suscripciones WebSocket en vivo y autorización IAM + Cognito.',
      liveMetricLabel: `${formatInteger(totalDocs)} ${pluralizeEs(totalDocs, 'doc', 'docs')} · ${formatInteger(totalMetrics)} ${pluralizeEs(totalMetrics, 'métrica', 'métricas')}`,
    },
    {
      id: 'dynamodb',
      index: 9,
      name: 'Amazon DynamoDB',
      category: 'Base de Datos NoSQL',
      role: 'Tablas con GSIs byFileHash O(1), byVendorNormalized y historial de Copiloto.',
      liveMetricLabel: `${formatInteger(effectiveCacheHits)} ${pluralizeEs(effectiveCacheHits, 'caché hit SHA-256', 'caché hits SHA-256')}`,
    },
    {
      id: 'sns',
      index: 10,
      name: 'Amazon SNS',
      category: 'Alertas Ejecutivas',
      role: 'Topic DocOpsAlertsTopic para sobrecobros, duplicados, riesgo alto y aprobaciones.',
      liveMetricLabel: `${formatInteger(alertEligibleDocsCount)} ${pluralizeEs(alertEligibleDocsCount, 'alerta elegible', 'alertas elegibles')}`,
    },
    {
      id: 'cloudwatch',
      index: 11,
      name: 'Amazon CloudWatch',
      category: 'Observabilidad',
      role: 'Logs JSON estructurados con latencia, consumo de tokens y diagnóstico por etapa.',
      liveMetricLabel:
        totalMetrics > 0
          ? `Latencia prom. ${formatInteger(overview.avgLatencyMs)} ms`
          : '0 eventos de telemetría',
    },
  ];
}
