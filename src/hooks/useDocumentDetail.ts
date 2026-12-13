import { useCallback, useEffect, useState } from 'react';
import { getUrl } from 'aws-amplify/storage';
import { getDataClient } from '../lib/amplifyClient';
import { sortAuditEventsChronologically, type AuditEventView } from '../lib/documentDetail';
import type { DocOpsDocument } from '../lib/types';

export type DocumentPreviewKind = 'image' | 'pdf' | 'unknown';

export interface DocumentDetailState {
  readonly previewUrl: string | null;
  readonly previewKind: DocumentPreviewKind;
  readonly previewError: string | null;
  readonly isPreviewLoading: boolean;
  readonly auditEvents: readonly AuditEventView[];
  readonly isEventsLoading: boolean;
  readonly eventsError: string | null;
  readonly reloadEvents: () => void;
  readonly reloadPreview: () => void;
}

interface GraphQLErrorItem {
  readonly message?: string;
  readonly errorType?: string;
}

interface RawAuditEventRecord {
  readonly id: string;
  readonly documentId?: string | null;
  readonly actorEmail?: string | null;
  readonly actorRole?: string | null;
  readonly action?: string | null;
  readonly details?: string | null;
  readonly createdAt?: string | null;
}

interface AuditEventListSource {
  list: (options: {
    readonly filter: { readonly documentId: { readonly eq: string } };
    readonly limit?: number;
    readonly nextToken?: string | null;
  }) => Promise<{
    readonly data: readonly RawAuditEventRecord[];
    readonly nextToken?: string | null;
    readonly errors?: readonly GraphQLErrorItem[];
  }>;
}

const PREVIEW_URL_TTL_SECONDS = 900;
const AUDIT_EVENT_PAGE_LIMIT = 100;
const MAX_AUDIT_EVENT_PAGES = 10;
const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif']);

function resolvePreviewKind(document: DocOpsDocument | null): DocumentPreviewKind {
  if (!document) {
    return 'unknown';
  }

  const mime = document.mimeType?.trim().toLowerCase() ?? '';
  if (mime.startsWith('image/')) {
    return 'image';
  }
  if (mime === 'application/pdf' || mime.endsWith('/pdf')) {
    return 'pdf';
  }

  const fileName = document.fileName?.trim() ?? '';
  const lastDotIndex = fileName.lastIndexOf('.');
  if (lastDotIndex >= 0 && lastDotIndex < fileName.length - 1) {
    const ext = fileName.slice(lastDotIndex + 1).toLowerCase();
    if (IMAGE_EXTENSIONS.has(ext)) {
      return 'image';
    }
    if (ext === 'pdf') {
      return 'pdf';
    }
  }

  return 'unknown';
}

