import type {
  AppSyncIdentityCognito,
  AppSyncIdentityIAM,
  AppSyncIdentityLambda,
  AppSyncIdentityOIDC,
} from 'aws-lambda';
import { describe, expect, it } from 'vitest';
import {
  MAX_SNS_SUBJECT_CHARS,
  buildApprovalNotificationPayload,
  extractApproverIdentity,
  validateApprovalTransition,
} from '../../amplify/functions/approval-action/approvalHelpers';

function makeCognitoIdentity(
  overrides: Partial<AppSyncIdentityCognito> = {},
): AppSyncIdentityCognito {
  return {
    sub: 'sub-user-001',
    issuer: 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_example',
    username: 'usuario-demo',
    claims: { email: 'finanzas@pyme.local' },
    sourceIp: ['127.0.0.1'],
    defaultAuthStrategy: 'ALLOW',
    groups: ['FINANCE_APPROVER'],
    ...overrides,
  };
}

describe('extractApproverIdentity', () => {
  it('autoriza al grupo FINANCE_APPROVER y extrae el email desde claims.email', () => {
    const identity = makeCognitoIdentity({
      username: 'cognito-sub-999',
      claims: { email: '  director.finanzas@empresa.local  ' },
      groups: ['OPERATOR', 'FINANCE_APPROVER'],
    });

    expect(extractApproverIdentity(identity)).toEqual({
      authorized: true,
      email: 'director.finanzas@empresa.local',
      username: 'cognito-sub-999',
    });
  });

  it('usa username como fallback cuando claims.email falta, esta vacio o no es string', () => {
    const missingEmail = makeCognitoIdentity({
      username: '  aprobador-principal  ',
      claims: {},
    });
    expect(extractApproverIdentity(missingEmail)).toEqual({
      authorized: true,
      email: 'aprobador-principal',
      username: 'aprobador-principal',
    });

    const blankEmail = makeCognitoIdentity({
      username: 'finanzas-fallback',
      claims: { email: '   ' },
    });
    expect(extractApproverIdentity(blankEmail)).toEqual({
      authorized: true,
      email: 'finanzas-fallback',
      username: 'finanzas-fallback',
    });

    const nonStringEmail = makeCognitoIdentity({
      username: 'finanzas-num',
      claims: { email: 12345 },
    });
    expect(extractApproverIdentity(nonStringEmail)).toEqual({
      authorized: true,
      email: 'finanzas-num',
      username: 'finanzas-num',
    });
  });

  it('rechaza identidades del grupo OPERATOR o sin el grupo FINANCE_APPROVER', () => {
    const operatorIdentity = makeCognitoIdentity({
      username: 'operador-1',
      claims: { email: 'operador@empresa.local' },
      groups: ['OPERATOR'],
    });
    expect(extractApproverIdentity(operatorIdentity)).toEqual({
      authorized: false,
      email: 'operador@empresa.local',
      username: 'operador-1',
    });

    const nullGroups = makeCognitoIdentity({
      username: 'sin-grupos',
      claims: { email: 'singrupos@empresa.local' },
      groups: null,
    });
    expect(extractApproverIdentity(nullGroups)).toEqual({
      authorized: false,
      email: 'singrupos@empresa.local',
      username: 'sin-grupos',
    });

    const emptyGroups = makeCognitoIdentity({
      username: 'grupos-vacios',
      claims: {},
      groups: [],
    });
    expect(extractApproverIdentity(emptyGroups)).toEqual({
      authorized: false,
      email: 'grupos-vacios',
      username: 'grupos-vacios',
    });
  });

  it('rechaza identidades undefined, null o no Cognito (IAM, OIDC, Lambda)', () => {
    expect(extractApproverIdentity(undefined)).toEqual({
      authorized: false,
      email: '',
      username: '',
    });
    expect(extractApproverIdentity(null)).toEqual({
      authorized: false,
      email: '',
      username: '',
    });

    const iamIdentity: AppSyncIdentityIAM = {
      accountId: '123456789012',
      cognitoIdentityPoolId: '',
      cognitoIdentityId: '',
      sourceIp: ['127.0.0.1'],
      username: 'iam-role-session',
      userArn: 'arn:aws:iam::123456789012:role/demo',
      cognitoIdentityAuthType: 'authenticated',
      cognitoIdentityAuthProvider: '',
    };
    expect(extractApproverIdentity(iamIdentity)).toEqual({
      authorized: false,
      email: '',
      username: '',
    });

    const oidcIdentity: AppSyncIdentityOIDC = {
      claims: { email: 'oidc@empresa.local' },
      issuer: 'https://issuer.example.com',
      sub: 'oidc-sub-1',
    };
    expect(extractApproverIdentity(oidcIdentity)).toEqual({
      authorized: false,
      email: '',
      username: '',
    });

    const lambdaIdentity: AppSyncIdentityLambda = {
      resolverContext: { role: 'FINANCE_APPROVER' },
    };
    expect(extractApproverIdentity(lambdaIdentity)).toEqual({
      authorized: false,
      email: '',
      username: '',
    });
  });
});

