import { describe, expect, it } from 'vitest';
import {
  buildAwsArchitectureSummary,
  buildCostVsSavingsData,
  buildModelRoutingData,
  buildOperationLatencyData,
  classifyTelemetryRoute,
  computeTelemetryOverview,
  getTelemetryOperationLabel,
} from '../../src/lib/telemetryAnalytics';
import type { DocOpsDocument, DocOpsTelemetryMetric } from '../../src/lib/types';

function makeMetric(overrides: Partial<DocOpsTelemetryMetric> = {}): DocOpsTelemetryMetric {
  return {
    id: 'metric-1',
    operation: 'DOCUMENT_AUDIT',
    modelId: 'us.amazon.nova-pro-v1:0',
    latencyMs: 2400,
    inputTokens: 1500,
    outputTokens: 250,
    estimatedCostUsd: 0.012,
    cacheSavedUsd: 0,
    ...overrides,
  };
}

function makeDocument(overrides: Partial<DocOpsDocument> = {}): DocOpsDocument {
  return {
    id: 'doc-1',
    title: 'Factura CloudHosting',
    fileName: 'factura.png',
    s3Key: 'documents/doc-1/factura.png',
    mimeType: 'image/png',
    documentType: 'INVOICE',
    status: 'PENDING_APPROVAL',
    ...overrides,
  };
}

describe('classifyTelemetryRoute', () => {
  it('clasifica correctamente SHA256_CACHE, Nova Lite, Nova Pro y otros motores', () => {
    expect(
      classifyTelemetryRoute(
        makeMetric({ operation: 'CACHE_DEDUP', modelId: 'SHA256_CACHE' }),
      ),
    ).toBe('CACHE_SHA256');
    expect(
      classifyTelemetryRoute(
        makeMetric({ operation: 'CACHE_DEDUP', modelId: 'custom-engine' }),
      ),
    ).toBe('CACHE_SHA256');
    expect(
      classifyTelemetryRoute(
        makeMetric({ operation: 'OTHER_OP', modelId: 'SHA256_CACHE' }),
      ),
    ).toBe('CACHE_SHA256');

    expect(
      classifyTelemetryRoute(
        makeMetric({ operation: 'DOCUMENT_NORMALIZE', modelId: 'us.amazon.nova-lite-v1:0' }),
      ),
    ).toBe('NOVA_LITE');
    expect(
      classifyTelemetryRoute(
        makeMetric({ operation: 'DOCUMENT_NORMALIZE', modelId: 'custom-fast' }),
      ),
    ).toBe('NOVA_LITE');

    expect(
      classifyTelemetryRoute(
        makeMetric({ operation: 'DOCUMENT_AUDIT', modelId: 'us.amazon.nova-pro-v1:0' }),
      ),
    ).toBe('NOVA_PRO');
    expect(
      classifyTelemetryRoute(
        makeMetric({ operation: 'COPILOT_CHAT', modelId: 'fallback-reasoning' }),
      ),
    ).toBe('NOVA_PRO');
    expect(
      classifyTelemetryRoute(
        makeMetric({ operation: 'PDF_MULTIMODAL_EXTRACT', modelId: 'fallback-reasoning' }),
      ),
    ).toBe('NOVA_PRO');

    expect(
      classifyTelemetryRoute(
        makeMetric({ operation: 'CUSTOM_STAGE', modelId: 'experimental-model' }),
      ),
    ).toBe('OTHER');
  });
});

describe('getTelemetryOperationLabel', () => {
  it('mapea operaciones conocidas al espanol y preserva personalizadas con trim', () => {
    expect(getTelemetryOperationLabel('CACHE_DEDUP')).toBe('Caché SHA-256');
    expect(getTelemetryOperationLabel('DOCUMENT_NORMALIZE')).toBe('Normalización (Lite)');
    expect(getTelemetryOperationLabel('DOCUMENT_AUDIT')).toBe('Auditoría IA (Pro)');
    expect(getTelemetryOperationLabel('PDF_MULTIMODAL_EXTRACT')).toBe('PDF Multimodal (Pro)');
    expect(getTelemetryOperationLabel('COPILOT_CHAT')).toBe('Copiloto IA (Pro)');
    expect(getTelemetryOperationLabel('  CUSTOM_PIPELINE_STEP  ')).toBe('CUSTOM_PIPELINE_STEP');
    expect(getTelemetryOperationLabel('   ')).toBe('');
  });
});

