import type { ConverseCommandOutput } from '@aws-sdk/client-bedrock-runtime';
import { describe, expect, it } from 'vitest';
import {
  MAX_FOCUS_RAW_TEXT_CHARS,
  MAX_PORTFOLIO_DOCUMENTS,
  MAX_PORTFOLIO_FINDINGS,
  MAX_SESSION_HISTORY_MESSAGES,
  buildCopilotSystemPrompt,
  buildCopilotUserPrompt,
  buildPortfolioContext,
  ensureMonotonicIsoTimestamps,
  extractConverseOutputText,
  extractConverseUsage,
  orderSessionHistory,
  type CopilotDocumentRecord,
  type CopilotFindingRecord,
  type CopilotHistoryRecord,
} from '../../amplify/functions/copilot-chat/copilotHelpers';
import { parseCopilotResponse } from '../../amplify/functions/shared/bedrockParser';

function makeConverseOutput(partial: {
  readonly content?: NonNullable<NonNullable<ConverseCommandOutput['output']>['message']>['content'];
  readonly inputTokens?: number;
  readonly outputTokens?: number;
}): ConverseCommandOutput {
  return {
    $metadata: {},
    stopReason: 'end_turn',
    metrics: { latencyMs: 120 },
    output: partial.content
      ? {
          message: {
            role: 'assistant',
            content: partial.content,
          },
        }
      : undefined,
    usage:
      partial.inputTokens !== undefined || partial.outputTokens !== undefined
        ? {
            inputTokens: partial.inputTokens,
            outputTokens: partial.outputTokens,
            totalTokens: (partial.inputTokens ?? 0) + (partial.outputTokens ?? 0),
          }
        : undefined,
  };
}

describe('constantes operativas de copilotHelpers', () => {
  it('mantiene los limites exactos de sesion, cartera y extracto de foco', () => {
    expect(MAX_SESSION_HISTORY_MESSAGES).toBe(10);
    expect(MAX_PORTFOLIO_DOCUMENTS).toBe(20);
    expect(MAX_PORTFOLIO_FINDINGS).toBe(60);
    expect(MAX_FOCUS_RAW_TEXT_CHARS).toBe(3000);
  });
});

describe('orderSessionHistory', () => {
  it('filtra mensajes vacios, invierte orden DESC a ascendente y conserva los ultimos limit mensajes', () => {
    const descFromAppSync: readonly CopilotHistoryRecord[] = [
      { role: 'ASSISTANT', content: '   ', createdAt: '2026-12-12T10:05:00.000Z' },
      { role: 'ASSISTANT', content: 'Mensaje 4', createdAt: '2026-12-12T10:04:00.000Z' },
      { role: 'USER', content: 'Mensaje 3', createdAt: '2026-12-12T10:03:00.000Z' },
      { role: 'ASSISTANT', content: 'Mensaje 2', createdAt: '2026-12-12T10:02:00.000Z' },
      { role: 'USER', content: null, createdAt: '2026-12-12T10:01:30.000Z' },
      { role: 'USER', content: 'Mensaje 1', createdAt: '2026-12-12T10:01:00.000Z' },
    ];

    const ordered = orderSessionHistory(descFromAppSync, 3);
    expect(ordered.map((item) => item.content)).toEqual(['Mensaje 2', 'Mensaje 3', 'Mensaje 4']);
  });

  it('usa MAX_SESSION_HISTORY_MESSAGES por defecto y maneja limit <= 0 o fechas ausentes', () => {
    const fifteenMessages: CopilotHistoryRecord[] = [];
    for (let i = 15; i >= 1; i -= 1) {
      const minute = String(i).padStart(2, '0');
      fifteenMessages.push({
        role: i % 2 === 0 ? 'ASSISTANT' : 'USER',
        content: `Turno ${i}`,
        createdAt: `2026-12-12T10:${minute}:00.000Z`,
      });
    }

    const defaultLimited = orderSessionHistory(fifteenMessages);
    expect(defaultLimited).toHaveLength(MAX_SESSION_HISTORY_MESSAGES);
    expect(defaultLimited[0]?.content).toBe('Turno 6');
    expect(defaultLimited[9]?.content).toBe('Turno 15');

    expect(orderSessionHistory(fifteenMessages, 0)).toEqual([]);
    expect(orderSessionHistory(fifteenMessages, -2)).toEqual([]);

    const withMissingDates: readonly CopilotHistoryRecord[] = [
      { role: 'USER', content: 'Sin fecha', createdAt: undefined },
      { role: 'ASSISTANT', content: 'Con fecha', createdAt: '2026-12-12T09:00:00.000Z' },
    ];
    expect(orderSessionHistory(withMissingDates).map((m) => m.content)).toEqual([
      'Con fecha',
      'Sin fecha',
    ]);
  });
});