describe('validateApprovalTransition', () => {
  it('permite APPROVED y REJECTED sobre PENDING_APPROVAL y FLAGGED_DUPLICATE', () => {
    expect(validateApprovalTransition('PENDING_APPROVAL', 'APPROVED')).toEqual({ allowed: true });
    expect(validateApprovalTransition('PENDING_APPROVAL', 'REJECTED')).toEqual({ allowed: true });
    expect(validateApprovalTransition('FLAGGED_DUPLICATE', 'APPROVED')).toEqual({ allowed: true });
    expect(validateApprovalTransition('FLAGGED_DUPLICATE', 'REJECTED')).toEqual({ allowed: true });
    expect(validateApprovalTransition(' pending_approval ', 'APPROVED')).toEqual({ allowed: true });
  });

  it('permite REJECTED sobre FAILED pero bloquea APPROVED sobre FAILED', () => {
    expect(validateApprovalTransition('FAILED', 'REJECTED')).toEqual({ allowed: true });

    const approvedFailed = validateApprovalTransition('FAILED', 'APPROVED');
    expect(approvedFailed.allowed).toBe(false);
    expect(approvedFailed.reason).toContain('FAILED');
    expect(approvedFailed.reason).toContain('rechazarlo');
  });

  it('bloquea decisiones sobre documentos en procesamiento', () => {
    const inFlightStatuses = ['UPLOADED', 'HASH_CHECKING', 'EXTRACTING_OCR', 'AUDITING_AI'] as const;

    for (const status of inFlightStatuses) {
      const approveResult = validateApprovalTransition(status, 'APPROVED');
      expect(approveResult.allowed).toBe(false);
      expect(approveResult.reason).toContain(status);

      const rejectResult = validateApprovalTransition(status, 'REJECTED');
      expect(rejectResult.allowed).toBe(false);
      expect(rejectResult.reason).toContain(status);
    }
  });

  it('bloquea decisiones sobre documentos ya finalizados (APPROVED o REJECTED)', () => {
    const finalizedStatuses = ['APPROVED', 'REJECTED'] as const;

    for (const status of finalizedStatuses) {
      const approveResult = validateApprovalTransition(status, 'APPROVED');
      expect(approveResult.allowed).toBe(false);
      expect(approveResult.reason).toContain(status);

      const rejectResult = validateApprovalTransition(status, 'REJECTED');
      expect(rejectResult.allowed).toBe(false);
      expect(rejectResult.reason).toContain(status);
    }
  });

  it('bloquea estados vacios, null, undefined o desconocidos', () => {
    for (const invalidStatus of [null, undefined, '', '   ', 'UNKNOWN_STATE']) {
      const result = validateApprovalTransition(invalidStatus, 'REJECTED');
      expect(result.allowed).toBe(false);
      expect(result.reason).toBeTruthy();
    }
  });
});

