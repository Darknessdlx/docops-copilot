import type { ConverseCommandOutput } from '@aws-sdk/client-bedrock-runtime';
import {
  UnsupportedDocumentException,
  type AnalyzeExpenseResponse,
  type DetectDocumentTextResponse,
} from '@aws-sdk/client-textract';
import { describe, expect, it } from 'vitest';
import {
  MAX_BEDROCK_PDF_BYTES,
  MAX_BEDROCK_PROMPT_TEXT_CHARS,
  MAX_RAW_TEXT_PREVIEW_CHARS,
  MAX_SNS_SUBJECT_CHARS,
  buildDeepAuditPrompt,
  buildDuplicateAlertPayload,
  buildFastNormalizationPrompt,
  buildMultimodalPdfExtractionPrompt,
  buildRiskAlertPayload,
  extractConverseText,
  extractConverseTokenUsage,
  extractTextractExpenseData,
  extractTextractLinesText,
  formatPipelineError,
  inferDocumentBootstrapMetadata,
  isPdfDocument,
  isUnsupportedDocumentError,
  mergeDocumentMetadata,
  parseMultimodalPdfExtractionResponse,
  sanitizeBedrockDocumentName,
  selectOriginalDuplicate,
  shouldTriggerRiskAlert,
  truncateText,
  type DuplicateCandidate,
  type ExtractedOcrData,
} from '../../amplify/functions/process-document/pipelineHelpers';
import type {
  NormalizedAuditFinding,
  ParsedAuditResponse,
  ParsedFastNormalizationResult,
} from '../../amplify/functions/shared/bedrockParser';
import type {
  ContractCrossCheckCandidate,
  CrossCheckResult,
} from '../../amplify/functions/shared/crossCheck';

describe('constantes normativas y utilidades basicas del pipeline', () => {
  it('mantiene las constantes exactas de limites operativos', () => {
    expect(MAX_RAW_TEXT_PREVIEW_CHARS).toBe(4000);
    expect(MAX_BEDROCK_PROMPT_TEXT_CHARS).toBe(24_000);
    expect(MAX_BEDROCK_PDF_BYTES).toBe(4_500_000);
    expect(MAX_SNS_SUBJECT_CHARS).toBe(100);
  });

  it('recorta textos respetando el limite maximo sin exceder maxChars', () => {
    expect(truncateText('texto corto', 50)).toBe('texto corto');
    expect(truncateText('exacto', 6)).toBe('exacto');
    expect(truncateText('abcdef', 5)).toBe('ab...');
    expect(truncateText('abcdef', 3)).toBe('abc');
    expect(truncateText('abcdef', 0)).toBe('');
    expect(truncateText('abcdef', -5)).toBe('');

    const longText = 'x'.repeat(5000);
    const truncated = truncateText(longText, MAX_RAW_TEXT_PREVIEW_CHARS);
    expect(truncated.length).toBe(MAX_RAW_TEXT_PREVIEW_CHARS);
    expect(truncated.endsWith('...')).toBe(true);
  });

  it('formatea errores de Error, objetos planos, strings y valores desconocidos', () => {
    const standardError = new TypeError('Falta el campo obligatorio');
    expect(formatPipelineError(standardError)).toEqual({
      errorName: 'TypeError',
      errorMessage: 'Falta el campo obligatorio',
    });

    expect(
      formatPipelineError({
        Code: 'ThrottlingException',
        Message: 'Rate exceeded',
      }),
    ).toEqual({
      errorName: 'ThrottlingException',
      errorMessage: 'Rate exceeded',
    });

    expect(formatPipelineError('Fallo de red transitorio')).toEqual({
      errorName: 'PipelineError',
      errorMessage: 'Fallo de red transitorio',
    });

    expect(formatPipelineError(null)).toEqual({
      errorName: 'UnknownError',
      errorMessage: 'Error desconocido en el pipeline documental.',
    });
  });
});