describe('buildPortfolioContext', () => {
  it('prioriza focusDocument primero, deduplica por id, recorta rawTextPreview y construye knownDocuments', () => {
    const longFocusPreview = 'A'.repeat(MAX_FOCUS_RAW_TEXT_CHARS + 500);
    const focusDoc: CopilotDocumentRecord = {
      id: 'doc-invoice-1',
      title: 'Factura CloudHosting #CH-2026-0891',
      fileName: 'factura-cloudhosting-sobrecobro.png',
      documentType: 'INVOICE',
      status: 'PENDING_APPROVAL',
      vendorName: 'CloudHosting LATAM S.A.',
      vendorNormalized: 'cloudhosting latam',
      currency: 'USD',
      totalAmount: 1550,
      taxAmount: 213.79,
      invoiceNumber: 'CH-2026-0891',
      issueDate: '2026-12-01',
      dueDate: '2026-12-31',
      riskScore: 92,
      riskLevel: 'CRITICAL',
      summary: 'Sobrecobro detectado frente al contrato vigente.',
      rawTextPreview: longFocusPreview,
      createdAt: '2026-12-12T12:00:00.000Z',
    };

    const contractDoc: CopilotDocumentRecord = {
      id: 'doc-contract-1',
      title: 'Contrato Marco CloudHosting LATAM',
      fileName: 'contrato-cloudhosting-latam.png',
      documentType: 'CONTRACT',
      status: 'APPROVED',
      vendorName: 'CloudHosting LATAM S.A.',
      vendorNormalized: 'cloudhosting latam',
      currency: 'USD',
      contractMonthlyCap: 1200,
      renewalDate: '2027-01-15',
      riskScore: 64,
      riskLevel: 'HIGH',
      summary: 'Tope mensual pactado de $1,200.00 USD.',
      rawTextPreview: 'ESTE_TEXTO_CRUDO_NO_DEBE_APARECER_PARA_NO_FOCO',
      createdAt: '2026-12-10T09:00:00.000Z',
    };

    const fallbackTitleDoc: CopilotDocumentRecord = {
      id: 'doc-dup-1',
      title: '   ',
      fileName: 'factura-cloudhosting-duplicada.png',
      documentType: 'INVOICE',
      status: 'FLAGGED_DUPLICATE',
      cacheHit: true,
      duplicateOfDocumentId: 'doc-invoice-1',
      totalAmount: 1550,
      currency: 'USD',
      riskScore: 95,
      riskLevel: 'CRITICAL',
    };

    const findings: readonly CopilotFindingRecord[] = [
      {
        id: 'f-1',
        documentId: 'doc-invoice-1',
        category: 'CONTRACT_OVERCHARGE',
        severity: 'CRITICAL',
        title: 'Exceso sobre tope mensual',
        explanation: 'Cobra $1,550.00 USD contra tope de $1,200.00 USD (+$350.00 USD).',
        evidenceQuote: 'Total a pagar: $1,550.00 USD',
        estimatedImpactUsd: 350,
        relatedContractId: 'doc-contract-1',
        recommendedAction: 'Rechazar factura y solicitar nota de credito.',
      },
      {
        // Duplicado por id que debe ignorarse al combinar list + fallback
        id: 'f-1',
        documentId: 'doc-invoice-1',
        category: 'CONTRACT_OVERCHARGE',
        severity: 'CRITICAL',
        title: 'Exceso duplicado',
        explanation: 'No debe repetirse.',
      },
      {
        id: 'f-2',
        documentId: 'doc-contract-1',
        category: 'AUTO_RENEWAL',
        severity: 'MEDIUM',
        title: 'Renovacion automatica 60 dias',
        explanation: 'Clausula de renovacion automatica sin preaviso corto.',
      },
      {
        id: 'f-orphan',
        documentId: 'doc-inexistente',
        category: 'MISSING_DATA',
        severity: 'LOW',
        title: 'Hallazgo huerfano',
        explanation: 'No pertenece a ningun documento incluido.',
      },
    ];

    const built = buildPortfolioContext({
      focusDocument: focusDoc,
      documents: [contractDoc, focusDoc, fallbackTitleDoc, contractDoc],
      findings,
    });

    expect(built.documentCount).toBe(3);
    expect(built.findingCount).toBe(2);
    expect(built.knownDocuments).toEqual([
      { id: 'doc-invoice-1', title: 'Factura CloudHosting #CH-2026-0891' },
      { id: 'doc-contract-1', title: 'Contrato Marco CloudHosting LATAM' },
      { id: 'doc-dup-1', title: 'factura-cloudhosting-duplicada.png' },
    ]);

    const focusIndex = built.contextText.indexOf('[DOCUMENTO EN FOCO] documentId=doc-invoice-1');
    const contractIndex = built.contextText.indexOf('[DOCUMENTO EN CARTERA #2] documentId=doc-contract-1');
    expect(focusIndex).toBeGreaterThan(-1);
    expect(contractIndex).toBeGreaterThan(focusIndex);
    expect(built.contextText).toContain(`${'A'.repeat(MAX_FOCUS_RAW_TEXT_CHARS - 3)}...`);
    expect(built.contextText).not.toContain('A'.repeat(MAX_FOCUS_RAW_TEXT_CHARS + 1));
    expect(built.contextText).not.toContain('ESTE_TEXTO_CRUDO_NO_DEBE_APARECER_PARA_NO_FOCO');
    expect(built.contextText).not.toContain('Hallazgo huerfano');
    expect(built.contextText).not.toContain('Exceso duplicado');
  });

  it('respeta los limites MAX_PORTFOLIO_DOCUMENTS y MAX_PORTFOLIO_FINDINGS', () => {
    const manyDocs: CopilotDocumentRecord[] = [];
    const manyFindings: CopilotFindingRecord[] = [];

    for (let i = 1; i <= 25; i += 1) {
      const docId = `doc-${i}`;
      manyDocs.push({
        id: docId,
        title: `Documento ${i}`,
        status: 'PENDING_APPROVAL',
      });
      for (let j = 1; j <= 4; j += 1) {
        manyFindings.push({
          id: `finding-${i}-${j}`,
          documentId: docId,
          category: 'RISKY_CLAUSE',
          severity: 'MEDIUM',
          title: `Hallazgo ${i}-${j}`,
          explanation: `Detalle ${i}-${j}`,
        });
      }
    }

    const built = buildPortfolioContext({
      documents: manyDocs,
      findings: manyFindings,
    });

    expect(built.documentCount).toBe(MAX_PORTFOLIO_DOCUMENTS);
    expect(built.knownDocuments).toHaveLength(MAX_PORTFOLIO_DOCUMENTS);
    expect(built.findingCount).toBe(MAX_PORTFOLIO_FINDINGS);
  });

  it('retorna contexto vacio seguro cuando no existen documentos', () => {
    const built = buildPortfolioContext({
      focusDocument: null,
      documents: [],
      findings: [{ id: 'f-1', documentId: 'doc-1', title: 'X', explanation: 'Y' }],
    });

    expect(built.documentCount).toBe(0);
    expect(built.findingCount).toBe(0);
    expect(built.knownDocuments).toEqual([]);
    expect(built.contextText).toContain('No hay documentos cargados');
  });
});

