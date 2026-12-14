import { describe, expect, it } from 'vitest';
import {
  ALLOWED_RESET_GROUPS,
  S3_DELETE_BATCH_SIZE,
  S3_DOCUMENTS_PREFIX,
  buildResetSummary,
  chunkStrings,
  extractResetActorIdentity,
  isManagedDocumentKey,
} from '../../amplify/functions/reset-workspace/resetHelpers';

describe('extractResetActorIdentity', () => {
  it('autoriza al grupo OPERATOR y extrae email desde claims.email', () => {
    const result = extractResetActorIdentity({
      username: 'sub-operator-1',
      claims: { email: '  operador@docops-demo.local  ' },
      groups: ['OPERATOR'],
    });

    expect(result).toEqual({
      authorized: true,
      email: 'operador@docops-demo.local',
      username: 'sub-operator-1',
      role: 'OPERATOR',
    });
  });

  it('autoriza al grupo FINANCE_APPROVER y prioriza rol FINANCE_APPROVER si pertenece a ambos', () => {
    const result = extractResetActorIdentity({
      username: 'sub-finance-1',
      claims: { email: 'finanzas@docops-demo.local' },
      groups: ['OPERATOR', 'FINANCE_APPROVER'],
    });

    expect(result).toEqual({
      authorized: true,
      email: 'finanzas@docops-demo.local',
      username: 'sub-finance-1',
      role: 'FINANCE_APPROVER',
    });
  });

  it('usa username como fallback cuando claims.email no esta presente', () => {
    const result = extractResetActorIdentity({
      username: 'cognito-user-abc',
      groups: ['OPERATOR'],
    });

    expect(result).toEqual({
      authorized: true,
      email: 'cognito-user-abc',
      username: 'cognito-user-abc',
      role: 'OPERATOR',
    });
  });

  it('rechaza identidades sin grupo valido, sin username o no Cognito', () => {
    expect(extractResetActorIdentity(null).authorized).toBe(false);
    expect(extractResetActorIdentity('string-identity').authorized).toBe(false);
    expect(extractResetActorIdentity([]).authorized).toBe(false);
    expect(
      extractResetActorIdentity({
        username: 'user-1',
        groups: ['READ_ONLY'],
      }).authorized,
    ).toBe(false);
    expect(
      extractResetActorIdentity({
        username: '   ',
        groups: ['OPERATOR'],
      }).authorized,
    ).toBe(false);
    expect(
      extractResetActorIdentity({
        username: 'user-2',
      }).authorized,
    ).toBe(false);
  });

  it('expone exactamente los grupos permitidos esperados', () => {
    expect(ALLOWED_RESET_GROUPS).toEqual(['OPERATOR', 'FINANCE_APPROVER']);
  });
});

describe('chunkStrings', () => {
  it('divide un arreglo en lotes del tamano especificado', () => {
    expect(chunkStrings([], 3)).toEqual([]);
    expect(chunkStrings(['a', 'b', 'c', 'd', 'e'], 2)).toEqual([
      ['a', 'b'],
      ['c', 'd'],
      ['e'],
    ]);
  });

  it('usa S3_DELETE_BATCH_SIZE por defecto o ante tamanos invalidos', () => {
    expect(S3_DELETE_BATCH_SIZE).toBe(1000);
    const items = ['k1', 'k2', 'k3'];
    expect(chunkStrings(items, 0)).toEqual([['k1', 'k2', 'k3']]);
    expect(chunkStrings(items)).toEqual([['k1', 'k2', 'k3']]);
  });
});

describe('isManagedDocumentKey', () => {
  it('acepta unicamente llaves no vacias bajo documents/', () => {
    expect(S3_DOCUMENTS_PREFIX).toBe('documents/');
    expect(isManagedDocumentKey('documents/doc-1/factura.png')).toBe(true);
    expect(isManagedDocumentKey('documents/')).toBe(false);
    expect(isManagedDocumentKey('other/doc-1/factura.png')).toBe(false);
    expect(isManagedDocumentKey('')).toBe(false);
  });
});

describe('buildResetSummary', () => {
  it('normaliza conteos no negativos y conserva metadata del actor', () => {
    const summary = buildResetSummary({
      documentsDeleted: 3.9,
      findingsDeleted: -2,
      auditEventsDeleted: 4,
      copilotMessagesDeleted: Number.NaN,
      telemetryMetricsDeleted: 6,
      s3ObjectsDeleted: 3,
      resetByEmail: '  finanzas@docops-demo.local  ',
      resetAt: '2026-12-14T20:00:00.000Z',
    });

    expect(summary).toEqual({
      documentsDeleted: 3,
      findingsDeleted: 0,
      auditEventsDeleted: 4,
      copilotMessagesDeleted: 0,
      telemetryMetricsDeleted: 6,
      s3ObjectsDeleted: 3,
      resetByEmail: 'finanzas@docops-demo.local',
      resetAt: '2026-12-14T20:00:00.000Z',
    });
  });
});
