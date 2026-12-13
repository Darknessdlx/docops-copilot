import { describe, expect, it } from 'vitest';
import {
  buildPipelineStepper,
  getRiskBadgeVariant,
  isDocumentProcessing,
  parseFailedStageFromSummary,
} from '../../src/lib/pipelineStages';

describe('parseFailedStageFromSummary', () => {
  it('mapea etapas reales emitidas por process-document hacia PipelineStepKey', () => {
    expect(parseFailedStageFromSummary('Error en etapa BOOTSTRAP_DOCUMENT: timeout')).toBe(
      'UPLOADED',
    );
    expect(parseFailedStageFromSummary('Error en etapa UPLOADED: clave invalida')).toBe(
      'UPLOADED',
    );
    expect(parseFailedStageFromSummary('Error en etapa HASH_CHECKING: S3 AccessDenied')).toBe(
      'HASH',
    );
    expect(parseFailedStageFromSummary('Error en etapa DUPLICATE_FLAGGED: AppSync')).toBe('HASH');
    expect(
      parseFailedStageFromSummary('Error en etapa EXTRACTING_OCR: UnsupportedDocumentException'),
    ).toBe('OCR');
    expect(parseFailedStageFromSummary('Error en etapa AUDITING_AI: Bedrock throttling')).toBe(
      'AUDIT',
    );
    expect(
      parseFailedStageFromSummary('Error en etapa PERSIST_AUDIT_RESULTS: Validation error'),
    ).toBe('AUDIT');
  });

  it('retorna null cuando el resumen no contiene una etapa reconocible', () => {
    expect(parseFailedStageFromSummary(null)).toBeNull();
    expect(parseFailedStageFromSummary(undefined)).toBeNull();
    expect(parseFailedStageFromSummary('')).toBeNull();
    expect(parseFailedStageFromSummary('Error generico sin etiqueta de etapa')).toBeNull();
    expect(parseFailedStageFromSummary('Error en etapa DESCONOCIDA: fallo')).toBeNull();
  });
});

