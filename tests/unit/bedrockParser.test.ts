import { describe, expect, it } from 'vitest';
import {
  FINDING_CATEGORIES,
  RISK_LEVELS,
  clampRiskScore,
  extractJsonPayload,
  normalizeCurrencyCode,
  parseAuditResponse,
  parseCopilotResponse,
  parseFastNormalizationResponse,
  parseOptionalFiniteNumber,
  riskLevelFromScore,
  sanitizeFindingCategory,
  sanitizeRiskLevel,
} from '../../amplify/functions/shared/bedrockParser';

describe('extractJsonPayload', () => {
  it('extrae JSON crudo valido (objeto y arreglo)', () => {
    expect(extractJsonPayload('{"riskScore": 85, "riskLevel": "CRITICAL"}')).toEqual({
      riskScore: 85,
      riskLevel: 'CRITICAL',
    });

    expect(extractJsonPayload('  [{"id": "doc-1"}]  ')).toEqual([{ id: 'doc-1' }]);
  });

  it('extrae JSON dentro de bloques markdown con o sin etiqueta json', () => {
    const withJsonLabel = [
      'Aquí tienes el resultado de la auditoría:',
      '```json',
      '{"riskScore": 72, "summary": "Sobre-cargo moderado"}',
      '```',
      'Saludos.',
    ].join('\n');

    expect(extractJsonPayload(withJsonLabel)).toEqual({
      riskScore: 72,
      summary: 'Sobre-cargo moderado',
    });

    const withoutJsonLabel = '```\n{"vendorName": "CloudHosting LATAM"}\n```';
    expect(extractJsonPayload(withoutJsonLabel)).toEqual({
      vendorName: 'CloudHosting LATAM',
    });
  });

  it('extrae JSON embebido en prosa manejando llaves en strings, comillas escapadas y bloques previos invalidos', () => {
    const embedded =
      'Nota {bloque no json} -> Payload real: {"title": "Cláusula { especial }", "quote": "Dijo \\"pagar\\" en \\\\ ruta", "nested": {"items": [1, 2]}} fin del reporte.';

    expect(extractJsonPayload(embedded)).toEqual({
      title: 'Cláusula { especial }',
      quote: 'Dijo "pagar" en \\ ruta',
      nested: { items: [1, 2] },
    });
  });

  it('retorna null ante texto roto, sin JSON o vacio', () => {
    expect(extractJsonPayload('')).toBeNull();
    expect(extractJsonPayload('   \n\t ')).toBeNull();
    expect(extractJsonPayload('Texto plano sin estructura JSON.')).toBeNull();
    expect(extractJsonPayload('{"riskScore": 80, "summary": "incompleto')).toBeNull();
  });
});

