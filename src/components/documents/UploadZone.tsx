import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type ReactElement,
} from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileText,
  Loader2,
  Receipt,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { createDocumentAndUpload } from '../../lib/documentUpload';
import { getDocumentTypeLabel } from '../../lib/formatters';
import type { DocOpsDocumentType } from '../../lib/types';
import { MAX_UPLOAD_BYTES, validateUploadFile } from '../../lib/uploadHelpers';

export interface UploadZoneProps {
  readonly uploadedByEmail: string;
  readonly disabled?: boolean;
}

type QueueItemStatus = 'VALIDATING' | 'REGISTERING' | 'UPLOADING' | 'SUBMITTED' | 'ERROR';

interface QueuedUploadItem {
  readonly queueId: string;
  readonly file: File;
  readonly fileName: string;
  readonly fileSize: number;
  readonly documentType: DocOpsDocumentType;
  readonly status: QueueItemStatus;
  readonly progressPercent: number;
  readonly documentId?: string;
  readonly errorMessage?: string;
}

const MAX_MB_LABEL = `${(MAX_UPLOAD_BYTES / 1_000_000).toFixed(1)} MB`;

function formatReadableFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return '0 B';
  }
  if (bytes < 1_000) {
    return `${Math.round(bytes)} B`;
  }
  if (bytes < 1_000_000) {
    return `${(bytes / 1_000).toFixed(1)} KB`;
  }
  return `${(bytes / 1_000_000).toFixed(2)} MB`;
}

function getQueueStatusLabel(status: QueueItemStatus): string {
  switch (status) {
    case 'VALIDATING':
      return 'Validando';
    case 'REGISTERING':
      return 'Registrando en AppSync';
    case 'UPLOADING':
      return 'Subiendo a S3';
    case 'SUBMITTED':
      return 'Enviado al pipeline';
    case 'ERROR':
      return 'Error';
  }
}

