import { useCallback, useEffect, useRef, useState } from 'react';
import { createDocumentAndUpload } from '../lib/documentUpload';
import type { DocOpsDocumentType } from '../lib/types';
import { validateUploadFile } from '../lib/uploadHelpers';

export type UploadQueueItemStatus =
  | 'VALIDATING'
  | 'REGISTERING'
  | 'UPLOADING'
  | 'SUBMITTED'
  | 'ERROR';

export interface QueuedUploadItem {
  readonly queueId: string;
  readonly file: File;
  readonly fileName: string;
  readonly fileSize: number;
  readonly documentType: DocOpsDocumentType;
  readonly title?: string;
  readonly status: UploadQueueItemStatus;
  readonly progressPercent: number;
  readonly documentId?: string;
  readonly errorMessage?: string;
}

export interface UseDocumentUploadQueueResult {
  readonly queueItems: readonly QueuedUploadItem[];
  readonly activeUploadCount: number;
  readonly hasClearableItems: boolean;
  readonly enqueueFiles: (fileList: FileList | null, documentType: DocOpsDocumentType) => void;
  readonly enqueueGeneratedFile: (
    file: File,
    documentType: DocOpsDocumentType,
    title?: string,
  ) => void;
  readonly clearCompleted: () => void;
}

function extractQueueErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    const trimmed = error.message.trim();
    return trimmed.length > 0 ? trimmed : error.name;
  }
  if (typeof error === 'string') {
    const trimmed = error.trim();
    return trimmed.length > 0 ? trimmed : 'Error inesperado al cargar el documento.';
  }
  return 'No se pudo completar la carga del documento.';
}

/**
 * Cola secuencial de registro en AWS AppSync y carga real hacia Amazon S3.
 */
export function useDocumentUploadQueue(uploadedByEmail: string): UseDocumentUploadQueueResult {
  const [queueItems, setQueueItems] = useState<readonly QueuedUploadItem[]>([]);

  const pendingQueueRef = useRef<QueuedUploadItem[]>([]);
  const isWorkerRunningRef = useRef(false);
  const isMountedRef = useRef(true);
  const uploadedByEmailRef = useRef(uploadedByEmail);

  useEffect(() => {
    uploadedByEmailRef.current = uploadedByEmail;
  }, [uploadedByEmail]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const updateQueueItem = useCallback(
    (queueId: string, updater: (item: QueuedUploadItem) => QueuedUploadItem) => {
      if (!isMountedRef.current) {
        return;
      }
      setQueueItems((prev) =>
        prev.map((item) => (item.queueId === queueId ? updater(item) : item)),
      );
    },
    [],
  );

  const processQueue = useCallback(async (): Promise<void> => {
    if (isWorkerRunningRef.current) {
      return;
    }

    isWorkerRunningRef.current = true;

    try {
      while (pendingQueueRef.current.length > 0) {
        if (!isMountedRef.current) {
          break;
        }

        const current = pendingQueueRef.current.shift();
        if (!current) {
          continue;
        }

        const validation = validateUploadFile({
          name: current.fileName,
          size: current.fileSize,
          type: current.file.type,
        });

        if (!validation.ok) {
          updateQueueItem(current.queueId, (item) => ({
            ...item,
            status: 'ERROR',
            progressPercent: 0,
            errorMessage: validation.reason,
          }));
          continue;
        }

        try {
          const result = await createDocumentAndUpload({
            file: current.file,
            fileName: current.fileName,
            mimeTypeHint: validation.mimeType,
            documentType: current.documentType,
            ...(current.title ? { title: current.title } : {}),
            uploadedByEmail: uploadedByEmailRef.current,
            onProgress: (update) => {
              if (!isMountedRef.current) {
                return;
              }
              if (update.phase === 'REGISTERING') {
                updateQueueItem(current.queueId, (item) => ({
                  ...item,
                  status: 'REGISTERING',
                  progressPercent: Math.max(item.progressPercent, 8),
                }));
                return;
              }
              if (update.phase === 'UPLOADING') {
                updateQueueItem(current.queueId, (item) => ({
                  ...item,
                  status: 'UPLOADING',
                  progressPercent: Math.max(item.progressPercent, update.percent ?? 15),
                }));
                return;
              }
              updateQueueItem(current.queueId, (item) => ({
                ...item,
                status: 'SUBMITTED',
                progressPercent: 100,
              }));
            },
          });

          updateQueueItem(current.queueId, (item) => ({
            ...item,
            status: 'SUBMITTED',
            progressPercent: 100,
            documentId: result.documentId,
          }));
        } catch (error: unknown) {
          updateQueueItem(current.queueId, (item) => ({
            ...item,
            status: 'ERROR',
            progressPercent: 0,
            errorMessage: extractQueueErrorMessage(error),
          }));
        }
      }
    } finally {
      isWorkerRunningRef.current = false;
    }
  }, [updateQueueItem]);

  const enqueueFiles = useCallback(
    (fileList: FileList | null, documentType: DocOpsDocumentType) => {
      if (!fileList || fileList.length === 0) {
        return;
      }

      const incoming: QueuedUploadItem[] = [];
      for (const file of Array.from(fileList)) {
        incoming.push({
          queueId: globalThis.crypto.randomUUID(),
          file,
          fileName: file.name,
          fileSize: file.size,
          documentType,
          status: 'VALIDATING',
          progressPercent: 0,
        });
      }

      if (incoming.length === 0) {
        return;
      }

      for (const task of incoming) {
        pendingQueueRef.current.push(task);
      }

      setQueueItems((prev) => [...incoming, ...prev]);
      void processQueue();
    },
    [processQueue],
  );

  const enqueueGeneratedFile = useCallback(
    (file: File, documentType: DocOpsDocumentType, title?: string) => {
      const normalizedTitle = title?.trim();
      const task: QueuedUploadItem = {
        queueId: globalThis.crypto.randomUUID(),
        file,
        fileName: file.name,
        fileSize: file.size,
        documentType,
        ...(normalizedTitle ? { title: normalizedTitle } : {}),
        status: 'VALIDATING',
        progressPercent: 0,
      };

      pendingQueueRef.current.push(task);
      setQueueItems((prev) => [task, ...prev]);
      void processQueue();
    },
    [processQueue],
  );

  const clearCompleted = useCallback(() => {
    setQueueItems((prev) =>
      prev.filter((item) => item.status !== 'SUBMITTED' && item.status !== 'ERROR'),
    );
  }, []);

  const activeUploadCount = queueItems.filter(
    (item) =>
      item.status === 'VALIDATING' ||
      item.status === 'REGISTERING' ||
      item.status === 'UPLOADING',
  ).length;

  const hasClearableItems = queueItems.some(
    (item) => item.status === 'SUBMITTED' || item.status === 'ERROR',
  );

  return {
    queueItems,
    activeUploadCount,
    hasClearableItems,
    enqueueFiles,
    enqueueGeneratedFile,
    clearCompleted,
  };
}