describe('integracion pura con parseCopilotResponse y prompts del Copiloto', () => {
  it('filtra citas inventadas usando knownDocuments y devuelve [] cuando no hay citas validas', () => {
    const portfolio = buildPortfolioContext({
      documents: [
        {
          id: 'doc-contract-1',
          title: 'Contrato CloudHosting LATAM',
          documentType: 'CONTRACT',
          contractMonthlyCap: 1200,
          currency: 'USD',
        },
        {
          id: 'doc-invoice-1',
          title: 'Factura #CH-2026-0891',
          documentType: 'INVOICE',
          totalAmount: 1550,
          currency: 'USD',
        },
      ],
      findings: [],
    });

    const llmWithHallucinatedCitation = JSON.stringify({
      answer: 'Existe un sobrecobro de $350.00 USD respecto al tope mensual.',
      citations: [
        {
          documentId: 'doc-inventado-999',
          title: 'Contrato Falso',
          excerpt: 'Dato inventado',
        },
        {
          documentId: 'doc-invoice-1',
          title: 'Titulo alterado por el modelo',
          excerpt: 'Total: $1,550.00 USD',
        },
      ],
    });

    const parsedValid = parseCopilotResponse(llmWithHallucinatedCitation, portfolio.knownDocuments);
    expect(parsedValid.usedFallback).toBe(false);
    expect(parsedValid.citations).toEqual([
      {
        documentId: 'doc-invoice-1',
        title: 'Factura #CH-2026-0891',
        excerpt: 'Total: $1,550.00 USD',
      },
    ]);

    const llmOnlyInvalidCitations = JSON.stringify({
      answer: 'Consulta general sin respaldo documental directo.',
      citations: [
        {
          documentId: 'doc-inexistente',
          title: 'Fantasma',
          excerpt: 'Texto',
        },
      ],
    });
    const parsedEmptyCitations = parseCopilotResponse(
      llmOnlyInvalidCitations,
      portfolio.knownDocuments,
    );
    expect(parsedEmptyCitations.citations).toEqual([]);

    const plainTextFallback = parseCopilotResponse(
      'No hay suficientes datos para confirmar el impuesto.',
      portfolio.knownDocuments,
    );
    expect(plainTextFallback.usedFallback).toBe(true);
    expect(plainTextFallback.citations).toEqual([]);
  });

  it('construye system prompt y user prompt en espanol con grounding estricto e historial', () => {
    const systemPrompt = buildCopilotSystemPrompt();
    expect(systemPrompt).toContain('PROHIBIDO inventar');
    expect(systemPrompt).toContain('"citations"');
    expect(systemPrompt).toContain('"documentId"');

    const userPrompt = buildCopilotUserPrompt({
      question: 'Cual es el sobrecobro total de CloudHosting?',
      portfolioContext: '[DOCUMENTO EN FOCO] documentId=doc-invoice-1',
      history: [
        { role: 'USER', content: 'Hola, revisa CloudHosting.' },
        { role: 'ASSISTANT', content: 'Detecte un contrato con tope de $1,200 USD.' },
      ],
      focusDocumentId: 'doc-invoice-1',
    });

    expect(userPrompt).toContain('Documento en foco solicitado: doc-invoice-1');
    expect(userPrompt).toContain('[DOCUMENTO EN FOCO] documentId=doc-invoice-1');
    expect(userPrompt).toContain('- [Usuario] Hola, revisa CloudHosting.');
    expect(userPrompt).toContain('- [Asistente] Detecte un contrato con tope de $1,200 USD.');
    expect(userPrompt).toContain('Cual es el sobrecobro total de CloudHosting?');
  });
});