describe('helpers de puntuacion, riesgo, categorias, numeros y divisas', () => {
  it('mantiene constantes canonicas alineadas con el esquema AppSync', () => {
    expect(RISK_LEVELS).toEqual(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']);
    expect(FINDING_CATEGORIES).toEqual([
      'DUPLICATE_INVOICE',
      'CONTRACT_OVERCHARGE',
      'RISKY_CLAUSE',
      'AUTO_RENEWAL',
      'TAX_MISMATCH',
      'MISSING_DATA',
    ]);
  });

  it('acota y redondea riskScore en 0..100 aceptando strings numericos', () => {
    expect(clampRiskScore(145)).toBe(100);
    expect(clampRiskScore(-12)).toBe(0);
    expect(clampRiskScore(74.6)).toBe(75);
    expect(clampRiskScore(' 88.4 ')).toBe(88);
    expect(clampRiskScore('invalido', 42)).toBe(42);
    expect(clampRiskScore('', 120)).toBe(100);
    expect(clampRiskScore(Number.NaN)).toBe(0);
  });

  it('calcula riskLevelFromScore con los umbrales exactos', () => {
    expect(riskLevelFromScore(0)).toBe('LOW');
    expect(riskLevelFromScore(29)).toBe('LOW');
    expect(riskLevelFromScore(30)).toBe('MEDIUM');
    expect(riskLevelFromScore(59)).toBe('MEDIUM');
    expect(riskLevelFromScore(60)).toBe('HIGH');
    expect(riskLevelFromScore(79)).toBe('HIGH');
    expect(riskLevelFromScore(80)).toBe('CRITICAL');
    expect(riskLevelFromScore(100)).toBe('CRITICAL');
  });

  it('sanea niveles de riesgo en ingles y espanol', () => {
    expect(sanitizeRiskLevel('bajo')).toBe('LOW');
    expect(sanitizeRiskLevel('Medio')).toBe('MEDIUM');
    expect(sanitizeRiskLevel('ALTO')).toBe('HIGH');
    expect(sanitizeRiskLevel('critico')).toBe('CRITICAL');
    expect(sanitizeRiskLevel('CRÍTICO')).toBe('CRITICAL');
    expect(sanitizeRiskLevel('desconocido', 85)).toBe('CRITICAL');
    expect(sanitizeRiskLevel('desconocido')).toBe('MEDIUM');
  });

  it('normaliza categorias de hallazgos y alias frecuentes', () => {
    expect(sanitizeFindingCategory('OVERCHARGE')).toBe('CONTRACT_OVERCHARGE');
    expect(sanitizeFindingCategory('over-charge')).toBe('CONTRACT_OVERCHARGE');
    expect(sanitizeFindingCategory('over charge')).toBe('CONTRACT_OVERCHARGE');
    expect(sanitizeFindingCategory('duplicate')).toBe('DUPLICATE_INVOICE');
    expect(sanitizeFindingCategory('renewal')).toBe('AUTO_RENEWAL');
    expect(sanitizeFindingCategory('tax')).toBe('TAX_MISMATCH');
    expect(sanitizeFindingCategory('missing')).toBe('MISSING_DATA');
    expect(sanitizeFindingCategory('otra_categoria')).toBe('RISKY_CLAUSE');
    expect(sanitizeFindingCategory(null)).toBe('RISKY_CLAUSE');
  });

  it('parsea cadenas monetarias y rechaza fechas o textos no numericos', () => {
    expect(parseOptionalFiniteNumber(1550)).toBe(1550);
    expect(parseOptionalFiniteNumber('$1,550.00')).toBe(1550);
    expect(parseOptionalFiniteNumber('USD 1,200.50')).toBe(1200.5);
    expect(parseOptionalFiniteNumber('-$350.25')).toBe(-350.25);
    expect(parseOptionalFiniteNumber('1.550,00')).toBe(1550);
    expect(parseOptionalFiniteNumber('2026-03-15')).toBeUndefined();
    expect(parseOptionalFiniteNumber('N/A')).toBeUndefined();
    expect(parseOptionalFiniteNumber(Number.POSITIVE_INFINITY)).toBeUndefined();
  });

  it('normaliza codigos de divisa ISO de 3 letras', () => {
    expect(normalizeCurrencyCode('$')).toBe('USD');
    expect(normalizeCurrencyCode('USD$')).toBe('USD');
    expect(normalizeCurrencyCode('us$')).toBe('USD');
    expect(normalizeCurrencyCode('mxn')).toBe('MXN');
    expect(normalizeCurrencyCode('€')).toBe('EUR');
    expect(normalizeCurrencyCode('Moneda: CAD')).toBe('CAD');
    expect(normalizeCurrencyCode('123')).toBeUndefined();
    expect(normalizeCurrencyCode('')).toBeUndefined();
  });
});

describe('parseFastNormalizationResponse', () => {
  it('parsea campos monetarios y deriva vendorNormalized con normalizeVendorName', () => {
    const raw = `\`\`\`json
    {
      "vendorName": "CloudHosting LATAM S.A. de C.V.",
      "currency": "us$",
      "totalAmount": "$1,550.00",
      "taxAmount": "USD 213.79",
      "invoiceNumber": "CH-2026-0891",
      "issueDate": "2026-03-01",
      "dueDate": "2026-03-31",
      "contractMonthlyCap": "$1,200.00",
      "summary": "Factura mensual de infraestructura cloud."
    }
    \`\`\``;

    const parsed = parseFastNormalizationResponse(raw);
    expect(parsed).toEqual({
      vendorName: 'CloudHosting LATAM S.A. de C.V.',
      vendorNormalized: 'cloudhosting latam',
      currency: 'USD',
      totalAmount: 1550,
      taxAmount: 213.79,
      invoiceNumber: 'CH-2026-0891',
      issueDate: '2026-03-01',
      dueDate: '2026-03-31',
      contractMonthlyCap: 1200,
      summary: 'Factura mensual de infraestructura cloud.',
      usedFallback: false,
    });
  });

  it('retorna fallback seguro cuando la salida no contiene JSON', () => {
    expect(parseFastNormalizationResponse('Respuesta invalida sin JSON')).toEqual({
      usedFallback: true,
    });
  });
});

describe('parseAuditResponse', () => {
  it('reconcilia puntaje/nivel, filtra hallazgos incompletos y sanea impactos', () => {
    const raw = `Análisis listo:
    {
      "riskScore": 140,
      "riskLevel": "ALTO",
      "summary": "Se detectaron cláusulas riesgosas y posible sobrecobro.",
      "contractMonthlyCap": "$1,200.00",
      "renewalDate": "2026-12-31",
      "findings": [
        {
          "category": "overcharge",
          "severity": "CRÍTICO",
          "title": "Exceso sobre tope mensual",
          "explanation": "La factura supera el tope mensual pactado.",
          "evidenceQuote": "Total: $1,550.00 USD",
          "estimatedImpactUsd": "$350.456",
          "relatedContractId": "contract-1",
          "recommendedAction": "Solicitar nota de crédito"
        },
        {
          "category": "renewal",
          "severity": "medio",
          "title": "Renovación automática",
          "explanation": "Renovación a 60 días sin aviso previo.",
          "estimatedImpactUsd": -100
        },
        {
          "category": "tax",
          "severity": "HIGH",
          "title": "Hallazgo sin explicacion"
        },
        {
          "category": "missing",
          "severity": "LOW",
          "explanation": "Hallazgo sin titulo"
        }
      ]
    }`;

    const parsed = parseAuditResponse(raw);
    expect(parsed.usedFallback).toBe(false);
    expect(parsed.riskScore).toBe(100);
    expect(parsed.riskLevel).toBe('CRITICAL');
    expect(parsed.contractMonthlyCap).toBe(1200);
    expect(parsed.renewalDate).toBe('2026-12-31');
    expect(parsed.findings).toHaveLength(2);
    expect(parsed.findings[0]).toEqual({
      category: 'CONTRACT_OVERCHARGE',
      severity: 'CRITICAL',
      title: 'Exceso sobre tope mensual',
      explanation: 'La factura supera el tope mensual pactado.',
      evidenceQuote: 'Total: $1,550.00 USD',
      estimatedImpactUsd: 350.46,
      relatedContractId: 'contract-1',
      recommendedAction: 'Solicitar nota de crédito',
    });
    expect(parsed.findings[1]).toEqual({
      category: 'AUTO_RENEWAL',
      severity: 'MEDIUM',
      title: 'Renovación automática',
      explanation: 'Renovación a 60 días sin aviso previo.',
    });
  });

  it('escala riskScore cuando riskLevel declarado es mayor al puntaje numerico', () => {
    const parsed = parseAuditResponse(
      JSON.stringify({
        riskScore: 25,
        riskLevel: 'CRÍTICO',
        summary: 'Riesgo crítico por penalización.',
        findings: [],
      }),
    );

    expect(parsed.riskLevel).toBe('CRITICAL');
    expect(parsed.riskScore).toBeGreaterThanOrEqual(80);
  });

  it('devuelve fallback seguro en espanol sin lanzar excepcion si el JSON falla', () => {
    const parsed = parseAuditResponse('{ respuesta corrupta sin cerrar');

    expect(parsed.usedFallback).toBe(true);
    expect(parsed.riskScore).toBe(35);
    expect(parsed.riskLevel).toBe('MEDIUM');
    expect(parsed.findings).toEqual([]);
    expect(parsed.summary.length).toBeGreaterThan(10);
  });
});

describe('parseCopilotResponse', () => {
  it('aplica grounding estricto contra knownDocuments, rellena titulo canonico y deduplica por documentId', () => {
    const raw = JSON.stringify({
      answer: 'El contrato limita el gasto a $1,200 USD y la factura cobra $1,550 USD.',
      citations: [
        {
          documentId: 'doc-contract-1',
          title: 'Titulo inventado por LLM',
          excerpt: 'Tope mensual: $1,200.00 USD',
        },
        {
          documentId: 'doc-contract-1',
          title: 'Duplicado que debe descartarse',
          excerpt: 'Otro extracto',
        },
        {
          documentId: 'doc-alucinado-999',
          title: 'Documento inexistente',
          excerpt: 'Texto inventado',
        },
        {
          documentId: 'doc-invoice-1',
          title: 'Factura',
          excerpt: 'Total facturado: $1,550.00 USD',
        },
      ],
    });

    const parsed = parseCopilotResponse(raw, [
      { id: 'doc-contract-1', title: 'Contrato CloudHosting LATAM 2026' },
      { id: 'doc-invoice-1', title: 'Factura #CH-2026-0891' },
    ]);

    expect(parsed).toEqual({
      answer: 'El contrato limita el gasto a $1,200 USD y la factura cobra $1,550 USD.',
      citations: [
        {
          documentId: 'doc-contract-1',
          title: 'Contrato CloudHosting LATAM 2026',
          excerpt: 'Tope mensual: $1,200.00 USD',
        },
        {
          documentId: 'doc-invoice-1',
          title: 'Factura #CH-2026-0891',
          excerpt: 'Total facturado: $1,550.00 USD',
        },
      ],
      usedFallback: false,
    });
  });

  it('descarta todas las citas cuando knownDocuments se pasa vacio []', () => {
    const raw = JSON.stringify({
      answer: 'No hay documentos cargados en la cartera.',
      citations: [
        { documentId: 'doc-1', title: 'Inventado', excerpt: 'Extracto' },
      ],
    });

    const parsed = parseCopilotResponse(raw, []);
    expect(parsed.usedFallback).toBe(false);
    expect(parsed.citations).toEqual([]);
  });

  it('devuelve texto plano saneado y usedFallback true cuando no es JSON con answer', () => {
    const parsed = parseCopilotResponse(
      '```markdown\nLa factura #CH-2026-0891 excede el contrato por $350 USD.\n```',
    );

    expect(parsed).toEqual({
      answer: 'La factura #CH-2026-0891 excede el contrato por $350 USD.',
      citations: [],
      usedFallback: true,
    });
  });
});
