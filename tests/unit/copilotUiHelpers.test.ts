import { describe, expect, it } from 'vitest';
import {
  COPILOT_QUICK_PROMPTS,
  MAX_COPILOT_QUESTION_CHARS,
  formatBedrockModelLabel,
  mapCopilotErrorToSpanish,
  parseCopilotCitations,
  sortCopilotMessagesChronologically,
  validateCopilotQuestion,
  type CopilotChatMessage,
} from '../../src/lib/copilotHelpers';

function makeMessage(overrides: Partial<CopilotChatMessage> = {}): CopilotChatMessage {
  return {
    id: 'msg-1',
    role: 'USER',
    content: 'Mensaje de prueba',
    citations: [],
    createdAt: '2026-12-13T01:00:00.000Z',
    ...overrides,
  };
}

describe('COPILOT_QUICK_PROMPTS', () => {
  it('incluye exactamente 4 sugerencias ejecutivas en espanol cubriendo los casos clave', () => {
    expect(COPILOT_QUICK_PROMPTS).toHaveLength(4);

    for (const prompt of COPILOT_QUICK_PROMPTS) {
      expect(prompt.id.trim().length).toBeGreaterThan(0);
      expect(prompt.label.trim().length).toBeGreaterThan(0);
      expect(prompt.question.trim().length).toBeGreaterThan(0);
      expect(prompt.question.length).toBeLessThanOrEqual(MAX_COPILOT_QUESTION_CHARS);
    }

    const combinedQuestions = COPILOT_QUICK_PROMPTS.map((item) => item.question.toLowerCase()).join(
      ' ',
    );
    expect(combinedQuestions).toContain('sobrecobro');
    expect(combinedQuestions).toContain('sha-256');
    expect(combinedQuestions).toContain('pendientes');
    expect(combinedQuestions).toContain('cláusulas');
  });
});

describe('parseCopilotCitations', () => {
  it('acepta arreglo directo, limpia espacios y deduplica por documentId', () => {
    const parsed = parseCopilotCitations([
      {
        documentId: '  doc-1  ',
        title: '  Contrato CloudHosting LATAM  ',
        excerpt: '  Tope mensual de $1,200.00 USD  ',
      },
      {
        documentId: 'doc-1',
        title: 'Contrato duplicado',
        excerpt: 'Debe ignorarse al repetir documentId',
      },
      {
        documentId: 'doc-2',
        title: 'Factura #CH-2026-0891',
        excerpt: 12345,
      },
    ]);

    expect(parsed).toEqual([
      {
        documentId: 'doc-1',
        title: 'Contrato CloudHosting LATAM',
        excerpt: 'Tope mensual de $1,200.00 USD',
      },
      {
        documentId: 'doc-2',
        title: 'Factura #CH-2026-0891',
        excerpt: '',
      },
    ]);
  });

  it('parsea strings JSON simples o doblemente serializados e ignora entradas invalidas', () => {
    const rawJson = JSON.stringify([
      null,
      'invalido',
      { documentId: '', title: 'Sin ID', excerpt: 'x' },
      { documentId: 'doc-missing-title', title: '   ', excerpt: 'x' },
      {
        documentId: 'doc-inv-1',
        title: 'Factura CloudHosting',
        excerpt: 'Total $1,550.00 USD (+$350.00 USD)',
      },
    ]);

    expect(parseCopilotCitations(rawJson)).toEqual([
      {
        documentId: 'doc-inv-1',
        title: 'Factura CloudHosting',
        excerpt: 'Total $1,550.00 USD (+$350.00 USD)',
      },
    ]);

    const doubleEncoded = JSON.stringify(rawJson);
    expect(parseCopilotCitations(doubleEncoded)).toEqual([
      {
        documentId: 'doc-inv-1',
        title: 'Factura CloudHosting',
        excerpt: 'Total $1,550.00 USD (+$350.00 USD)',
      },
    ]);
  });

  it('retorna arreglo vacio sin lanzar ante entradas nulas, corruptas o no arreglo', () => {
    expect(parseCopilotCitations(null)).toEqual([]);
    expect(parseCopilotCitations(undefined)).toEqual([]);
    expect(parseCopilotCitations('')).toEqual([]);
    expect(parseCopilotCitations('   ')).toEqual([]);
    expect(parseCopilotCitations('{json-corrupto')).toEqual([]);
    expect(parseCopilotCitations('{"documentId":"doc-1"}')).toEqual([]);
    expect(parseCopilotCitations(42)).toEqual([]);
  });
});

