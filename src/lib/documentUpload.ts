import { uploadData } from 'aws-amplify/storage';
import { getDataClient } from './amplifyClient';
import type { DocOpsDocumentType } from './types';
import {
  buildDocumentS3Key,
  deriveDocumentTitle,
  sanitizeUploadFileName,
  validateUploadFile,
} from './uploadHelpers';

export interface UploadProgressUpdate {
  readonly phase: 'REGISTERING' | 'UPLOADING' | 'SUBMITTED';
  readonly percent?: number;
}

export interface CreateAndUploadInput {
  readonly file: Blob;
  readonly fileName: string;
  readonly mimeTypeHint?: string;
  readonly documentType: DocOpsDocumentType;
  readonly title?: string;
  readonly uploadedByEmail: string;
  readonly onProgress?: (update: UploadProgressUpdate) => void;
}

interface GraphQLErrorItem {
  readonly message?: string;
  readonly errorType?: string;
}

interface DocumentCreateInputPayload {
  readonly id: string;
  readonly title: string;
  readonly fileName: string;
  readonly s3Key: string;
  readonly mimeType: string;
  readonly documentType: DocOpsDocumentType;
  readonly status: 'UPLOADED';
  readonly currency: string;
  readonly cacheHit: boolean;
  readonly uploadedByEmail: string;
}

interface DocumentFailedUpdatePayload {
  readonly id: string;
  readonly status: 'FAILED';
  readonly summary: string;
}

interface DocumentWriteModel {
  create: (input: DocumentCreateInputPayload) => Promise<{
    readonly data: { readonly id: string } | null;
    readonly errors?: readonly GraphQLErrorItem[];
  }>;
  update: (input: DocumentFailedUpdatePayload) => Promise<{
    readonly data: { readonly id: string } | null;
    readonly errors?: readonly GraphQLErrorItem[];
  }>;
}

function formatGraphQLErrors(errors: readonly GraphQLErrorItem[]): string {
  const messages = errors
    .map((err) => err.message?.trim() || err.errorType?.trim() || 'Error GraphQL desconocido')
    .filter((msg) => msg.length > 0);
  return messages.length > 0 ? messages.join('; ') : 'Error desconocido en AWS AppSync';
}

function extractUnknownErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    const trimmed = error.message.trim();
    return trimmed.length > 0 ? trimmed : error.name;
  }
  if (typeof error === 'string') {
    const trimmed = error.trim();
    return trimmed.length > 0 ? trimmed : 'Error inesperado';
  }
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const rawMessage = error.message;
    if (typeof rawMessage === 'string' && rawMessage.trim().length > 0) {
      return rawMessage.trim();
    }
  }
  return 'Error inesperado al comunicarse con AWS';
}

/**
 * Valida el archivo, registra el documento en AppSync con estado inicial UPLOADED
 * y sube el binario real a Amazon S3 bajo `documents/{documentId}/{sanitizedFileName}`.
 */
export async function createDocumentAndUpload(
  input: CreateAndUploadInput,
): Promise<{ readonly documentId: string; readonly s3Key: string }> {
  const validation = validateUploadFile({
    name: input.fileName,
    size: input.file.size,
    type: input.mimeTypeHint ?? input.file.type,
  });

  if (!validation.ok) {
    throw new Error(validation.reason);
  }

  const documentId = globalThis.crypto.randomUUID();
  const sanitizedFileName = sanitizeUploadFileName(input.fileName);
  const s3Key = buildDocumentS3Key(documentId, sanitizedFileName);
  const resolvedTitle = input.title?.trim() || deriveDocumentTitle(input.fileName);
  const uploadedByEmail = input.uploadedByEmail.trim();

  input.onProgress?.({ phase: 'REGISTERING' });

  const client = getDataClient();
  const documentModel: DocumentWriteModel = client.models.Document;

  let createResult: Awaited<ReturnType<DocumentWriteModel['create']>>;
  try {
    createResult = await documentModel.create({
      id: documentId,
      title: resolvedTitle,
      fileName: sanitizedFileName,
      s3Key,
      mimeType: validation.mimeType,
      documentType: input.documentType,
      status: 'UPLOADED',
      currency: 'USD',
      cacheHit: false,
      uploadedByEmail,
    });
  } catch (createError: unknown) {
    const detail = extractUnknownErrorMessage(createError);
    throw new Error(`No se pudo registrar el documento en AWS AppSync: ${detail}`, {
      cause: createError,
    });
  }

  if (createResult.errors && createResult.errors.length > 0) {
    throw new Error(
      `No se pudo registrar el documento en AWS AppSync: ${formatGraphQLErrors(createResult.errors)}`,
    );
  }

  if (!createResult.data) {
    throw new Error('AWS AppSync no devolvió el registro creado para el documento.');
  }

  try {
    await uploadData({
      path: s3Key,
      data: input.file,
      options: {
        contentType: validation.mimeType,
        onProgress: (evt) => {
          const pct =
            evt.totalBytes && evt.totalBytes > 0
              ? Math.min(100, Math.round((evt.transferredBytes / evt.totalBytes) * 100))
              : undefined;
          input.onProgress?.({
            phase: 'UPLOADING',
            ...(pct !== undefined ? { percent: pct } : {}),
          });
        },
      },
    }).result;
  } catch (uploadError: unknown) {
    const detail = extractUnknownErrorMessage(uploadError);
    try {
      await documentModel.update({
        id: documentId,
        status: 'FAILED',
        summary: `Error en etapa UPLOADED: falló la subida de "${sanitizedFileName}" a Amazon S3 (${detail}).`,
      });
    } catch {
      // Best-effort: no ocultar el error original de carga hacia S3.
    }
    throw new Error(`No se pudo subir "${sanitizedFileName}" a Amazon S3: ${detail}`, {
      cause: uploadError,
    });
  }

  input.onProgress?.({ phase: 'SUBMITTED', percent: 100 });
  return { documentId, s3Key };
}
