import {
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
  X,
} from 'lucide-react';
import type {
  QueuedUploadItem,
  UploadQueueItemStatus,
} from '../../hooks/useDocumentUploadQueue';
import { getDocumentTypeLabel } from '../../lib/formatters';
import type { DocOpsDocumentType } from '../../lib/types';
import { MAX_UPLOAD_BYTES } from '../../lib/uploadHelpers';

export interface UploadModalProps {
  readonly isOpen: boolean;
  readonly onClose: () => void;
  readonly queueItems: readonly QueuedUploadItem[];
  readonly hasClearableItems: boolean;
  readonly onEnqueueFiles: (fileList: FileList | null, documentType: DocOpsDocumentType) => void;
  readonly onClearCompleted: () => void;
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

function getQueueStatusLabel(status: UploadQueueItemStatus): string {
  switch (status) {
    case 'VALIDATING':
      return 'Validando';
    case 'REGISTERING':
      return 'Registrando';
    case 'UPLOADING':
      return 'Subiendo a S3';
    case 'SUBMITTED':
      return 'En pipeline';
    case 'ERROR':
      return 'Error';
  }
}

function getQueueStatusClass(status: UploadQueueItemStatus): string {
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

/**
 * Modal accesible para ingesta manual hacia Amazon S3 y registro previo en AWS AppSync.
 */
export function UploadModal({
  isOpen,
  onClose,
  queueItems,
  hasClearableItems,
  onEnqueueFiles,
  onClearCompleted,
}: UploadModalProps): ReactElement | null {
  const [shouldRender, setShouldRender] = useState(isOpen);
  const [isVisible, setIsVisible] = useState(false);
  const [documentType, setDocumentType] = useState<DocOpsDocumentType>('INVOICE');
  const [isDragging, setIsDragging] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusedRef = useRef<HTMLElement | null>(null);
  const dragDepthRef = useRef(0);

  useEffect(() => {
    if (isOpen) {
      setShouldRender(true);
      const frame = window.requestAnimationFrame(() => {
        setIsVisible(true);
      });
      return () => window.cancelAnimationFrame(frame);
    }

    setIsVisible(false);
    setIsDragging(false);
    dragDepthRef.current = 0;

    if (!shouldRender) {
      return undefined;
    }

    const timer = window.setTimeout(() => {
      setShouldRender(false);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [isOpen, shouldRender]);

  useEffect(() => {
    if (!isOpen) {
      const previous = previousFocusedRef.current;
      previousFocusedRef.current = null;
      if (previous && previous.isConnected) {
        previous.focus();
      }
      return;
    }

    const dom = window.document;
    previousFocusedRef.current =
      dom.activeElement instanceof HTMLElement ? dom.activeElement : null;
    const prevOverflow = dom.body.style.overflow;
    dom.body.style.overflow = 'hidden';

    const frame = window.requestAnimationFrame(() => {
      closeButtonRef.current?.focus();
    });

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };

    dom.addEventListener('keydown', handleKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      dom.body.style.overflow = prevOverflow;
      dom.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!shouldRender) {
    return null;
  }

  const handleDragEnter = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault();
    event.stopPropagation();
    dragDepthRef.current += 1;
    setIsDragging(true);
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = 'copy';
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault();
    event.stopPropagation();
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
    onEnqueueFiles(event.dataTransfer.files, documentType);
  };

  const handleFileInputChange = (event: ChangeEvent<HTMLInputElement>): void => {
    onEnqueueFiles(event.target.files, documentType);
    event.target.value = '';
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        aria-hidden="true"
        onClick={onClose}
        className={`modal-backdrop fixed inset-0 bg-canvas/80 ${
          isVisible ? 'opacity-100' : 'opacity-0'
        }`}
      />

      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="upload-modal-heading"
        data-state={isVisible ? 'open' : 'closed'}
        className="modal-sheet relative z-10 flex max-h-[88vh] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-border-strong bg-surface shadow-2xl shadow-black/50"
      >
        <header className="flex items-start justify-between gap-3 border-b border-border-subtle px-5 py-4">
          <div>
            <h2 id="upload-modal-heading" className="text-base font-semibold text-slate-50">
              Cargar documentos a Amazon S3
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Registra en AppSync y dispara EventBridge, Textract y Bedrock automáticamente.
            </p>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Cerrar ventana de carga"
            className="finops-press inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border-strong bg-surface-elevated text-slate-300 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {/* Tipo de documento */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-300">Clasificación inicial</span>

            <div
              role="radiogroup"
              aria-label="Tipo de documento"
              className="inline-flex items-center rounded-md border border-border-subtle bg-canvas p-0.5"
            >
              <button
                type="button"
                role="radio"
                aria-checked={documentType === 'INVOICE'}
                onClick={() => setDocumentType('INVOICE')}
                className={`finops-press inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium cursor-pointer ${
                  documentType === 'INVOICE'
                    ? 'bg-surface-elevated text-slate-50'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Receipt
                  className={`h-3.5 w-3.5 ${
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
                onClick={() => setDocumentType('CONTRACT')}
                className={`finops-press inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium cursor-pointer ${
                  documentType === 'CONTRACT'
                    ? 'bg-surface-elevated text-slate-50'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <FileText
                  className={`h-3.5 w-3.5 ${
                    documentType === 'CONTRACT' ? 'text-accent-indigo' : 'text-slate-400'
                  }`}
                  aria-hidden="true"
                />
                <span>Contrato</span>
              </button>
            </div>
          </div>

          {/* Zona Drag & Drop */}
          <div
            onDragEnter={handleDragEnter}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            className={`flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed px-5 py-8 text-center transition-colors ${
              isDragging
                ? 'border-accent-cyan bg-accent-cyan/10'
                : 'border-border-strong bg-canvas/70 hover:border-accent-cyan/50'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
              multiple
              onChange={handleFileInputChange}
              className="sr-only"
              aria-label="Seleccionar archivos PDF, PNG o JPG"
            />

            <UploadCloud
              className={`h-7 w-7 ${isDragging ? 'text-accent-cyan' : 'text-slate-300'}`}
              aria-hidden="true"
            />

            <div className="space-y-1">
              <p className="text-sm font-medium text-slate-100">
                {isDragging
                  ? 'Suelta los archivos para enviarlos al pipeline'
                  : 'Arrastra aquí tus facturas o contratos'}
              </p>
              <p className="text-xs text-slate-400">
                Formatos PDF, PNG o JPG · Máximo{' '}
                <span className="font-mono-nums text-slate-300">{MAX_MB_LABEL}</span> por archivo
              </p>
            </div>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="finops-press inline-flex items-center gap-1.5 rounded-md border border-accent-cyan/40 bg-accent-cyan/15 px-3.5 py-2 text-xs font-semibold text-sky-100 hover:bg-accent-cyan/25 cursor-pointer"
            >
              <UploadCloud className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Seleccionar archivos</span>
            </button>
          </div>

          {/* Cola de cargas activa */}
          {queueItems.length > 0 ? (
            <div className="space-y-2 border-t border-border-subtle pt-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-slate-300">
                  Cola de carga (<span className="font-mono-nums">{queueItems.length}</span>)
                </p>
                {hasClearableItems ? (
                  <button
                    type="button"
                    onClick={onClearCompleted}
                    className="finops-press inline-flex items-center gap-1.5 rounded-md border border-border-subtle bg-canvas px-2.5 py-1 text-xs font-medium text-slate-300 hover:border-border-strong hover:text-white cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" aria-hidden="true" />
                    <span>Limpiar finalizados</span>
                  </button>
                ) : null}
              </div>

              <ul className="max-h-56 divide-y divide-border-subtle overflow-y-auto rounded-lg border border-border-subtle bg-canvas/50">
                {queueItems.map((item) => {
                  const isBusy =
                    item.status === 'VALIDATING' ||
                    item.status === 'REGISTERING' ||
                    item.status === 'UPLOADING';

                  return (
                    <li key={item.queueId} className="px-3.5 py-2.5">
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-medium text-slate-100" title={item.fileName}>
                            {item.fileName}
                          </p>
                          <p className="mt-0.5 text-xs text-slate-400">
                            <span className="font-mono-nums">{formatReadableFileSize(item.fileSize)}</span>
                            <span aria-hidden="true"> · </span>
                            <span>{getDocumentTypeLabel(item.documentType)}</span>
                          </p>
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          <span className={getQueueStatusClass(item.status)}>
                            {isBusy ? (
                              <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                            ) : item.status === 'SUBMITTED' ? (
                              <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                            ) : (
                              <AlertCircle className="h-3 w-3" aria-hidden="true" />
                            )}
                            <span>{getQueueStatusLabel(item.status)}</span>
                          </span>

                          <span className="w-10 text-right font-mono-nums text-xs text-slate-300">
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
                        className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface-elevated"
                      >
                        <div
                          className={`h-full origin-left transition-transform duration-200 ${
                            item.status === 'ERROR'
                              ? 'bg-status-critical'
                              : item.status === 'SUBMITTED'
                                ? 'bg-status-ok'
                                : 'bg-accent-cyan'
                          }`}
                          style={{
                            transform: `scaleX(${Math.max(0, Math.min(100, item.progressPercent)) / 100})`,
                          }}
                        />
                      </div>

                      {item.errorMessage ? (
                        <p className="mt-1.5 text-xs text-rose-300">{item.errorMessage}</p>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}
        </div>

        <footer className="flex items-center justify-between gap-3 border-t border-border-subtle bg-canvas/40 px-5 py-3 text-xs text-slate-400">
          <span>Los archivos siguen procesándose en la bandeja aunque cierres esta ventana.</span>
          <button
            type="button"
            onClick={onClose}
            className="finops-press shrink-0 rounded-md border border-border-strong bg-surface-elevated px-3 py-1.5 text-xs font-medium text-slate-200 hover:text-white cursor-pointer"
          >
            Cerrar
          </button>
        </footer>
      </section>
    </div>
  );
}