describe('buildModelRoutingData', () => {
  it('retorna arreglo vacio cuando no hay metricas', () => {
    expect(buildModelRoutingData([])).toEqual([]);
  });

  it('agrupa en orden determinista omitiendo rutas con cero invocaciones y redondeando porcentajes/USD', () => {
    const metrics: readonly DocOpsTelemetryMetric[] = [
      makeMetric({
        id: 'm-pro-1',
        operation: 'DOCUMENT_AUDIT',
        modelId: 'us.amazon.nova-pro-v1:0',
        inputTokens: 3261,
        outputTokens: 258,
        estimatedCostUsd: 0.013947,
        cacheSavedUsd: 0,
      }),
      makeMetric({
        id: 'm-lite-1',
        operation: 'DOCUMENT_NORMALIZE',
        modelId: 'us.amazon.nova-lite-v1:0',
        inputTokens: 400,
        outputTokens: 150,
        estimatedCostUsd: 0.00006,
        cacheSavedUsd: 0,
      }),
      makeMetric({
        id: 'm-cache-1',
        operation: 'CACHE_DEDUP',
        modelId: 'SHA256_CACHE',
        inputTokens: 0,
        outputTokens: 0,
        estimatedCostUsd: 0,
        cacheSavedUsd: 0.012,
      }),
    ];

    const slices = buildModelRoutingData(metrics);
    expect(slices.map((s) => s.key)).toEqual(['NOVA_LITE', 'NOVA_PRO', 'CACHE_SHA256']);
    expect(slices).toEqual([
      {
        key: 'NOVA_LITE',
        label: 'Amazon Nova Lite',
        count: 1,
        percentage: 33.3,
        tokens: 550,
        costUsd: 0.0001,
        savedUsd: 0,
        fill: '#38BDF8',
      },
      {
        key: 'NOVA_PRO',
        label: 'Amazon Nova Pro',
        count: 1,
        percentage: 33.3,
        tokens: 3519,
        costUsd: 0.0139,
        savedUsd: 0,
        fill: '#6366F1',
      },
      {
        key: 'CACHE_SHA256',
        label: 'Caché SHA-256',
        count: 1,
        percentage: 33.3,
        tokens: 0,
        costUsd: 0,
        savedUsd: 0.012,
        fill: '#10B981',
      },
    ]);
  });
});