describe('deteccion de UnsupportedDocumentException, PDF magico y nombres Bedrock', () => {
  it('detecta UnsupportedDocumentException por instancia real o por propiedad name', () => {
    const sdkError = new UnsupportedDocumentException({
      message: 'Unsupported multipage PDF in synchronous API',
      $metadata: {},
    });
    expect(isUnsupportedDocumentError(sdkError)).toBe(true);
    expect(isUnsupportedDocumentError({ name: 'UnsupportedDocumentException' })).toBe(true);

    expect(isUnsupportedDocumentError(new Error('UnsupportedDocumentException'))).toBe(false);
    expect(isUnsupportedDocumentError({ name: 'ThrottlingException' })).toBe(false);
    expect(isUnsupportedDocumentError(null)).toBe(false);
    expect(isUnsupportedDocumentError('UnsupportedDocumentException')).toBe(false);
  });

  it('valida la firma magica %PDF- en Uint8Array y Buffer', () => {
    const validPdf = Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);
    expect(isPdfDocument(validPdf)).toBe(true);
    expect(isPdfDocument(Buffer.from('%PDF-1.4\n%content', 'utf8'))).toBe(true);

    const pngHeader = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(isPdfDocument(pngHeader)).toBe(false);
    expect(isPdfDocument(Uint8Array.from([0x25, 0x50, 0x44, 0x46]))).toBe(false);
    expect(isPdfDocument(new Uint8Array(0))).toBe(false);
  });

  it('sanea fileName para cumplir DocumentBlock.name en Bedrock Converse (<= 64 chars)', () => {
    expect(sanitizeBedrockDocumentName('Facturación #CH-2026_0891 (Cópia) [Final].pdf')).toBe(
      'Facturacion -CH-2026-0891 (Copia) [Final]',
    );

    expect(sanitizeBedrockDocumentName('carpeta/Contrato   de___Nube.PDF')).toBe(
      'Contrato de-Nube',
    );

    const veryLong = `${'Contrato_Corporativo_Anual_'.repeat(5)}.pdf`;
    const sanitizedLong = sanitizeBedrockDocumentName(veryLong);
    expect(sanitizedLong.length).toBeLessThanOrEqual(64);
    expect(sanitizedLong).toMatch(/^[A-Za-z0-9 ()[\]-]+$/);

    expect(sanitizeBedrockDocumentName('$$$@@@###.pdf')).toBe('documento-auditoria');
    expect(sanitizeBedrockDocumentName('   ')).toBe('documento-auditoria');
  });

  it('infiere tipo documental, MIME type y titulo limpio sin extension', () => {
    expect(inferDocumentBootstrapMetadata('contrato-cloudhosting-latam.png')).toEqual({
      title: 'contrato-cloudhosting-latam',
      documentType: 'CONTRACT',
      mimeType: 'image/png',
    });

    expect(inferDocumentBootstrapMetadata('Acuerdo_Marco_SLA_2026.PDF')).toEqual({
      title: 'Acuerdo_Marco_SLA_2026',
      documentType: 'CONTRACT',
      mimeType: 'application/pdf',
    });

    expect(inferDocumentBootstrapMetadata('MSA_Proveedor_Cloud.jpeg')).toEqual({
      title: 'MSA_Proveedor_Cloud',
      documentType: 'CONTRACT',
      mimeType: 'image/jpeg',
    });

    expect(inferDocumentBootstrapMetadata('factura-cloudhosting-sobrecobro.jpg')).toEqual({
      title: 'factura-cloudhosting-sobrecobro',
      documentType: 'INVOICE',
      mimeType: 'image/jpeg',
    });

    expect(inferDocumentBootstrapMetadata('contratacion-servicios.TIFF')).toEqual({
      title: 'contratacion-servicios',
      documentType: 'INVOICE',
      mimeType: 'image/tiff',
    });

    expect(inferDocumentBootstrapMetadata('respaldo_archivo.bin')).toEqual({
      title: 'respaldo_archivo',
      documentType: 'INVOICE',
      mimeType: 'application/octet-stream',
    });
  });
});

