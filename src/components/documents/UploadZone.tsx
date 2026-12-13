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
      className="finops-card flex h-full flex-col justify-between gap-4 p-5"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-accent-cyan/30 bg-accent-cyan/10 text-accent-cyan">
              <UploadCloud className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 id="upload-zone-heading" className="text-base font-semibold text-slate-50">
                Carga Real a Amazon S3
              </h2>
              <p className="mt-0.5 text-xs text-slate-400">
                Registra en AWS AppSync y dispara EventBridge, Textract y Amazon Bedrock.
              </p>
            </div>
          </div>

          <span className="badge-cyan">S3 + EventBridge</span>
        </div>

        <div className="space-y-2">
          <span className="block text-xs font-medium text-slate-300">
            Clasificación del documento a cargar
          </span>
          <div
            role="radiogroup"
            aria-label="Tipo de documento"
            className="grid grid-cols-1 gap-2 rounded-xl border border-border-subtle bg-canvas/90 p-1.5 sm:grid-cols-2"
          >
            <button
              type="button"
              role="radio"
              aria-checked={documentType === 'INVOICE'}
              disabled={disabled}
              onClick={() => setDocumentType('INVOICE')}
              className={`flex items-center gap-2.5 rounded-lg border px-3 py-2.5 text-left transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 ${
                documentType === 'INVOICE'
                  ? 'border-accent-cyan/45 bg-surface-elevated text-slate-50 shadow-sm'
                  : 'border-transparent text-slate-400 hover:bg-surface/60 hover:text-slate-200'
              }`}
            >
              <Receipt
                className={`h-4 w-4 shrink-0 ${
                  documentType === 'INVOICE' ? 'text-accent-cyan' : 'text-slate-500'
                }`}
                aria-hidden="true"
              />
              <span className="min-w-0">
                <span className="block text-xs font-semibold">Factura / Recibo</span>
                <span className="block truncate text-[11px] text-slate-400">
                  AnalyzeExpense + cruce vs. contrato
                </span>
              </span>
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={documentType === 'CONTRACT'}
              disabled={disabled}
              onClick={() => setDocumentType('CONTRACT')}
              className={`flex items-center gap-2.5 rounded-lg border px-3 py-2.5 text-left transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 ${
                documentType === 'CONTRACT'
                  ? 'border-accent-indigo/45 bg-surface-elevated text-slate-50 shadow-sm'
                  : 'border-transparent text-slate-400 hover:bg-surface/60 hover:text-slate-200'
              }`}
            >
              <FileText
                className={`h-4 w-4 shrink-0 ${
                  documentType === 'CONTRACT' ? 'text-accent-indigo' : 'text-slate-500'
                }`}
                aria-hidden="true"
              />
              <span className="min-w-0">
                <span className="block text-xs font-semibold">Contrato</span>
                <span className="block truncate text-[11px] text-slate-400">
                  DetectText + tope mensual y cláusulas
                </span>
              </span>
            </button>
          </div>
        </div>

        <div
          onDragEnter={handleDragEnter}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={`rounded-xl border-2 border-dashed px-4 py-6 text-center transition-colors ${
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

          <div className="mx-auto flex max-w-md flex-col items-center gap-2.5">
            <div
              className={`flex h-11 w-11 items-center justify-center rounded-full border ${
                isDragging
                  ? 'border-accent-cyan bg-accent-cyan/20 text-accent-cyan'
                  : 'border-border-strong bg-surface-elevated text-slate-300'
              }`}
            >
              <UploadCloud className="h-5 w-5" aria-hidden="true" />
            </div>

            <div className="space-y-1">
              <p className="text-sm font-medium text-slate-100">
                {isDragging
                  ? 'Suelta tus archivos aquí para iniciar la auditoría'
                  : 'Arrastra facturas o contratos aquí'}
              </p>
              <p className="text-xs text-slate-400">
                Formatos admitidos: <span className="font-mono text-slate-200">PDF, PNG o JPG</span>{' '}
                hasta <span className="font-mono tabular-nums text-slate-200">{MAX_MB_LABEL}</span>
              </p>
            </div>

            <button
              type="button"
              disabled={disabled}
              onClick={() => fileInputRef.current?.click()}
              className="mt-1 inline-flex items-center gap-2 rounded-lg border border-accent-cyan/40 bg-accent-cyan/15 px-4 py-2 text-xs font-semibold text-sky-100 transition-colors hover:bg-accent-cyan/25 cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
            >
              <UploadCloud className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Seleccionar archivos</span>
            </button>
          </div>
        </div>
      </div>

      {queueItems.length > 0 ? (
        <div className="space-y-2.5 border-t border-border-subtle pt-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Cola de carga ({queueItems.length})
            </p>
            {hasClearableItems ? (
              <button
                type="button"
                onClick={handleClearCompleted}
                className="inline-flex items-center gap-1.5 rounded-md border border-border-strong bg-surface-elevated px-2.5 py-1 text-[11px] font-medium text-slate-300 transition-colors hover:border-slate-500 hover:text-white cursor-pointer"
              >
                <Trash2 className="h-3 w-3" aria-hidden="true" />
                <span>Limpiar finalizados</span>
              </button>
            ) : null}
          </div>

          <ul className="max-h-56 space-y-2 overflow-y-auto pr-1">
            {queueItems.map((item) => {
              const isBusy =
                item.status === 'VALIDATING' ||
                item.status === 'REGISTERING' ||
                item.status === 'UPLOADING';

              return (
                <li
                  key={item.queueId}
                  className="rounded-lg border border-border-subtle bg-surface-elevated/80 p-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-slate-100" title={item.fileName}>
                        {item.fileName}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                        <span className="font-mono tabular-nums">
                          {formatReadableFileSize(item.fileSize)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{getDocumentTypeLabel(item.documentType)}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className={getQueueStatusBadgeClass(item.status)}>
                        {isBusy ? (
                          <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                        ) : item.status === 'SUBMITTED' ? (
                          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                        ) : (
                          <AlertCircle className="h-3 w-3" aria-hidden="true" />
                        )}
                        <span>{getQueueStatusLabel(item.status)}</span>
                      </span>

                      <span className="w-10 text-right font-mono text-[11px] font-medium tabular-nums text-slate-300">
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
                      className={`h-full transition-all duration-200 ${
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