describe('buildOperationLatencyData y buildCostVsSavingsData', () => {
  it('retornan vacio cuando no hay eventos', () => {
    expect(buildOperationLatencyData([])).toEqual([]);
    expect(buildCostVsSavingsData([])).toEqual([]);
  });

  it('agrupan latencias enteras y costos/ahorros a 4 decimales en orden determinista', () => {
    const metrics: readonly DocOpsTelemetryMetric[] = [
      makeMetric({
        id: 'm-chat',
        operation: 'COPILOT_CHAT',
        modelId: 'us.amazon.nova-pro-v1:0',
        latencyMs: 2309,
        estimatedCostUsd: 0.003434,
        cacheSavedUsd: 0,
      }),
      makeMetric({
        id: 'm-extra',
        operation: 'CUSTOM_STEP',
        modelId: 'other',
        latencyMs: 410,
        estimatedCostUsd: 0.00044,
        cacheSavedUsd: 0,
      }),
      makeMetric({
        id: 'm-audit-1',
        operation: 'DOCUMENT_AUDIT',
        modelId: 'us.amazon.nova-pro-v1:0',
        latencyMs: 5000,
        estimatedCostUsd: 0.01012,
        cacheSavedUsd: 0,
      }),
      makeMetric({
        id: 'm-audit-2',
        operation: 'DOCUMENT_AUDIT',
        modelId: 'us.amazon.nova-pro-v1:0',
        latencyMs: 6001,
        estimatedCostUsd: 0.00405,
        cacheSavedUsd: 0,
      }),
      makeMetric({
        id: 'm-cache',
        operation: 'CACHE_DEDUP',
        modelId: 'SHA256_CACHE',
        latencyMs: 302,
        estimatedCostUsd: 0,
        cacheSavedUsd: 0.012,
      }),
      makeMetric({
        id: 'm-norm',
        operation: 'DOCUMENT_NORMALIZE',
        modelId: 'us.amazon.nova-lite-v1:0',
        latencyMs: 650,
        estimatedCostUsd: 0.00006,
        cacheSavedUsd: 0,
      }),
    ];

    const latencyBars = buildOperationLatencyData(metrics);
    expect(latencyBars).toEqual([
      {
        operation: 'CACHE_DEDUP',
        label: 'Caché SHA-256',
        count: 1,
        avgLatencyMs: 302,
        maxLatencyMs: 302,
        minLatencyMs: 302,
      },
      {
        operation: 'DOCUMENT_NORMALIZE',
        label: 'Normalización (Lite)',
        count: 1,
        avgLatencyMs: 650,
        maxLatencyMs: 650,
        minLatencyMs: 650,
      },
      {
        operation: 'DOCUMENT_AUDIT',
        label: 'Auditoría IA (Pro)',
        count: 2,
        avgLatencyMs: 5501,
        maxLatencyMs: 6001,
        minLatencyMs: 5000,
      },
      {
        operation: 'COPILOT_CHAT',
        label: 'Copiloto IA (Pro)',
        count: 1,
        avgLatencyMs: 2309,
        maxLatencyMs: 2309,
        minLatencyMs: 2309,
      },
      {
        operation: 'CUSTOM_STEP',
        label: 'CUSTOM_STEP',
        count: 1,
        avgLatencyMs: 410,
        maxLatencyMs: 410,
        minLatencyMs: 410,
      },
    ]);

    const costBars = buildCostVsSavingsData(metrics);
    expect(costBars).toEqual([
      {
        operation: 'CACHE_DEDUP',
        label: 'Caché SHA-256',
        estimatedCostUsd: 0,
        cacheSavedUsd: 0.012,
        count: 1,
      },
      {
        operation: 'DOCUMENT_NORMALIZE',
        label: 'Normalización (Lite)',
        estimatedCostUsd: 0.0001,
        cacheSavedUsd: 0,
        count: 1,
      },
      {
        operation: 'DOCUMENT_AUDIT',
        label: 'Auditoría IA (Pro)',
        estimatedCostUsd: 0.0142,
        cacheSavedUsd: 0,
        count: 2,
      },
      {
        operation: 'COPILOT_CHAT',
        label: 'Copiloto IA (Pro)',
        estimatedCostUsd: 0.0034,
        cacheSavedUsd: 0,
        count: 1,
      },
      {
        operation: 'CUSTOM_STEP',
        label: 'CUSTOM_STEP',
        estimatedCostUsd: 0.0004,
        cacheSavedUsd: 0,
        count: 1,
      },
    ]);
  });
});

describe('computeTelemetryOverview', () => {
  it('calcula ceros seguros cuando no hay eventos ni documentos', () => {
    expect(computeTelemetryOverview([], [])).toEqual({
      totalEvents: 0,
      totalAiCostUsd: 0,
      totalCacheSavedUsd: 0,
      savingsRatePercent: 0,
      avgLatencyMs: 0,
      totalInputTokens: 0,
      totalOutputTokens: 0,
      totalTokens: 0,
      cacheHitEvents: 0,
      avgCostPerDocumentUsd: 0,
    });
  });

  it('calcula totales reales, tokens, tasa de ahorro y costo promedio por documento', () => {
    const metrics: readonly DocOpsTelemetryMetric[] = [
      makeMetric({
        id: 'm-1',
        operation: 'DOCUMENT_NORMALIZE',
        modelId: 'us.amazon.nova-lite-v1:0',
        latencyMs: 500,
        inputTokens: 400,
        outputTokens: 100,
        estimatedCostUsd: 0.00006,
        cacheSavedUsd: 0,
      }),
      makeMetric({
        id: 'm-2',
        operation: 'DOCUMENT_AUDIT',
        modelId: 'us.amazon.nova-pro-v1:0',
        latencyMs: 3200,
        inputTokens: 3200,
        outputTokens: 300,
        estimatedCostUsd: 0.01394,
        cacheSavedUsd: 0,
      }),
      makeMetric({
        id: 'm-3',
        operation: 'CACHE_DEDUP',
        modelId: 'SHA256_CACHE',
        latencyMs: 200,
        inputTokens: 0,
        outputTokens: 0,
        estimatedCostUsd: 0,
        cacheSavedUsd: 0.012,
      }),
    ];

    const documents: readonly DocOpsDocument[] = [
      makeDocument({ id: 'd-1' }),
      makeDocument({ id: 'd-2', status: 'FLAGGED_DUPLICATE', cacheHit: true }),
    ];

    expect(computeTelemetryOverview(metrics, documents)).toEqual({
      totalEvents: 3,
      totalAiCostUsd: 0.014,
      totalCacheSavedUsd: 0.012,
      savingsRatePercent: 46.2,
      avgLatencyMs: 1300,
      totalInputTokens: 3600,
      totalOutputTokens: 400,
      totalTokens: 4000,
      cacheHitEvents: 1,
      avgCostPerDocumentUsd: 0.007,
    });
  });

  it('sanea valores negativos, NaN o infinitos en metricas', () => {
    const metrics: readonly DocOpsTelemetryMetric[] = [
      makeMetric({
        id: 'm-bad',
        operation: 'CACHE_DEDUP',
        modelId: 'SHA256_CACHE',
        latencyMs: Number.NaN,
        inputTokens: -50,
        outputTokens: Number.POSITIVE_INFINITY,
        estimatedCostUsd: -1,
        cacheSavedUsd: Number.NaN,
      }),
    ];

    expect(computeTelemetryOverview(metrics, [makeDocument()])).toEqual({
      totalEvents: 1,
      totalAiCostUsd: 0,
      totalCacheSavedUsd: 0,
      savingsRatePercent: 0,
      avgLatencyMs: 0,
      totalInputTokens: 0,
      totalOutputTokens: 0,
      totalTokens: 0,
      cacheHitEvents: 1,
      avgCostPerDocumentUsd: 0,
    });
  });
});