describe('selectOriginalDuplicate', () => {
  it('excluye el documento actual y FAILED, y prioriza originales no duplicados mas antiguos', () => {
    const items: readonly DuplicateCandidate[] = [
      {
        id: 'doc-current',
        status: 'HASH_CHECKING',
        createdAt: '2026-12-12T08:00:00Z',
      },
      {
        id: 'doc-failed-oldest',
        status: 'FAILED',
        createdAt: '2026-12-12T07:00:00Z',
      },
      {
        id: 'doc-flagged-older',
        status: 'FLAGGED_DUPLICATE',
        createdAt: '2026-12-12T09:00:00Z',
      },
      {
        id: 'doc-original-newer',
        status: 'PENDING_APPROVAL',
        createdAt: '2026-12-12T11:00:00Z',
      },
      {
        id: 'doc-original-oldest',
        status: 'APPROVED',
        createdAt: '2026-12-12T10:00:00Z',
      },
    ];

    const selected = selectOriginalDuplicate(items, 'doc-current');
    expect(selected?.id).toBe('doc-original-oldest');
  });

  it('usa el registro FLAGGED_DUPLICATE mas antiguo cuando no hay originales vigentes', () => {
    const items: readonly DuplicateCandidate[] = [
      {
        id: 'doc-current',
        status: 'FLAGGED_DUPLICATE',
        createdAt: '2026-12-12T08:00:00Z',
      },
      {
        id: 'doc-dup-2',
        status: 'FLAGGED_DUPLICATE',
        createdAt: '2026-12-12T12:00:00Z',
      },
      {
        id: 'doc-dup-1',
        status: 'FLAGGED_DUPLICATE',
        createdAt: '2026-12-12T10:00:00Z',
      },
    ];

    expect(selectOriginalDuplicate(items, 'doc-current')?.id).toBe('doc-dup-1');
  });

  it('retorna undefined si solo existe el mismo documentId o registros FAILED', () => {
    const items: readonly DuplicateCandidate[] = [
      { id: 'doc-current', status: 'UPLOADED', createdAt: '2026-12-12T10:00:00Z' },
      { id: 'doc-failed', status: 'FAILED', createdAt: '2026-12-12T09:00:00Z' },
    ];

    expect(selectOriginalDuplicate(items, 'doc-current')).toBeUndefined();
    expect(selectOriginalDuplicate([], 'doc-current')).toBeUndefined();
  });
});