describe('buildApprovalNotificationPayload', () => {
  it('genera subject <= 100 caracteres sin emojis y mensaje completo para REJECTED', () => {
    const longTitle = `Factura CloudHosting LATAM ${'Sobrecobro_Extraordinario_'.repeat(6)}CH-2026-0891`;

    const payload = buildApprovalNotificationPayload({
      documentId: 'doc-inv-0891',
      title: `${longTitle}\nSegunda linea`,
      fileName: 'factura-cloudhosting-sobrecobro.png',
      vendorName: 'CloudHosting LATAM S.A.',
      currency: 'USD',
      totalAmount: 1550,
      decision: 'REJECTED',
      reviewedByEmail: 'finanzas@pyme.local',
      reviewComment: 'Rechazada por sobrecobro de +$350.00 USD respecto al contrato vigente.',
      reviewedAt: '2026-12-12T21:00:00.000Z',
    });

    expect(MAX_SNS_SUBJECT_CHARS).toBe(100);
    expect(payload.subject.startsWith('[DocOps] Documento RECHAZADO: ')).toBe(true);
    expect(payload.subject.length).toBeLessThanOrEqual(MAX_SNS_SUBJECT_CHARS);
    expect(payload.subject).not.toMatch(/[\r\n]/);
    expect(payload.subject).not.toMatch(/\p{Extended_Pictographic}/u);
    expect(payload.message).not.toMatch(/\p{Extended_Pictographic}/u);

    expect(payload.message).toContain('ID documento: doc-inv-0891');
    expect(payload.message).toContain('Archivo: factura-cloudhosting-sobrecobro.png');
    expect(payload.message).toContain('Proveedor: CloudHosting LATAM S.A.');
    expect(payload.message).toContain('Monto / Divisa: $1,550.00 USD');
    expect(payload.message).toContain('Decision: RECHAZADO');
    expect(payload.message).toContain('Revisado por: finanzas@pyme.local');
    expect(payload.message).toContain('Fecha de decision (ISO): 2026-12-12T21:00:00.000Z');
    expect(payload.message).toContain(
      'Comentario de revision: Rechazada por sobrecobro de +$350.00 USD respecto al contrato vigente.',
    );
  });

  it('genera payload APROBADO con formato multi-divisa y fallbacks seguros cuando faltan opcionales', () => {
    const approved = buildApprovalNotificationPayload({
      documentId: 'doc-ctr-001',
      title: 'Contrato CloudHosting LATAM',
      fileName: 'contrato-cloudhosting-latam.png',
      vendorName: 'CloudHosting LATAM S.A.',
      currency: 'MXN',
      totalAmount: 25000,
      decision: 'APPROVED',
      reviewedByEmail: 'cfo@pyme.local',
      reviewComment: 'Contrato validado dentro de presupuesto anual.',
      reviewedAt: '2026-12-12T21:15:30.000Z',
    });

    expect(approved.subject).toBe('[DocOps] Documento APROBADO: Contrato CloudHosting LATAM');
    expect(approved.subject.length).toBeLessThanOrEqual(MAX_SNS_SUBJECT_CHARS);
    expect(approved.message).toContain('Monto / Divisa: 25,000.00 MXN');
    expect(approved.message).toContain('Decision: APROBADO');

    const withMissingOptionals = buildApprovalNotificationPayload({
      documentId: 'doc-min-02',
      title: '   ',
      fileName: 'documento-respaldo.pdf',
      vendorName: null,
      currency: null,
      totalAmount: null,
      decision: 'APPROVED',
      reviewedByEmail: 'cfo@pyme.local',
      reviewComment: 'Aprobacion manual con metadatos parciales.',
      reviewedAt: '2026-12-12T21:20:00.000Z',
    });

    expect(withMissingOptionals.subject).toBe('[DocOps] Documento APROBADO: documento-respaldo.pdf');
    expect(withMissingOptionals.message).toContain('Titulo: documento-respaldo.pdf');
    expect(withMissingOptionals.message).toContain('Proveedor: Proveedor no identificado');
    expect(withMissingOptionals.message).toContain('Monto / Divisa: No especificado');
  });
});
