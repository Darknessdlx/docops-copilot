import {
  DeleteObjectsCommand,
  ListObjectsV2Command,
  S3Client,
} from '@aws-sdk/client-s3';
import type { Schema } from '../../data/resource';
import { getAppSyncClient } from '../shared/appsyncClient';
import { DEFAULT_AWS_REGION, logStructured } from '../shared/runtimeConfig';
import {
  S3_DELETE_BATCH_SIZE,
  S3_DOCUMENTS_PREFIX,
  buildResetSummary,
  chunkStrings,
  extractResetActorIdentity,
  isManagedDocumentKey,
} from './resetHelpers';

interface GraphQLErrorItem {
  readonly message?: string;
  readonly errorType?: string;
}

interface ModelIdRecord {
  readonly id: string;
}

interface ModelListResponse {
  readonly data: readonly ModelIdRecord[];
  readonly nextToken?: string | null;
  readonly errors?: readonly GraphQLErrorItem[];
}

interface ModelDeleteResponse {
  readonly data?: ModelIdRecord | null;
  readonly errors?: readonly GraphQLErrorItem[];
}

interface DeletableModelClient {
  readonly list: (options?: {
    readonly limit?: number;
    readonly nextToken?: string | null;
  }) => Promise<ModelListResponse>;
  readonly delete: (input: { readonly id: string }) => Promise<ModelDeleteResponse>;
}

const APPSYNC_LIST_LIMIT = 200;
const MAX_LIST_PAGES = 50;
const DELETE_CONCURRENCY = 10;
const MAX_S3_LIST_PAGES = 100;

const awsRegion = process.env.AWS_REGION?.trim() || DEFAULT_AWS_REGION;
const s3Client = new S3Client({ region: awsRegion });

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

function formatErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message.trim() || error.name;
  }
  if (typeof error === 'string') {
    return error.trim() || 'Error desconocido';
  }
  return 'Error desconocido';
}

async function deleteAllAppSyncModelRecords(
  modelName: string,
  modelClient: DeletableModelClient,
): Promise<number> {
  const collectedIds: string[] = [];
  let nextToken: string | null | undefined;

  for (let page = 0; page < MAX_LIST_PAGES; page += 1) {
    const response = await modelClient.list({
      limit: APPSYNC_LIST_LIMIT,
      ...(nextToken ? { nextToken } : {}),
    });
    assertNoGraphQLErrors(response.errors, `${modelName}.list`);

    for (const item of response.data) {
      if (typeof item.id === 'string' && item.id.trim().length > 0) {
        collectedIds.push(item.id);
      }
    }

    nextToken = response.nextToken;
    if (!nextToken) {
      break;
    }
  }

  if (collectedIds.length === 0) {
    return 0;
  }

  const uniqueIds = Array.from(new Set(collectedIds));
  const idBatches = chunkStrings(uniqueIds, DELETE_CONCURRENCY);
  let deletedCount = 0;

  for (const batch of idBatches) {
    const outcomes = await Promise.all(
      batch.map(async (id) => {
        try {
          const deleteResult = await modelClient.delete({ id });
          if (deleteResult.errors && deleteResult.errors.length > 0) {
            logStructured('WARN', {
              function: 'reset-workspace',
              stage: 'APPSYNC_DELETE_ITEM_WARNING',
              modelName,
              id,
              errors: deleteResult.errors.map((e) => e.message ?? e.errorType ?? 'GraphQLError'),
            });
            return 0;
          }
          return deleteResult.data ? 1 : 0;
        } catch (error: unknown) {
          logStructured('WARN', {
            function: 'reset-workspace',
            stage: 'APPSYNC_DELETE_ITEM_FAILED',
            modelName,
            id,
            errorMessage: formatErrorMessage(error),
          });
          return 0;
        }
      }),
    );

    for (const count of outcomes) {
      deletedCount += count;
    }
  }

  return deletedCount;
}