describe('buildAwsArchitectureSummary', () => {
  it('retorna exactamente los 11 servicios AWS de ARCHITECTURE.md con conteos reales', () => {
    const documents: readonly DocOpsDocument[] = [
      makeDocument({
        id: 'd-contract',
        documentType: 'CONTRACT',
        status: 'APPROVED',
        riskLevel: 'HIGH',
        extractionEngine: 'TEXTRACT_DETECT_TEXT',
        reviewedByEmail: 'finanzas@demo.local',
      }),
      makeDocument({
        id: 'd-invoice',
        documentType: 'INVOICE',
        status: 'PENDING_APPROVAL',
        riskLevel: 'CRITICAL',
        extractionEngine: 'TEXTRACT_ANALYZE_EXPENSE',
      }),
      makeDocument({
        id: 'd-dup',
        documentType: 'INVOICE',
        status: 'FLAGGED_DUPLICATE',
        cacheHit: true,
        riskLevel: 'CRITICAL',
        extractionEngine: 'SHA256_CACHE',
      }),
    ];

    const metrics: readonly DocOpsTelemetryMetric[] = [
      makeMetric({
        id: 'm-1',
        operation: 'DOCUMENT_NORMALIZE',
        modelId: 'us.amazon.nova-lite-v1:0',
        latencyMs: 500,
        inputTokens: 400,
        outputTokens: 100,
      }),
      makeMetric({
        id: 'm-2',
        operation: 'DOCUMENT_AUDIT',
        modelId: 'us.amazon.nova-pro-v1:0',
        latencyMs: 4000,
        inputTokens: 3000,
        outputTokens: 300,
      }),
      makeMetric({
        id: 'm-3',
        operation: 'CACHE_DEDUP',
        modelId: 'SHA256_CACHE',
        latencyMs: 300,
        inputTokens: 0,
        outputTokens: 0,
      }),
    ];

    const summary = buildAwsArchitectureSummary(documents, metrics);
    expect(summary).toHaveLength(11);
    expect(summary.map((item) => item.name)).toEqual([
      'AWS Amplify Hosting + Gen 2',
      'Amazon Cognito',
      'Amazon S3',
      'Amazon EventBridge',
      'AWS Lambda',
      'Amazon Textract',
      'Amazon Bedrock',
      'AWS AppSync',
      'Amazon DynamoDB',
      'Amazon SNS',
      'Amazon CloudWatch',
    ]);
    expect(summary.map((item) => item.index)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(summary.find((item) => item.id === 's3')?.liveMetricLabel).toBe(
      '3 archivos almacenados',
    );
    expect(summary.find((item) => item.id === 'textract')?.liveMetricLabel).toBe(
      '2 extracciones OCR',
    );
    expect(summary.find((item) => item.id === 'bedrock')?.liveMetricLabel).toBe(
      '2 llamadas Nova · 3,800 tokens',
    );
    expect(summary.find((item) => item.id === 'dynamodb')?.liveMetricLabel).toBe(
      '1 caché hit SHA-256',
    );
    expect(summary.find((item) => item.id === 'sns')?.liveMetricLabel).toBe(
      '3 alertas elegibles',
    );
    expect(summary.find((item) => item.id === 'cloudwatch')?.liveMetricLabel).toBe(
      'Latencia prom. 1,600 ms',
    );
  });
});
