import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  DEMO_FALLBACK_FETCH_EVERY_MS,
  DEMO_POLL_INTERVAL_MS,
  DEMO_SCENARIO_STEPS,
  DEMO_STEP_TIMEOUT_MS,
  computeSha256Hex,
  evaluateDemoStep,
  formatDemoProgressLabel,
  summarizePreflight,
} from '../../src/lib/demoKit';

describe('constantes y definicion de DEMO_SCENARIO_STEPS', () => {
  it('define exactamente 3 pasos en orden contrato -> factura sobrecobro -> factura duplicada', () => {
    expect(DEMO_STEP_TIMEOUT_MS).toBe(180_000);
    expect(DEMO_POLL_INTERVAL_MS).toBe(1_500);
    expect(DEMO_FALLBACK_FETCH_EVERY_MS).toBe(5_000);

    expect(DEMO_SCENARIO_STEPS).toHaveLength(3);
    expect(DEMO_SCENARIO_STEPS[0]).toMatchObject({
      index: 1,
      fileName: 'contrato-cloudhosting-latam.png',
      publicPath: '/demo-docs/contrato-cloudhosting-latam.png',
      documentType: 'CONTRACT',
      title: 'Contrato CloudHosting LATAM',
      expectation: 'PROCESSED',
    });
    expect(DEMO_SCENARIO_STEPS[1]).toMatchObject({
      index: 2,
      fileName: 'factura-cloudhosting-sobrecobro.png',
      publicPath: '/demo-docs/factura-cloudhosting-sobrecobro.png',
      documentType: 'INVOICE',
      title: 'Factura CloudHosting CH-2026-0891',
      expectation: 'PROCESSED_WITH_HASH',
    });
    expect(DEMO_SCENARIO_STEPS[2]).toMatchObject({
      index: 3,
      fileName: 'factura-cloudhosting-duplicada.png',
      publicPath: '/demo-docs/factura-cloudhosting-duplicada.png',
      documentType: 'INVOICE',
      title: 'Factura CloudHosting CH-2026-0891 (reenvío)',
      expectation: 'DUPLICATE',
    });
  });
});

describe('evaluateDemoStep', () => {
  it('evalua expectativa PROCESSED', () => {
    const step = { expectation: 'PROCESSED' } as const;

    expect(evaluateDemoStep(step, null)).toBe('waiting');
    expect(evaluateDemoStep(step, { status: 'EXTRACTING_OCR' })).toBe('waiting');
    expect(evaluateDemoStep(step, { status: 'PENDING_APPROVAL' })).toBe('completed');
    expect(evaluateDemoStep(step, { status: 'APPROVED' })).toBe('completed');
    expect(evaluateDemoStep(step, { status: 'REJECTED' })).toBe('completed');
    expect(evaluateDemoStep(step, { status: 'FLAGGED_DUPLICATE' })).toBe('completed_duplicate');
    expect(evaluateDemoStep(step, { status: 'FAILED' })).toBe('failed');
  });

  it('exige fileHash no vacio para considerar completado PROCESSED_WITH_HASH', () => {
    const step = { expectation: 'PROCESSED_WITH_HASH' } as const;

    expect(evaluateDemoStep(step, { status: 'PENDING_APPROVAL', fileHash: null })).toBe('waiting');
    expect(evaluateDemoStep(step, { status: 'PENDING_APPROVAL', fileHash: '   ' })).toBe('waiting');
    expect(
      evaluateDemoStep(step, {
        status: 'PENDING_APPROVAL',
        fileHash: '07ec748e1a3637f95dbd9dd6a1e9ecb1d773f9750f853a5ed0c872468a2b3546',
      }),
    ).toBe('completed');
    expect(evaluateDemoStep(step, { status: 'APPROVED', fileHash: 'abc123' })).toBe('completed');
    expect(evaluateDemoStep(step, { status: 'FLAGGED_DUPLICATE', fileHash: null })).toBe(
      'completed_duplicate',
    );
    expect(evaluateDemoStep(step, { status: 'FAILED', fileHash: 'abc123' })).toBe('failed');
  });

  it('evalua expectativa DUPLICATE y detecta completado o resultado inesperado', () => {
    const step = { expectation: 'DUPLICATE' } as const;

    expect(evaluateDemoStep(step, { status: 'HASH_CHECKING' })).toBe('waiting');
    expect(evaluateDemoStep(step, { status: 'FLAGGED_DUPLICATE' })).toBe('completed');
    expect(evaluateDemoStep(step, { status: 'PENDING_APPROVAL' })).toBe('unexpected');
    expect(evaluateDemoStep(step, { status: 'APPROVED' })).toBe('unexpected');
    expect(evaluateDemoStep(step, { status: 'REJECTED' })).toBe('unexpected');
    expect(evaluateDemoStep(step, { status: 'FAILED' })).toBe('failed');
  });
});