describe('buildPipelineStepper', () => {
  it('representa correctamente las 4 etapas activas en procesamiento', () => {
    const uploaded = buildPipelineStepper('UPLOADED');
    expect(uploaded.steps.map((step) => step.state)).toEqual([
      'active',
      'pending',
      'pending',
      'pending',
      'pending',
    ]);
    expect(uploaded.steps.map((step) => step.label)).toEqual([
      'Subido',
      'Hash SHA-256',
      'OCR Textract',
      'Auditoría Bedrock',
      'En espera',
    ]);
    expect(uploaded.finalLabel).toBe('En espera');
    expect(uploaded.finalVariant).toBe('neutral');
    expect(uploaded.isProcessing).toBe(true);
    expect(uploaded.isTerminal).toBe(false);

    expect(buildPipelineStepper('HASH_CHECKING').steps.map((s) => s.state)).toEqual([
      'complete',
      'active',
      'pending',
      'pending',
      'pending',
    ]);
    expect(buildPipelineStepper('EXTRACTING_OCR').steps.map((s) => s.state)).toEqual([
      'complete',
      'complete',
      'active',
      'pending',
      'pending',
    ]);
    expect(buildPipelineStepper('AUDITING_AI').steps.map((s) => s.state)).toEqual([
      'complete',
      'complete',
      'complete',
      'active',
      'pending',
    ]);
  });

  it('representa estados terminales PENDING_APPROVAL, APPROVED, REJECTED y FLAGGED_DUPLICATE', () => {
    const pendingApproval = buildPipelineStepper('PENDING_APPROVAL');
    expect(pendingApproval.steps.map((s) => s.state)).toEqual([
      'complete',
      'complete',
      'complete',
      'complete',
      'complete',
    ]);
    expect(pendingApproval.finalLabel).toBe('Listo');
    expect(pendingApproval.finalVariant).toBe('warn');
    expect(pendingApproval.isProcessing).toBe(false);
    expect(pendingApproval.isTerminal).toBe(true);

    const approved = buildPipelineStepper('APPROVED');
    expect(approved.finalLabel).toBe('Aprobado');
    expect(approved.finalVariant).toBe('ok');
    expect(approved.isTerminal).toBe(true);

    const rejected = buildPipelineStepper('REJECTED');
    expect(rejected.finalLabel).toBe('Rechazado');
    expect(rejected.finalVariant).toBe('critical');
    expect(rejected.isTerminal).toBe(true);

    const duplicate = buildPipelineStepper('FLAGGED_DUPLICATE');
    expect(duplicate.steps.map((s) => s.state)).toEqual([
      'complete',
      'complete',
      'skipped',
      'skipped',
      'complete',
    ]);
    expect(duplicate.finalLabel).toBe('Duplicado');
    expect(duplicate.finalVariant).toBe('critical');
    expect(duplicate.isProcessing).toBe(false);
    expect(duplicate.isTerminal).toBe(true);
  });

  it('marca la etapa fallida exacta en FAILED y cae a FINAL cuando summary no especifica etapa', () => {
    const failedAtOcr = buildPipelineStepper(
      'FAILED',
      'Error en etapa EXTRACTING_OCR: Textract rechazo el archivo',
    );
    expect(failedAtOcr.steps.map((s) => s.state)).toEqual([
      'complete',
      'complete',
      'failed',
      'pending',
      'pending',
    ]);
    expect(failedAtOcr.finalLabel).toBe('Error');
    expect(failedAtOcr.finalVariant).toBe('critical');
    expect(failedAtOcr.isProcessing).toBe(false);
    expect(failedAtOcr.isTerminal).toBe(true);

    const failedAtUpload = buildPipelineStepper('FAILED', 'Error en etapa BOOTSTRAP_DOCUMENT: x');
    expect(failedAtUpload.steps.map((s) => s.state)).toEqual([
      'failed',
      'pending',
      'pending',
      'pending',
      'pending',
    ]);

    const failedAtAudit = buildPipelineStepper('FAILED', 'Error en etapa AUDITING_AI: timeout');
    expect(failedAtAudit.steps.map((s) => s.state)).toEqual([
      'complete',
      'complete',
      'complete',
      'failed',
      'pending',
    ]);

    const failedUnknownStage = buildPipelineStepper('FAILED', 'Fallo inesperado');
    expect(failedUnknownStage.steps.map((s) => s.state)).toEqual([
      'pending',
      'pending',
      'pending',
      'pending',
      'failed',
    ]);
    expect(failedUnknownStage.finalLabel).toBe('Error');
    expect(failedUnknownStage.finalVariant).toBe('critical');
  });

  it('maneja estados nulos o desconocidos sin lanzar errores', () => {
    for (const raw of [null, undefined, '', 'CUSTOM_UNKNOWN']) {
      const model = buildPipelineStepper(raw);
      expect(model.steps.map((s) => s.state)).toEqual([
        'pending',
        'pending',
        'pending',
        'pending',
        'pending',
      ]);
      expect(model.finalLabel).toBe('Sin estado');
      expect(model.finalVariant).toBe('neutral');
      expect(model.isProcessing).toBe(false);
      expect(model.isTerminal).toBe(false);
    }
  });
});

describe('isDocumentProcessing y getRiskBadgeVariant', () => {
  it('identifica correctamente estados en procesamiento', () => {
    expect(isDocumentProcessing('UPLOADED')).toBe(true);
    expect(isDocumentProcessing('HASH_CHECKING')).toBe(true);
    expect(isDocumentProcessing('EXTRACTING_OCR')).toBe(true);
    expect(isDocumentProcessing(' audIting_ai ')).toBe(true);
    expect(isDocumentProcessing('AUDITING_AI')).toBe(true);
    expect(isDocumentProcessing('PENDING_APPROVAL')).toBe(false);
    expect(isDocumentProcessing('FLAGGED_DUPLICATE')).toBe(false);
    expect(isDocumentProcessing('FAILED')).toBe(false);
    expect(isDocumentProcessing(null)).toBe(false);
  });

  it('traduce niveles de riesgo a variantes semanticas', () => {
    expect(getRiskBadgeVariant('LOW')).toBe('ok');
    expect(getRiskBadgeVariant('MEDIUM')).toBe('warn');
    expect(getRiskBadgeVariant('HIGH')).toBe('critical');
    expect(getRiskBadgeVariant('CRITICAL')).toBe('critical');
    expect(getRiskBadgeVariant(' low ')).toBe('ok');
    expect(getRiskBadgeVariant(null)).toBe('neutral');
    expect(getRiskBadgeVariant('OTHER')).toBe('neutral');
  });
});