async function clearManagedS3Documents(): Promise<number> {
  const bucketName = process.env.DOCUMENTS_BUCKET_NAME?.trim();
  if (!bucketName) {
    logStructured('WARN', {
      function: 'reset-workspace',
      stage: 'S3_RESET_SKIPPED',
      reason: 'DOCUMENTS_BUCKET_NAME no configurado',
    });
    return 0;
  }

  const keys: string[] = [];
  let continuationToken: string | undefined;

  for (let page = 0; page < MAX_S3_LIST_PAGES; page += 1) {
    const listResponse = await s3Client.send(
      new ListObjectsV2Command({
        Bucket: bucketName,
        Prefix: S3_DOCUMENTS_PREFIX,
        ...(continuationToken ? { ContinuationToken: continuationToken } : {}),
      }),
    );

    for (const obj of listResponse.Contents ?? []) {
      if (obj.Key && isManagedDocumentKey(obj.Key)) {
        keys.push(obj.Key);
      }
    }

    if (!listResponse.IsTruncated || !listResponse.NextContinuationToken) {
      break;
    }
    continuationToken = listResponse.NextContinuationToken;
  }

  if (keys.length === 0) {
    return 0;
  }

  const batches = chunkStrings(keys, S3_DELETE_BATCH_SIZE);
  let deletedTotal = 0;

  for (const batch of batches) {
    const deleteResponse = await s3Client.send(
      new DeleteObjectsCommand({
        Bucket: bucketName,
        Delete: {
          Objects: batch.map((Key) => ({ Key })),
          Quiet: true,
        },
      }),
    );

    const errorCount = deleteResponse.Errors?.length ?? 0;
    if (errorCount > 0) {
      logStructured('WARN', {
        function: 'reset-workspace',
        stage: 'S3_DELETE_BATCH_PARTIAL_ERROR',
        bucketName,
        errorCount,
      });
    }

    deletedTotal += Math.max(0, batch.length - errorCount);
  }

  return deletedTotal;
}

/**
 * Mutacion resetDemoWorkspace: limpia los 5 modelos de AppSync/DynamoDB y los objetos bajo `documents/` en S3
 * para reiniciar el entorno de evaluacion desde cero sin afectar cuentas Cognito ni suscripciones SNS.
 */
export const handler: Schema['resetDemoWorkspace']['functionHandler'] = async (event) => {
  const startedAt = Date.now();
  const actor = extractResetActorIdentity(event.identity);

  if (!actor.authorized) {
    logStructured('WARN', {
      function: 'reset-workspace',
      stage: 'RBAC_DENIED',
      latencyMs: Math.max(0, Math.round(Date.now() - startedAt)),
    });
    throw new Error(
      'Acceso denegado: debes pertenecer al grupo OPERATOR o FINANCE_APPROVER para reiniciar el entorno.',
    );
  }

  const client = await getAppSyncClient();

  const auditFindingClient: DeletableModelClient = {
    list: (options) => client.models.AuditFinding.list(options),
    delete: (input) => client.models.AuditFinding.delete(input),
  };
  const auditEventClient: DeletableModelClient = {
    list: (options) => client.models.AuditEvent.list(options),
    delete: (input) => client.models.AuditEvent.delete(input),
  };
  const copilotMessageClient: DeletableModelClient = {
    list: (options) => client.models.CopilotMessage.list(options),
    delete: (input) => client.models.CopilotMessage.delete(input),
  };
  const telemetryMetricClient: DeletableModelClient = {
    list: (options) => client.models.TelemetryMetric.list(options),
    delete: (input) => client.models.TelemetryMetric.delete(input),
  };
  const documentClient: DeletableModelClient = {
    list: (options) => client.models.Document.list(options),
    delete: (input) => client.models.Document.delete(input),
  };

  const [
    findingsDeleted,
    auditEventsDeleted,
    copilotMessagesDeleted,
    telemetryMetricsDeleted,
  ] = await Promise.all([
    deleteAllAppSyncModelRecords('AuditFinding', auditFindingClient),
    deleteAllAppSyncModelRecords('AuditEvent', auditEventClient),
    deleteAllAppSyncModelRecords('CopilotMessage', copilotMessageClient),
    deleteAllAppSyncModelRecords('TelemetryMetric', telemetryMetricClient),
  ]);

  const documentsDeleted = await deleteAllAppSyncModelRecords('Document', documentClient);
  const s3ObjectsDeleted = await clearManagedS3Documents();

  const summary = buildResetSummary({
    documentsDeleted,
    findingsDeleted,
    auditEventsDeleted,
    copilotMessagesDeleted,
    telemetryMetricsDeleted,
    s3ObjectsDeleted,
    resetByEmail: actor.email,
  });

  const latencyMs = Math.max(0, Math.round(Date.now() - startedAt));
  logStructured('INFO', {
    function: 'reset-workspace',
    stage: 'WORKSPACE_RESET_COMPLETED',
    actorEmail: actor.email,
    actorRole: actor.role,
    ...summary,
    latencyMs,
  });

  return summary;
};
