import { PublishCommand, SNSClient } from '@aws-sdk/client-sns';
import type { Schema } from '../../data/resource';
import { getAppSyncClient } from '../shared/appsyncClient';
import { DEFAULT_AWS_REGION, logStructured } from '../shared/runtimeConfig';
import {
  MAX_SNS_SUBJECT_CHARS,
  buildApprovalNotificationPayload,
  extractApproverIdentity,
  validateApprovalTransition,
  type ApprovalDecisionValue,
  type SnsNotificationPayload,
} from './approvalHelpers';

interface ApprovalDocumentRecord {
  readonly id: string;
  readonly title?: string | null;
  readonly fileName?: string | null;
  readonly status?: string | null;
  readonly vendorName?: string | null;
  readonly currency?: string | null;
  readonly totalAmount?: number | null;
}

interface GraphQLErrorItem {
  readonly message?: string;
  readonly errorType?: string;
}

const awsRegion = process.env.AWS_REGION?.trim() || DEFAULT_AWS_REGION;
const snsClient = new SNSClient({ region: awsRegion });

function assertNoGraphQLErrors(
  errors: readonly GraphQLErrorItem[] | undefined,
  operation: string,
): void {
  if (!errors || errors.length === 0) {
    return;
  }

  const details = errors
    .map((err) => err.message?.trim() || err.errorType?.trim() || 'Error GraphQL desconocido')
    .join('; ');
  throw new Error(`Error GraphQL en ${operation}: ${details}`);
}

function formatSnsError(error: unknown): {
  readonly errorName: string;
  readonly errorMessage: string;
} {
  if (error instanceof Error) {
    const errorName = error.name.trim() || 'Error';
    const errorMessage = error.message.trim() || errorName;
    return { errorName, errorMessage };
  }

  if (typeof error === 'string') {
    return {
      errorName: 'SnsPublishError',
      errorMessage: error.trim() || 'Error desconocido al publicar notificacion en SNS.',
    };
  }

  return {
    errorName: 'UnknownError',
    errorMessage: 'Error desconocido al publicar notificacion en SNS.',
  };
}

async function publishApprovalNotificationSafe(
  payload: SnsNotificationPayload,
  context: { readonly documentId: string; readonly decision: ApprovalDecisionValue },
): Promise<void> {
  const topicArn = process.env.ALERT_TOPIC_ARN?.trim();
  if (!topicArn) {
    logStructured('WARN', {
      function: 'approval-action',
      stage: 'SNS_NOTIFICATION_SKIPPED',
      reason: 'ALERT_TOPIC_ARN no configurado',
      documentId: context.documentId,
      decision: context.decision,
    });
    return;
  }

  try {
    const response = await snsClient.send(
      new PublishCommand({
        TopicArn: topicArn,
        Subject: payload.subject.slice(0, MAX_SNS_SUBJECT_CHARS),
        Message: payload.message,
      }),
    );

    logStructured('INFO', {
      function: 'approval-action',
      stage: 'SNS_NOTIFICATION_PUBLISHED',
      documentId: context.documentId,
      decision: context.decision,
      messageId: response.MessageId ?? '',
    });
  } catch (error: unknown) {
    const formatted = formatSnsError(error);
    logStructured('WARN', {
      function: 'approval-action',
      stage: 'SNS_NOTIFICATION_FAILED',
      documentId: context.documentId,
      decision: context.decision,
      errorName: formatted.errorName,
      errorMessage: formatted.errorMessage,
    });
  }
}

/**
 * Mutacion decideDocumentApproval con validacion RBAC de Cognito en servidor,
 * control de transiciones, persistencia en AppSync IAM y notificacion en Amazon SNS.
 */
export const handler: Schema['decideDocumentApproval']['functionHandler'] = async (event) => {
  const startedAt = Date.now();
  const identityResult = extractApproverIdentity(event.identity);

  if (!identityResult.authorized) {
    logStructured('WARN', {
      function: 'approval-action',
      stage: 'RBAC_DENIED',
      documentId: event.arguments.documentId,
      latencyMs: Math.max(0, Math.round(Date.now() - startedAt)),
    });
    throw new Error(
      'Acceso denegado: solo el grupo FINANCE_APPROVER puede aprobar o rechazar documentos.',
    );
  }

  const documentId =
    typeof event.arguments.documentId === 'string' ? event.arguments.documentId.trim() : '';
  if (!documentId) {
    throw new Error('El identificador del documento (documentId) es obligatorio.');
  }

  const rawDecision: unknown = event.arguments.decision;
  if (rawDecision !== 'APPROVED' && rawDecision !== 'REJECTED') {
    throw new Error('La decision de aprobacion debe ser APPROVED o REJECTED.');
  }
  const decision: ApprovalDecisionValue = rawDecision;

  const comment =
    typeof event.arguments.comment === 'string' ? event.arguments.comment.trim() : '';
  if (!comment) {
    throw new Error('El comentario de aprobacion o rechazo es obligatorio.');
  }

  const client = await getAppSyncClient();

  const getResult = await client.models.Document.get({ id: documentId });
  assertNoGraphQLErrors(getResult.errors, 'Document.get');
  const doc: ApprovalDocumentRecord | null = getResult.data;

  if (doc === null) {
    throw new Error(`No se encontro el documento ${documentId}.`);
  }

  const transition = validateApprovalTransition(doc.status, decision);
  if (!transition.allowed) {
    throw new Error(
      transition.reason ?? 'El estado actual del documento no permite esta decision.',
    );
  }

  const reviewedAt = new Date().toISOString();

  const updateResult = await client.models.Document.update({
    id: documentId,
    status: decision,
    reviewedByEmail: identityResult.email,
    reviewComment: comment,
    reviewedAt,
  });
  assertNoGraphQLErrors(updateResult.errors, 'Document.update');
  if (!updateResult.data) {
    throw new Error(`Document.update no devolvio datos para ${documentId}.`);
  }

  const auditEventResult = await client.models.AuditEvent.create({
    documentId,
    actorEmail: identityResult.email,
    actorRole: 'FINANCE_APPROVER',
    action: decision === 'APPROVED' ? 'DOCUMENT_APPROVED' : 'DOCUMENT_REJECTED',
    details: comment,
  });
  assertNoGraphQLErrors(auditEventResult.errors, 'AuditEvent.create');
  const auditEventId = auditEventResult.data?.id ?? null;

  const notificationPayload = buildApprovalNotificationPayload({
    documentId,
    title: doc.title?.trim() || doc.fileName?.trim() || documentId,
    fileName: doc.fileName?.trim() || documentId,
    vendorName: doc.vendorName ?? null,
    currency: doc.currency ?? null,
    totalAmount: doc.totalAmount ?? null,
    decision,
    reviewedByEmail: identityResult.email,
    reviewComment: comment,
    reviewedAt,
  });
  await publishApprovalNotificationSafe(notificationPayload, { documentId, decision });

  const latencyMs = Math.max(0, Math.round(Date.now() - startedAt));
  logStructured('INFO', {
    function: 'approval-action',
    stage: 'APPROVAL_DECISION_RECORDED',
    documentId,
    decision,
    reviewedByEmail: identityResult.email,
    auditEventId,
    latencyMs,
  });

  return {
    documentId,
    status: decision,
    reviewedByEmail: identityResult.email,
    reviewComment: comment,
    reviewedAt,
    auditEventId,
  };
};