function extractErrorDetails(error: unknown, depth = 0): string | null {
  if (depth > 3 || error === null || error === undefined) {
    return null;
  }
  if (typeof error === 'string') {
    const trimmed = error.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (error instanceof Error) {
    const trimmed = error.message.trim();
    return trimmed.length > 0 ? trimmed : error.name;
  }
  if (typeof error === 'object') {
    if ('message' in error && typeof error.message === 'string') {
      const trimmed = error.message.trim();
      if (trimmed.length > 0) {
        return trimmed;
      }
    }
    if ('error' in error) {
      const nested = extractErrorDetails(error.error, depth + 1);
      if (nested) {
        return nested;
      }
    }
  }
  return null;
}

function translateStoragePreviewError(error: unknown): string {
  const detail = extractErrorDetails(error);
  const normalized = detail?.toLowerCase() ?? '';

  if (
    normalized.includes('notfound') ||
    normalized.includes('not found') ||
    normalized.includes('nosuchkey') ||
    normalized.includes('404') ||
    normalized.includes('does not exist')
  ) {
    return 'El archivo aún no se encuentra disponible en Amazon S3 o fue eliminado.';
  }

  if (
    normalized.includes('accessdenied') ||
    normalized.includes('access denied') ||
    normalized.includes('forbidden') ||
    normalized.includes('403') ||
    normalized.includes('unauthorized') ||
    normalized.includes('credentials')
  ) {
    return 'Tu sesión no tiene permisos en Amazon S3 para generar la vista previa del archivo.';
  }

  if (
    normalized.includes('network') ||
    normalized.includes('failed to fetch') ||
    normalized.includes('timeout')
  ) {
    return 'Error de red al obtener la URL firmada desde Amazon S3. Intenta recargar.';
  }

  return detail
    ? `No se pudo generar la vista previa desde Amazon S3: ${detail}`
    : 'No se pudo generar la vista previa desde Amazon S3.';
}

function translateAuditEventsError(error: unknown): string {
  const detail = extractErrorDetails(error);
  const normalized = detail?.toLowerCase() ?? '';

  if (
    normalized.includes('unauthorized') ||
    normalized.includes('not authorized') ||
    normalized.includes('accessdenied')
  ) {
    return 'No cuentas con autorización en AppSync para consultar la bitácora del documento.';
  }

  if (
    normalized.includes('network') ||
    normalized.includes('failed to fetch') ||
    normalized.includes('timeout')
  ) {
    return 'Error de conexión al consultar AuditEvent en AWS AppSync. Reintenta en unos segundos.';
  }

  return detail
    ? `No se pudo cargar la bitácora cronológica: ${detail}`
    : 'No se pudo cargar la bitácora cronológica desde AWS AppSync.';
}

function assertNoGraphQLErrors(errors: readonly GraphQLErrorItem[] | undefined): void {
  if (!errors || errors.length === 0) {
    return;
  }

  const messages = errors
    .map((err) => err.message?.trim() || err.errorType?.trim() || 'Error GraphQL desconocido')
    .join('; ');
  throw new Error(messages);
}

/**
 * Carga la URL firmada de Amazon S3 y la bitácora cronológica de AuditEvent para el documento abierto en el drawer.
 */
export function useDocumentDetail(document: DocOpsDocument | null): DocumentDetailState {
  const documentId = document?.id ?? null;
  const s3Key = document?.s3Key ?? '';
  const documentStatus = document?.status ?? null;
  const documentUpdatedAt = document?.updatedAt ?? null;

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [previewReloadCounter, setPreviewReloadCounter] = useState(0);

  const [auditEvents, setAuditEvents] = useState<readonly AuditEventView[]>([]);
  const [isEventsLoading, setIsEventsLoading] = useState(false);
  const [eventsError, setEventsError] = useState<string | null>(null);
  const [reloadCounter, setReloadCounter] = useState(0);

  const previewKind = resolvePreviewKind(document);

  const reloadEvents = useCallback(() => {
    setReloadCounter((prev) => prev + 1);
  }, []);

  const reloadPreview = useCallback(() => {
    setPreviewReloadCounter((prev) => prev + 1);
  }, []);

  // Efecto 1: Resolución de URL firmada de S3 con protección contra respuestas obsoletas
  useEffect(() => {
    if (!documentId || !s3Key.trim()) {
      setPreviewUrl(null);
      setPreviewError(null);
      setIsPreviewLoading(false);
      return;
    }

    let active = true;
    setIsPreviewLoading(true);
    setPreviewError(null);
    setPreviewUrl(null);

    const loadSignedPreviewUrl = async (): Promise<void> => {
      try {
        const result = await getUrl({
          path: s3Key,
          options: {
            expiresIn: PREVIEW_URL_TTL_SECONDS,
            validateObjectExistence: true,
          },
        });

        if (!active) {
          return;
        }

        setPreviewUrl(result.url.toString());
        setPreviewError(null);
        setIsPreviewLoading(false);
      } catch (error: unknown) {
        if (!active) {
          return;
        }

        setPreviewUrl(null);
        setPreviewError(translateStoragePreviewError(error));
        setIsPreviewLoading(false);
      }
    };

    void loadSignedPreviewUrl();

    return () => {
      active = false;
    };
  }, [documentId, s3Key, previewReloadCounter]);

  // Efecto 2: Consulta paginada bajo demanda de AuditEvent en AppSync (sin suscripciones duplicadas)
  useEffect(() => {
    if (!documentId) {
      setAuditEvents([]);
      setEventsError(null);
      setIsEventsLoading(false);
      return;
    }

    let active = true;
    setIsEventsLoading(true);
    setEventsError(null);

    const loadAuditEvents = async (): Promise<void> => {
      try {
        const client = getDataClient();
        const auditEventModel: AuditEventListSource = client.models.AuditEvent;
        const collected: AuditEventView[] = [];
        let nextToken: string | null | undefined;

        for (let page = 0; page < MAX_AUDIT_EVENT_PAGES; page += 1) {
          const response = await auditEventModel.list({
            filter: { documentId: { eq: documentId } },
            limit: AUDIT_EVENT_PAGE_LIMIT,
            ...(nextToken ? { nextToken } : {}),
          });

          if (!active) {
            return;
          }

          assertNoGraphQLErrors(response.errors);

          for (const item of response.data) {
            collected.push({
              id: item.id,
              action: item.action?.trim() || 'EVENT',
              actorEmail: item.actorEmail?.trim() || 'system@docops.local',
              actorRole: item.actorRole?.trim() || 'SYSTEM_PIPELINE',
              details: item.details ?? null,
              createdAt: item.createdAt ?? '',
            });
          }

          nextToken = response.nextToken;
          if (!nextToken) {
            break;
          }
        }

        if (!active) {
          return;
        }

        setAuditEvents(sortAuditEventsChronologically(collected));
        setEventsError(null);
        setIsEventsLoading(false);
      } catch (error: unknown) {
        if (!active) {
          return;
        }

        setEventsError(translateAuditEventsError(error));
        setIsEventsLoading(false);
      }
    };

    void loadAuditEvents();

    return () => {
      active = false;
    };
  }, [documentId, documentStatus, documentUpdatedAt, reloadCounter]);

  return {
    previewUrl,
    previewKind,
    previewError,
    isPreviewLoading,
    auditEvents,
    isEventsLoading,
    eventsError,
    reloadEvents,
    reloadPreview,
  };
}