function getQueueStatusBadgeClass(status: QueueItemStatus): string {
  switch (status) {
    case 'VALIDATING':
      return 'badge-neutral';
    case 'REGISTERING':
      return 'badge-indigo';
    case 'UPLOADING':
      return 'badge-cyan';
    case 'SUBMITTED':
      return 'badge-ok';
    case 'ERROR':
      return 'badge-critical';
  }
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
 * Zona interactiva de carga documental (Drag & Drop + selector múltiple) con registro previo
 * en AWS AppSync y subida directa a Amazon S3 en cola secuencial.
 */
export function UploadZone({ uploadedByEmail, disabled = false }: UploadZoneProps): ReactElement {
  const [documentType, setDocumentType] = useState<DocOpsDocumentType>('INVOICE');
  const [isDragging, setIsDragging] = useState(false);
  const [queueItems, setQueueItems] = useState<readonly QueuedUploadItem[]>([]);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef(0);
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
    (fileList: FileList | null) => {
      if (disabled || !fileList || fileList.length === 0) {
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
    [disabled, documentType, processQueue],
  );

  const handleDragEnter = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault();
    event.stopPropagation();
    if (disabled) {
      return;
    }
    dragDepthRef.current += 1;
    setIsDragging(true);
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault();
    event.stopPropagation();
    if (!disabled) {
      event.dataTransfer.dropEffect = 'copy';
    }
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault();
    event.stopPropagation();
    if (disabled) {
      return;
    }
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragging(false);
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault();
    event.stopPropagation();
    dragDepthRef.current = 0;
    setIsDragging(false);
    if (disabled) {
      return;
    }
    enqueueFiles(event.dataTransfer.files);
  };

  const handleFileInputChange = (event: ChangeEvent<HTMLInputElement>): void => {
    enqueueFiles(event.target.files);
    event.target.value = '';
  };

  const handleClearCompleted = (): void => {
    setQueueItems((prev) =>
      prev.filter((item) => item.status !== 'SUBMITTED' && item.status !== 'ERROR'),
    );
  };

  const hasClearableItems = queueItems.some(
    (item) => item.status === 'SUBMITTED' || item.status === 'ERROR',
  );

  return (
    <section
      aria-labelledby="upload-zone-heading"
      className="finops-card flex flex-col gap-3.5 p-4 sm:p-5"
    >
      {/* Cabecera compacta en una sola fila */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2">
          <UploadCloud className="h-4 w-4 shrink-0 text-accent-cyan" aria-hidden="true" />
          <h2 id="upload-zone-heading" className="text-sm font-semibold text-slate-50">
            Cargar Documento
          </h2>
        </div>

        <div
          role="radiogroup"
          aria-label="Tipo de documento"
          className="inline-flex items-center rounded-lg border border-border-subtle bg-canvas p-0.5"
        >
          <button
            type="button"
            role="radio"
            aria-checked={documentType === 'INVOICE'}
            disabled={disabled}
            onClick={() => setDocumentType('INVOICE')}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 ${
              documentType === 'INVOICE'
                ? 'border-accent-cyan/45 bg-surface-elevated text-slate-50'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Receipt
              className={`h-3.5 w-3.5 shrink-0 ${
                documentType === 'INVOICE' ? 'text-accent-cyan' : 'text-slate-400'
              }`}
              aria-hidden="true"
            />
            <span>Factura / Recibo</span>
          </button>

          <button
            type="button"
            role="radio"
            aria-checked={documentType === 'CONTRACT'}
            disabled={disabled}
            onClick={() => setDocumentType('CONTRACT')}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 ${
              documentType === 'CONTRACT'
                ? 'border-accent-indigo/45 bg-surface-elevated text-slate-50'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <FileText
              className={`h-3.5 w-3.5 shrink-0 ${
                documentType === 'CONTRACT' ? 'text-accent-indigo' : 'text-slate-400'
              }`}
              aria-hidden="true"
            />
            <span>Contrato</span>
          </button>
        </div>
      </div>

      {/* Dropzone horizontal delgado */}
      <div
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`flex flex-col gap-3 rounded-lg border border-dashed px-4 py-3.5 transition-colors sm:flex-row sm:items-center sm:justify-between ${
          disabled
            ? 'border-border-subtle bg-canvas/40 opacity-60'
            : isDragging
              ? 'border-accent-cyan bg-accent-cyan/10'
              : 'border-border-strong bg-canvas/70 hover:border-accent-cyan/50'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
          multiple
          disabled={disabled}
          onChange={handleFileInputChange}
          className="sr-only"
          aria-label="Seleccionar archivos PDF, PNG o JPG"
        />

        <div className="flex min-w-0 items-center gap-3">
          <span
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${
              isDragging
                ? 'border-accent-cyan/60 bg-accent-cyan/15 text-accent-cyan'
                : 'border-border-subtle bg-surface-elevated text-slate-300'
            }`}
          >
            <UploadCloud className="h-4 w-4" aria-hidden="true" />
          </span>

          <div className="min-w-0">
            <p className="text-sm font-medium text-slate-100">
              {isDragging ? 'Suelta aquí para auditar en AWS' : 'Arrastra PDF, PNG o JPG'}
            </p>
            <p className="text-xs text-slate-400">
              Máx. <span className="font-mono font-mono-nums tabular-nums text-slate-300">{MAX_MB_LABEL}</span> · Pipeline AWS automático
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={disabled}
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-accent-cyan/40 bg-accent-cyan/15 px-3.5 py-2 text-xs font-semibold text-sky-100 transition-colors hover:bg-accent-cyan/25 cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
        >
          <UploadCloud className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Seleccionar archivos</span>
        </button>
      </div>

      {/* Cola de cargas activa */}
      {queueItems.length > 0 ? (
        <div className="space-y-2 border-t border-border-subtle pt-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-slate-300">
              Cola de carga ({queueItems.length})
            </p>
            {hasClearableItems ? (
              <button
                type="button"
                onClick={handleClearCompleted}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-border-subtle bg-canvas px-2.5 py-1 text-[11px] font-medium text-slate-300 transition-colors hover:border-border-strong hover:text-white cursor-pointer"
              >
                <Trash2 className="h-3 w-3" aria-hidden="true" />
                <span>Limpiar finalizados</span>
              </button>
            ) : null}
          </div>

          <ul className="max-h-52 divide-y divide-border-subtle overflow-y-auto pr-1">
            {queueItems.map((item) => {
              const isBusy =
                item.status === 'VALIDATING' ||
                item.status === 'REGISTERING' ||
                item.status === 'UPLOADING';

              return (
                <li key={item.queueId} className="py-2.5 first:pt-1 last:pb-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-medium text-slate-100" title={item.fileName}>
                        {item.fileName}
                      </p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                        <span className="font-mono font-mono-nums tabular-nums">
                          {formatReadableFileSize(item.fileSize)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{getDocumentTypeLabel(item.documentType)}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className={getQueueStatusBadgeClass(item.status)}>
                        {isBusy ? (
                          <Loader2 className="h-3 w-3 motion-safe:animate-spin" aria-hidden="true" />
                        ) : item.status === 'SUBMITTED' ? (
                          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                        ) : (
                          <AlertCircle className="h-3 w-3" aria-hidden="true" />
                        )}
                        <span>{getQueueStatusLabel(item.status)}</span>
                      </span>

                      <span className="w-10 text-right font-mono font-mono-nums text-[11px] font-medium tabular-nums text-slate-300">
                        {item.progressPercent}%
                      </span>
                    </div>
                  </div>

                  <div
                    role="progressbar"
                    aria-label={`Progreso de ${item.fileName}`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={item.progressPercent}
                    className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-canvas"
                  >
                    <div
                      className={`h-full motion-safe:transition-all motion-safe:duration-200 ${
                        item.status === 'ERROR'
                          ? 'bg-status-critical'
                          : item.status === 'SUBMITTED'
                            ? 'bg-status-ok'
                            : 'bg-accent-cyan'
                      }`}
                      style={{ width: `${item.progressPercent}%` }}
                    />
                  </div>

                  {item.errorMessage ? (
                    <p className="mt-1.5 text-[11px] leading-snug text-rose-300">
                      {item.errorMessage}
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
