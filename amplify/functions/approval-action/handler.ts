import type { AppSyncIdentity, AppSyncIdentityCognito } from 'aws-lambda';
import type { Schema } from '../../data/resource';
import { logStructured } from '../shared/runtimeConfig';

function isCognitoIdentity(identity: AppSyncIdentity): identity is AppSyncIdentityCognito {
  return identity !== null && identity !== undefined && 'groups' in identity && 'username' in identity;
}

/**
 * Esqueleto inicial de la mutacion decideDocumentApproval con validacion RBAC de Cognito en servidor.
 */
export const handler: Schema['decideDocumentApproval']['functionHandler'] = async (event) => {
  const startedAt = Date.now();
  const isFinanceApprover =
    isCognitoIdentity(event.identity) && Boolean(event.identity.groups?.includes('FINANCE_APPROVER'));

  if (!isFinanceApprover) {
    logStructured('WARN', {
      function: 'approval-action',
      stage: 'RBAC_DENIED',
      documentId: event.arguments.documentId,
      latencyMs: Date.now() - startedAt,
    });
    throw new Error('Acceso denegado: solo el grupo FINANCE_APPROVER puede aprobar o rechazar documentos.');
  }

  const comment = event.arguments.comment.trim();
  if (!comment) {
    throw new Error('El comentario de aprobacion o rechazo es obligatorio.');
  }

  logStructured('INFO', {
    function: 'approval-action',
    stage: 'PENDING_BLOCK_2',
    documentId: event.arguments.documentId,
    decision: event.arguments.decision,
    actorRole: 'FINANCE_APPROVER',
    alertTopicConfigured: Boolean(process.env.ALERT_TOPIC_ARN?.trim()),
    latencyMs: Date.now() - startedAt,
  });

  throw new Error('PENDING_BLOCK_2: El flujo de aprobacion RBAC con AppSync y Amazon SNS se implementa en el Bloque 2.');
};