describe('extractTextractExpenseData y extractTextractLinesText', () => {
  it('extrae correctamente el fixture AnalyzeExpenseResponse de CloudHosting LATAM ($1,550.00)', () => {
    const response: AnalyzeExpenseResponse = {
      DocumentMetadata: { Pages: 1 },
      ExpenseDocuments: [
        {
          ExpenseIndex: 1,
          SummaryFields: [
            {
              Type: { Text: 'VENDOR_NAME', Confidence: 99.1 },
              ValueDetection: { Text: 'CloudHosting LATAM S.A. de C.V.', Confidence: 98.7 },
            },
            {
              Type: { Text: 'NAME', Confidence: 97.0 },
              GroupProperties: [{ Types: ['RECEIVER'], Id: 'grp-1' }],
              ValueDetection: { Text: 'PyME Demo S.A.', Confidence: 97.0 },
            },
            {
              Type: { Text: 'INVOICE_RECEIPT_ID', Confidence: 99.0 },
              ValueDetection: { Text: 'CH-2026-0891', Confidence: 99.0 },
            },
            {
              Type: { Text: 'INVOICE_RECEIPT_DATE', Confidence: 98.0 },
              ValueDetection: { Text: '2026-04-01', Confidence: 98.0 },
            },
            {
              Type: { Text: 'DUE_DATE', Confidence: 96.5 },
              ValueDetection: { Text: '2026-04-30', Confidence: 96.5 },
            },
            {
              Type: { Text: 'SUBTOTAL', Confidence: 98.5 },
              ValueDetection: { Text: '$1,336.21', Confidence: 98.5 },
            },
            {
              Type: { Text: 'TAX', Confidence: 98.2 },
              ValueDetection: { Text: '$213.79', Confidence: 98.2 },
            },
            {
              Type: { Text: 'TOTAL', Confidence: 99.4 },
              ValueDetection: { Text: '$1,550.00', Confidence: 99.4 },
              Currency: { Code: 'USD', Confidence: 99.2 },
            },
          ],
          LineItemGroups: [
            {
              LineItemGroupIndex: 1,
              LineItems: [
                {
                  LineItemExpenseFields: [
                    {
                      Type: { Text: 'ITEM' },
                      ValueDetection: { Text: 'Cluster Cloud Kubernetes Mensual' },
                    },
                    {
                      Type: { Text: 'QUANTITY' },
                      ValueDetection: { Text: '1' },
                    },
                    {
                      Type: { Text: 'UNIT_PRICE' },
                      ValueDetection: { Text: '$1,336.21' },
                    },
                    {
                      Type: { Text: 'PRICE' },
                      ValueDetection: { Text: '$1,336.21' },
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };

    const extracted = extractTextractExpenseData(response);
    expect(extracted.pageCount).toBe(1);
    expect(extracted.vendorName).toBe('CloudHosting LATAM S.A. de C.V.');
    expect(extracted.vendorNormalized).toBe('cloudhosting latam');
    expect(extracted.currency).toBe('USD');
    expect(extracted.totalAmount).toBe(1550);
    expect(extracted.taxAmount).toBe(213.79);
    expect(extracted.invoiceNumber).toBe('CH-2026-0891');
    expect(extracted.issueDate).toBe('2026-04-01');
    expect(extracted.dueDate).toBe('2026-04-30');
    expect(extracted.summaryFields['SUBTOTAL']).toBe('$1,336.21');
    expect(extracted.lineItems).toEqual([
      {
        description: 'Cluster Cloud Kubernetes Mensual',
        quantity: '1',
        unitPrice: 1336.21,
        price: 1336.21,
      },
    ]);
    expect(extracted.rawText).toContain('VENDOR_NAME: CloudHosting LATAM S.A. de C.V.');
    expect(extracted.rawText).toContain('Cluster Cloud Kubernetes Mensual');
  });

  it('aplica fallbacks de NAME, AMOUNT_DUE y divisa por simbolo en AnalyzeExpenseResponse', () => {
    const response: AnalyzeExpenseResponse = {
      ExpenseDocuments: [
        {
          SummaryFields: [
            {
              Type: { Text: 'NAME' },
              ValueDetection: { Text: 'Servicios Nube MX S.A.' },
            },
            {
              Type: { Text: 'AMOUNT_DUE' },
              ValueDetection: { Text: '25,000.00 MXN' },
            },
          ],
        },
      ],
    };

    const extracted = extractTextractExpenseData(response);
    expect(extracted.pageCount).toBe(1);
    expect(extracted.vendorName).toBe('Servicios Nube MX S.A.');
    expect(extracted.vendorNormalized).toBe('servicios nube mx');
    expect(extracted.totalAmount).toBe(25000);
    expect(extracted.currency).toBe('MXN');
  });

  it('extrae unicamente bloques LINE ordenados en DetectDocumentTextResponse', () => {
    const response: DetectDocumentTextResponse = {
      DocumentMetadata: { Pages: 3 },
      Blocks: [
        { BlockType: 'PAGE', Id: 'p1' },
        { BlockType: 'LINE', Id: 'l1', Text: 'CONTRATO DE SERVICIOS CLOUD' },
        { BlockType: 'WORD', Id: 'w1', Text: 'CONTRATO' },
        { BlockType: 'LINE', Id: 'l2', Text: 'Tope mensual pactado: $1,200.00 USD' },
        { BlockType: 'LINE', Id: 'l3', Text: '   ' },
      ],
    };

    const extracted = extractTextractLinesText(response);
    expect(extracted).toEqual({
      rawText: 'CONTRATO DE SERVICIOS CLOUD\nTope mensual pactado: $1,200.00 USD',
      pageCount: 3,
      lineItems: [],
      summaryFields: {},
    });
  });
});

describe('Bedrock Converse helpers y mergeDocumentMetadata', () => {
  it('extrae texto y uso de tokens de ConverseCommandOutput', () => {
    const output: ConverseCommandOutput = {
      $metadata: {},
      stopReason: 'end_turn',
      output: {
        message: {
          role: 'assistant',
          content: [
            { reasoningContent: { reasoningText: { text: 'analisis interno' } } },
            { text: '{"riskScore": 92}' },
            { text: 'Linea complementaria' },
          ],
        },
      },
      usage: {
        inputTokens: 412,
        outputTokens: 98,
        totalTokens: 510,
      },
      metrics: { latencyMs: 520 },
    };

    expect(extractConverseText(output)).toBe('{"riskScore": 92}\nLinea complementaria');
    expect(extractConverseTokenUsage(output)).toEqual({
      inputTokens: 412,
      outputTokens: 98,
    });

    const malformedUsageOutput: ConverseCommandOutput = {
      $metadata: {},
      stopReason: 'end_turn',
      output: undefined,
      usage: {
        inputTokens: -10,
        outputTokens: Number.NaN,
        totalTokens: 0,
      },
      metrics: undefined,
    };

    expect(extractConverseText(malformedUsageOutput)).toBe('');
    expect(extractConverseTokenUsage(malformedUsageOutput)).toEqual({
      inputTokens: 0,
      outputTokens: 0,
    });
  });

  it('parsea respuesta multimodal PDF con rawText embebido o fallback a texto recortado', () => {
    const structuredJson = [
      '```json',
      JSON.stringify({
        rawText: 'Contrato CloudHosting LATAM S.A.\nTope mensual: $1,200.00 USD',
        vendorName: 'CloudHosting LATAM S.A.',
        currency: 'USD',
        contractMonthlyCap: 1200,
        renewalDate: '2027-01-15',
        summary: 'Contrato cloud con tope de $1,200 USD mensuales.',
      }),
      '```',
    ].join('\n');

    const parsedStructured = parseMultimodalPdfExtractionResponse(structuredJson);
    expect(parsedStructured.extractedText).toBe(
      'Contrato CloudHosting LATAM S.A.\nTope mensual: $1,200.00 USD',
    );
    expect(parsedStructured.normalized.usedFallback).toBe(false);
    expect(parsedStructured.normalized.vendorNormalized).toBe('cloudhosting latam');
    expect(parsedStructured.normalized.contractMonthlyCap).toBe(1200);

    const plainFallback = parseMultimodalPdfExtractionResponse(
      '  Texto plano extraido sin bloque JSON  ',
    );
    expect(plainFallback.extractedText).toBe('Texto plano extraido sin bloque JSON');
    expect(plainFallback.normalized.usedFallback).toBe(true);
  });

  it('prioriza valores numericos de Textract en mergeDocumentMetadata y complementa con Bedrock', () => {
    const ocrData: ExtractedOcrData = {
      rawText: 'Factura CloudHosting LATAM S.A. Total $1,550.00',
      pageCount: 1,
      vendorName: 'CloudHosting LATAM S.A.',
      vendorNormalized: 'cloudhosting latam',
      currency: 'USD',
      totalAmount: 1550,
      taxAmount: 213.79,
      invoiceNumber: 'CH-2026-0891',
      lineItems: [],
      summaryFields: {},
    };

    const fastNormalization: ParsedFastNormalizationResult = {
      vendorName: 'CloudHosting LATAM S.A. de C.V.',
      vendorNormalized: 'cloudhosting latam',
      currency: 'EUR',
      totalAmount: 1500,
      taxAmount: 200,
      issueDate: '2026-04-01',
      dueDate: '2026-04-30',
      contractMonthlyCap: 1100,
      summary: 'Resumen inicial Nova Lite',
      usedFallback: false,
    };

    const auditResponse: ParsedAuditResponse = {
      riskScore: 95,
      riskLevel: 'CRITICAL',
      summary: 'Resumen ejecutivo final Nova Pro',
      contractMonthlyCap: 1200,
      renewalDate: '2026-12-31',
      findings: [],
      usedFallback: false,
    };

    const merged = mergeDocumentMetadata({
      ocrData,
      fastNormalization,
      auditResponse,
      existingVendorName: 'Proveedor Anterior',
      existingCurrency: 'MXN',
    });

    expect(merged).toEqual({
      vendorName: 'CloudHosting LATAM S.A. de C.V.',
      vendorNormalized: 'cloudhosting latam',
      currency: 'USD',
      totalAmount: 1550,
      taxAmount: 213.79,
      invoiceNumber: 'CH-2026-0891',
      issueDate: '2026-04-01',
      dueDate: '2026-04-30',
      renewalDate: '2026-12-31',
      contractMonthlyCap: 1200,
      summary: 'Resumen ejecutivo final Nova Pro',
    });

    const defaultCurrency = mergeDocumentMetadata({
      existingVendorName: 'Proveedor Base S.A.',
    });
    expect(defaultCurrency.currency).toBe('USD');
    expect(defaultCurrency.vendorNormalized).toBe('proveedor base');

    const zeroAmountPreserved = mergeDocumentMetadata({
      ocrData: {
        rawText: 'Nota credito',
        pageCount: 1,
        totalAmount: 0,
        taxAmount: 0,
        lineItems: [],
        summaryFields: {},
      },
      fastNormalization: {
        totalAmount: 500,
        taxAmount: 80,
        usedFallback: false,
      },
    });
    expect(zeroAmountPreserved.totalAmount).toBe(0);
    expect(zeroAmountPreserved.taxAmount).toBe(0);
  });
});

describe('prompts en espanol, alertas SNS y reglas de disparo', () => {
  it('construye prompts JSON estrictos en espanol y acota texto largo al maximo Bedrock', () => {
    const longText = 'Clausula financiera importante. '.repeat(1200);
    const ocrData: ExtractedOcrData = {
      rawText: longText,
      pageCount: 2,
      lineItems: [{ description: 'Servicio mensual', price: 1550 }],
      summaryFields: { VENDOR_NAME: 'CloudHosting LATAM S.A.', TOTAL: '$1,550.00' },
    };

    const fastPrompt = buildFastNormalizationPrompt('INVOICE', ocrData);
    expect(fastPrompt).toContain('FACTURA');
    expect(fastPrompt).toContain('"contractMonthlyCap"');
    expect(fastPrompt).toContain('...');
    expect(fastPrompt.length).toBeLessThan(longText.length);

    const multimodalPrompt = buildMultimodalPdfExtractionPrompt('CONTRACT');
    expect(multimodalPrompt).toContain('CONTRATO');
    expect(multimodalPrompt).toContain('"rawText"');

    const contractCandidate: ContractCrossCheckCandidate = {
      id: 'contract-ch-2026',
      title: 'Contrato CloudHosting LATAM',
      status: 'APPROVED',
      vendorName: 'CloudHosting LATAM S.A.',
      currency: 'USD',
      contractMonthlyCap: 1200,
    };

    const crossCheckResult: CrossCheckResult = {
      matchedContract: contractCandidate,
      currencyMismatch: false,
      overchargeAmountUsd: 350,
      overchargePercent: 29.17,
      findings: [
        {
          category: 'CONTRACT_OVERCHARGE',
          severity: 'CRITICAL',
          title: 'Sobrecobro contractual detectado',
          explanation: 'Exceso de $350.00 USD sobre el tope mensual.',
          estimatedImpactUsd: 350,
          relatedContractId: 'contract-ch-2026',
        },
      ],
    };

    const deepPrompt = buildDeepAuditPrompt({
      documentType: 'INVOICE',
      metadata: {
        vendorName: 'CloudHosting LATAM S.A.',
        vendorNormalized: 'cloudhosting latam',
        currency: 'USD',
        totalAmount: 1550,
      },
      rawText: longText,
      applicableContracts: [contractCandidate],
      crossCheckResult,
    });

    expect(deepPrompt).toContain('contract-ch-2026');
    expect(deepPrompt).toContain('350');
    expect(deepPrompt).toContain('"riskScore"');
    expect(deepPrompt).toContain('...');
    expect(deepPrompt.length).toBeLessThan(longText.length);
  });

  it('evalua correctamente shouldTriggerRiskAlert para niveles altos y sobrecobros', () => {
    const lowFinding: NormalizedAuditFinding = {
      category: 'MISSING_DATA',
      severity: 'LOW',
      title: 'Falta telefono secundario',
      explanation: 'Campo informativo opcional ausente.',
    };
    const overchargeFinding: NormalizedAuditFinding = {
      category: 'CONTRACT_OVERCHARGE',
      severity: 'MEDIUM',
      title: 'Exceso detectado',
      explanation: 'Supera el tope contractual.',
    };

    expect(shouldTriggerRiskAlert('LOW', [lowFinding])).toBe(false);
    expect(shouldTriggerRiskAlert('MEDIUM', [lowFinding])).toBe(false);
    expect(shouldTriggerRiskAlert('MEDIUM', [overchargeFinding])).toBe(true);
    expect(shouldTriggerRiskAlert('HIGH', [])).toBe(true);
    expect(shouldTriggerRiskAlert('CRITICAL', [lowFinding])).toBe(true);
  });

  it('construye payloads SNS de duplicado y riesgo dentro del limite de 100 caracteres en Subject', () => {
    const veryLongTitle = `Factura_CloudHosting_${'Extraordinaria_'.repeat(10)}CH2026`;

    const dupPayload = buildDuplicateAlertPayload({
      documentId: 'doc-new-99',
      originalDocumentId: 'doc-orig-01',
      fileName: 'factura-cloudhosting-duplicada.png',
      title: veryLongTitle,
      vendorName: 'CloudHosting LATAM S.A.',
      totalAmount: 1550,
      currency: 'USD',
      fileHash: 'a1b2c3d4e5f600112233445566778899aabbccddeeff00112233445566778899',
      cacheSavedUsd: 0.012,
    });

    expect(dupPayload.subject.length).toBeLessThanOrEqual(MAX_SNS_SUBJECT_CHARS);
    expect(dupPayload.subject).not.toMatch(/[\r\n]/);
    expect(dupPayload.message).toContain('doc-new-99');
    expect(dupPayload.message).toContain('doc-orig-01');
    expect(dupPayload.message).toContain('a1b2c3d4e5f6');
    expect(dupPayload.message).toContain('$0.0120 USD');

    const riskPayload = buildRiskAlertPayload({
      documentId: 'doc-inv-891',
      title: veryLongTitle,
      fileName: 'factura-cloudhosting-sobrecobro.png',
      documentType: 'INVOICE',
      vendorName: 'CloudHosting LATAM S.A.',
      currency: 'USD',
      totalAmount: 1550,
      contractMonthlyCap: 1200,
      riskScore: 95,
      riskLevel: 'CRITICAL',
      summary: 'Sobrecobro critico respecto al contrato mensual vigente.',
      overchargeAmountUsd: 350,
      overchargePercent: 29.17,
      findings: [
        {
          category: 'CONTRACT_OVERCHARGE',
          severity: 'CRITICAL',
          title: 'Sobrecobro contractual detectado',
          explanation: 'Exceso de $350.00 USD sobre el tope de $1,200.00 USD.',
          estimatedImpactUsd: 350,
          recommendedAction: 'Retener pago y solicitar nota de credito.',
        },
      ],
    });

    expect(riskPayload.subject.length).toBeLessThanOrEqual(MAX_SNS_SUBJECT_CHARS);
    expect(riskPayload.subject).not.toMatch(/[\r\n]/);
    expect(riskPayload.message).toContain('CRITICAL (95/100)');
    expect(riskPayload.message).toContain('CloudHosting LATAM S.A.');
    expect(riskPayload.message).toContain('$1,550.00 USD');
    expect(riskPayload.message).toContain('$1,200.00 USD');
    expect(riskPayload.message).toContain('+$350.00 USD (+29.17%)');
    expect(riskPayload.message).toContain('CONTRACT_OVERCHARGE');
  });
});
