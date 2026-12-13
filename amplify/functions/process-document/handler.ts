import type { EventBridgeHandler } from 'aws-lambda';
import { logStructured, resolveBedrockModels } from '../shared/runtimeConfig';

/**
 * Detalle del evento Object Created emitido por Amazon S3 hacia Amazon EventBridge.
 */
export interface S3ObjectCreatedDetail {
  readonly bucket?: { readonly name?: string };
  readonly object?: { readonly key?: string; readonly size?: number; readonly etag?: string };
}

function decodeS3ObjectKey(rawKey: string | undefined): string {
  if (typeof rawKey !== 'string' || rawKey.length === 0) {
    return '';
  }

  try {
    return decodeURIComponent(rawKey.replace(/\+/g, ' '));
  } catch {
    return '';
  }
}

/**
 * Esqueleto inicial del pipeline de procesamiento documental disparado por EventBridge S3.
 */
export const handler: EventBridgeHandler<'Object Created', S3ObjectCreatedDetail, void> = async (event) => {
  const startedAt = Date.now();
  const rawKey = event.detail?.object?.key;
  const s3Key = decodeS3ObjectKey(rawKey);
  const segments = s3Key.split('/');
  const documentId = segments[1]?.trim() ?? '';
  const fileName = segments.slice(2).join('/').trim();

  if (!s3Key.startsWith('documents/') || segments.length < 3 || !documentId || !fileName) {
    logStructured('WARN', {
      function: 'process-document',
      stage: 'IGNORED_S3_KEY',
      s3Key: rawKey ?? '',
      latencyMs: Date.now() - startedAt,
    });
    return;
  }

  const bucketName = event.detail?.bucket?.name ?? '';
  const objectSizeBytes = event.detail?.object?.size ?? 0;
  const { fastModelId, reasoningModelId } = resolveBedrockModels(process.env);

  logStructured('INFO', {
    function: 'process-document',
    stage: 'SKELETON_EVENT_RECEIVED',
    documentId,
    fileName,
    bucketName,
    s3Key,
    objectSizeBytes,
    fastModelId,
    reasoningModelId,
    alertTopicConfigured: Boolean(process.env.ALERT_TOPIC_ARN?.trim()),
    latencyMs: Date.now() - startedAt,
  });
};