describe('computeSha256Hex', () => {
  it('calcula el digest SHA-256 en minusculas de 64 caracteres para Uint8Array y ArrayBuffer', async () => {
    const bytes = new TextEncoder().encode('docops-copilot');
    const expected = createHash('sha256').update(bytes).digest('hex');

    const fromUint8 = await computeSha256Hex(bytes);
    expect(fromUint8).toBe(expected);
    expect(fromUint8).toHaveLength(64);
    expect(fromUint8).toMatch(/^[0-9a-f]{64}$/);

    const fromArrayBuffer = await computeSha256Hex(bytes.buffer.slice(0));
    expect(fromArrayBuffer).toBe(expected);

    const emptyDigest = await computeSha256Hex(new Uint8Array(0));
    expect(emptyDigest).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  });

  it('respeta sub-vistas (byteOffset/byteLength) de Uint8Array', async () => {
    const full = new TextEncoder().encode('XXholaXX');
    const subview = full.subarray(2, 6);
    const expectedHola = 'b221d9dbb083a7f33428d7c2a3c3198ae925614d70210e28716ccaa7cd4ddb79';

    expect(await computeSha256Hex(subview)).toBe(expectedHola);
  });
});

describe('summarizePreflight y formatDemoProgressLabel', () => {
  it('resume cuando no hay coincidencias previas y cuando ya existen documentos con igual hash', () => {
    expect(summarizePreflight([])).toEqual({
      hasExistingOriginals: false,
      message: '',
    });

    expect(
      summarizePreflight([
        { fileName: 'contrato-cloudhosting-latam.png', fileHash: 'abc', existingCount: 0 },
      ]),
    ).toEqual({
      hasExistingOriginals: false,
      message: '',
    });

    const summary = summarizePreflight([
      { fileName: 'contrato-cloudhosting-latam.png', fileHash: 'hash1', existingCount: 1 },
      { fileName: 'factura-cloudhosting-sobrecobro.png', fileHash: 'hash2', existingCount: 2 },
    ]);
    expect(summary.hasExistingOriginals).toBe(true);
    expect(summary.message).toContain('3 documento(s)');
    expect(summary.message).toContain('SHA-256');
    expect(summary.message).toContain('duplicados');
    expect(summary.message).toContain('contrato-cloudhosting-latam.png');
    expect(summary.message).toContain('factura-cloudhosting-sobrecobro.png');
  });

  it('formatea etiquetas ejecutivas de progreso por fase del Kit Demo', () => {
    expect(formatDemoProgressLabel(0, 3, 'PREFLIGHT')).toContain('SHA-256');
    expect(formatDemoProgressLabel(1, 3, 'REGISTERING')).toBe(
      'Paso 1/3 · Registrando documento en AppSync',
    );
    expect(formatDemoProgressLabel(2, 3, 'UPLOADING', 64.4)).toBe(
      'Paso 2/3 · Subiendo a S3 (64%)',
    );
    expect(formatDemoProgressLabel(2, 3, 'UPLOADING')).toBe('Paso 2/3 · Subiendo a S3');
    expect(formatDemoProgressLabel(3, 3, 'PROCESSING', undefined, 'Verificando hash')).toBe(
      'Paso 3/3 · Procesando: Verificando hash',
    );
    expect(formatDemoProgressLabel(3, 3, 'DONE')).toBe('Escenario demo completado (3/3)');
    expect(formatDemoProgressLabel(2, 3, 'FAILED', undefined, 'Timeout en pipeline')).toBe(
      'Paso 2/3 · Error: Timeout en pipeline',
    );
  });
});