describe('ensureMonotonicIsoTimestamps, extractConverseOutputText y extractConverseUsage', () => {
  it('garantiza assistantMs >= userMs + 1 ante empates o desfase de reloj', () => {
    const baseMs = Date.UTC(2026, 11, 13, 2, 0, 0, 500);

    const equalCase = ensureMonotonicIsoTimestamps(baseMs, baseMs);
    expect(Date.parse(equalCase.userCreatedAt)).toBe(baseMs);
    expect(Date.parse(equalCase.assistantCreatedAt)).toBe(baseMs + 1);

    const skewedCase = ensureMonotonicIsoTimestamps(baseMs, baseMs - 2500);
    expect(Date.parse(skewedCase.userCreatedAt)).toBe(baseMs);
    expect(Date.parse(skewedCase.assistantCreatedAt)).toBe(baseMs + 1);

    const normalCase = ensureMonotonicIsoTimestamps(baseMs, baseMs + 420);
    expect(Date.parse(normalCase.userCreatedAt)).toBe(baseMs);
    expect(Date.parse(normalCase.assistantCreatedAt)).toBe(baseMs + 420);
  });

  it('extrae texto concatenado y uso de tokens saneado desde ConverseCommandOutput', () => {
    const multiBlockOutput = makeConverseOutput({
      content: [
        { text: 'Primera parte' },
        { toolUse: { toolUseId: 't-1', name: 'noop', input: {} } },
        { text: '' },
        { text: 'Segunda parte  ' },
      ],
      inputTokens: 1240,
      outputTokens: 185,
    });

    expect(extractConverseOutputText(multiBlockOutput)).toBe('Primera parte\nSegunda parte');
    expect(extractConverseUsage(multiBlockOutput)).toEqual({
      inputTokens: 1240,
      outputTokens: 185,
    });

    const emptyOutput = makeConverseOutput({
      inputTokens: -10,
      outputTokens: Number.NaN,
    });
    expect(extractConverseOutputText(emptyOutput)).toBe('');
    expect(extractConverseUsage(emptyOutput)).toEqual({
      inputTokens: 0,
      outputTokens: 0,
    });

    const missingUsageOutput = makeConverseOutput({});
    expect(extractConverseOutputText(missingUsageOutput)).toBe('');
    expect(extractConverseUsage(missingUsageOutput)).toEqual({
      inputTokens: 0,
      outputTokens: 0,
    });
  });
});