describe('sortCopilotMessagesChronologically', () => {
  it('ordena ascendentemente por createdAt sin mutar la lista original y aplica desempate USER antes que ASSISTANT e id', () => {
    const original: readonly CopilotChatMessage[] = [
      makeMessage({
        id: 'm-4',
        role: 'ASSISTANT',
        content: 'Sin fecha asistente',
        createdAt: null,
      }),
      makeMessage({
        id: 'm-3',
        role: 'ASSISTANT',
        content: 'Respuesta empate timestamp',
        createdAt: '2026-12-13T01:00:00.000Z',
      }),
      makeMessage({
        id: 'm-2',
        role: 'USER',
        content: 'Pregunta B mismo timestamp',
        createdAt: '2026-12-13T01:00:00.000Z',
      }),
      makeMessage({
        id: 'm-1',
        role: 'USER',
        content: 'Pregunta A mismo timestamp',
        createdAt: '2026-12-13T01:00:00.000Z',
      }),
      makeMessage({
        id: 'm-0',
        role: 'USER',
        content: 'Primera pregunta',
        createdAt: '2026-12-13T00:55:00.000Z',
      }),
      makeMessage({
        id: 'm-5',
        role: 'USER',
        content: 'Fecha invalida usuario',
        createdAt: 'fecha-no-valida',
      }),
    ];

    const snapshot = [...original];
    const sorted = sortCopilotMessagesChronologically(original);

    expect(original).toEqual(snapshot);
    expect(sorted.map((item) => item.id)).toEqual(['m-0', 'm-1', 'm-2', 'm-3', 'm-5', 'm-4']);
  });
});

describe('formatBedrockModelLabel', () => {
  it('formatea modelos Nova, cache SHA-256 y respaldos legibles', () => {
    expect(formatBedrockModelLabel('us.amazon.nova-pro-v1:0')).toBe('Amazon Nova Pro');
    expect(formatBedrockModelLabel('amazon.NOVA-PRO-v1:0')).toBe('Amazon Nova Pro');
    expect(formatBedrockModelLabel('us.amazon.nova-lite-v1:0')).toBe('Amazon Nova Lite');
    expect(formatBedrockModelLabel('SHA256_CACHE')).toBe('Caché SHA-256');
    expect(formatBedrockModelLabel('sha256-cache')).toBe('Caché SHA-256');
    expect(formatBedrockModelLabel('  anthropic.claude-3-5-sonnet  ')).toBe(
      'anthropic.claude-3-5-sonnet',
    );
    expect(formatBedrockModelLabel(null)).toBe('Amazon Bedrock');
    expect(formatBedrockModelLabel(undefined)).toBe('Amazon Bedrock');
    expect(formatBedrockModelLabel('   ')).toBe('Amazon Bedrock');
  });
});

describe('validateCopilotQuestion', () => {
  it('recorta espacios y valida longitud maxima de 2000 caracteres', () => {
    expect(validateCopilotQuestion('  ¿Cuál es el sobrecobro total?  ')).toEqual({
      ok: true,
      value: '¿Cuál es el sobrecobro total?',
    });

    const maxValid = 'A'.repeat(MAX_COPILOT_QUESTION_CHARS);
    expect(validateCopilotQuestion(`  ${maxValid}  `)).toEqual({
      ok: true,
      value: maxValid,
    });

    const emptyResult = validateCopilotQuestion('   \n\t  ');
    expect(emptyResult.ok).toBe(false);
    if (!emptyResult.ok) {
      expect(emptyResult.reason.toLowerCase()).toContain('pregunta');
    }

    const overLimit = validateCopilotQuestion('X'.repeat(MAX_COPILOT_QUESTION_CHARS + 1));
    expect(overLimit.ok).toBe(false);
    if (!overLimit.ok) {
      expect(overLimit.reason).toContain(String(MAX_COPILOT_QUESTION_CHARS));
    }
  });
});

describe('mapCopilotErrorToSpanish', () => {
  it('traduce errores de autorizacion, sesion, throttling, timeout, red y fallos desconocidos', () => {
    expect(
      mapCopilotErrorToSpanish({
        errors: [{ message: 'Not Authorized to access askCopilot on type Mutation' }],
      }),
    ).toContain('autorización');

    expect(mapCopilotErrorToSpanish(new Error('Token expired for current session'))).toContain(
      'sesión',
    );

    expect(
      mapCopilotErrorToSpanish(new Error('ThrottlingException: Rate exceeded in Bedrock')),
    ).toContain('demasiadas solicitudes');

    expect(mapCopilotErrorToSpanish(new Error('Request timed out (AbortError)'))).toContain(
      'demasiado tiempo',
    );

    expect(mapCopilotErrorToSpanish(new Error('Failed to fetch'))).toContain('Error de conexión');

    expect(mapCopilotErrorToSpanish('ServiceUnavailableException from Bedrock')).toContain(
      'Amazon Bedrock',
    );

    expect(mapCopilotErrorToSpanish(null)).toContain('AWS AppSync');
  });
});
