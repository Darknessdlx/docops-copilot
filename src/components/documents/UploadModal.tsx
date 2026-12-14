import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type ReactElement,
} from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FilePlus2,
  FileText,
  Loader2,
  Receipt,
  RefreshCw,
  Sparkles,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import type {
  QueuedUploadItem,
  UploadQueueItemStatus,
} from '../../hooks/useDocumentUploadQueue';
import {
  BUILDER_PRESETS,
  buildBuilderDocumentTitle,
  buildBuilderFileName,
  buildDocumentRenderSpec,
  calculateSubtotalFromTotal,
  calculateTaxFromSubtotal,
  createBuilderFormFromPreset,
  generateDocumentReference,
  validateDocumentBuilderForm,
  type BuilderDocumentPresetId,
  type DocumentBuilderFormState,
} from '../../lib/documentBuilder';
import {
  renderDocumentSpecToCanvas,
  renderDocumentSpecToPngFile,
} from '../../lib/documentCanvasRenderer';
import { getDocumentTypeLabel } from '../../lib/formatters';
import type { DocOpsDocumentType } from '../../lib/types';
import { MAX_UPLOAD_BYTES } from '../../lib/uploadHelpers';

export interface UploadModalProps {
  readonly isOpen: boolean;
  readonly onClose: () => void;
  readonly queueItems: readonly QueuedUploadItem[];
  readonly hasClearableItems: boolean;
  readonly existingVendors?: readonly string[];
  readonly onEnqueueFiles: (fileList: FileList | null, documentType: DocOpsDocumentType) => void;
  readonly onEnqueueGeneratedFile?: (
    file: File,
    documentType: DocOpsDocumentType,
    title?: string,
  ) => void;
  readonly onClearCompleted: () => void;
}

type ModalMode = 'upload' | 'builder';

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

function parseNumericInput(raw: string): number {
  const parsed = Number.parseFloat(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

/**
 * Modal accesible para ingesta manual hacia Amazon S3 y creación interactiva de facturas/contratos PNG.
 */
export function UploadModal({
  isOpen,
  onClose,
  queueItems,
  hasClearableItems,
  existingVendors = [],
  onEnqueueFiles,
  onEnqueueGeneratedFile,
  onClearCompleted,
}: UploadModalProps): ReactElement | null {
  const [shouldRender, setShouldRender] = useState(isOpen);
  const [isVisible, setIsVisible] = useState(false);
  const [modalMode, setModalMode] = useState<ModalMode>('upload');
  const [documentType, setDocumentType] = useState<DocOpsDocumentType>('INVOICE');
  const [isDragging, setIsDragging] = useState(false);

  const [activePresetId, setActivePresetId] =
    useState<BuilderDocumentPresetId>('overcharge-invoice');
  const [builderForm, setBuilderForm] = useState<DocumentBuilderFormState>(() =>
    createBuilderFormFromPreset('overcharge-invoice'),
  );
  const [builderErrors, setBuilderErrors] = useState<readonly string[]>([]);
  const [builderActionError, setBuilderActionError] = useState<string | null>(null);
  const [builderFeedback, setBuilderFeedback] = useState<string | null>(null);
  const [isGeneratingPng, setIsGeneratingPng] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusedRef = useRef<HTMLElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragDepthRef = useRef(0);

  const renderSpec = useMemo(() => buildDocumentRenderSpec(builderForm), [builderForm]);
  const generatedFileName = useMemo(() => buildBuilderFileName(builderForm), [builderForm]);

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

  useEffect(() => {
    if (!shouldRender || modalMode !== 'builder') {
      return;
    }
    const canvas = previewCanvasRef.current;
    if (!canvas) {
      return;
    }
    renderDocumentSpecToCanvas(canvas, renderSpec);
  }, [shouldRender, modalMode, renderSpec]);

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

  const handleSelectPreset = (presetId: BuilderDocumentPresetId): void => {
    setActivePresetId(presetId);
    setBuilderForm(createBuilderFormFromPreset(presetId));
    setBuilderErrors([]);
    setBuilderActionError(null);
    setBuilderFeedback(null);
  };

  const handleBuilderTypeChange = (nextType: DocOpsDocumentType): void => {
    if (nextType === builderForm.documentType) {
      return;
    }
    setBuilderForm((prev) => ({
      ...prev,
      documentType: nextType,
      referenceNumber: generateDocumentReference(nextType),
    }));
    setBuilderErrors([]);
    setBuilderActionError(null);
    setBuilderFeedback(null);
  };

  const handleTotalAmountChange = (rawValue: string): void => {
    const nextTotal = parseNumericInput(rawValue);
    const { subtotal, taxAmount } = calculateSubtotalFromTotal(nextTotal);
    setBuilderForm((prev) => ({
      ...prev,
      totalAmount: nextTotal,
      subtotalAmount: subtotal,
      taxAmount,
    }));
    setBuilderErrors([]);
    setBuilderFeedback(null);
  };

  const handleSubtotalAmountChange = (rawValue: string): void => {
    const nextSubtotal = parseNumericInput(rawValue);
    const { taxAmount, totalAmount } = calculateTaxFromSubtotal(nextSubtotal);
    setBuilderForm((prev) => ({
      ...prev,
      subtotalAmount: nextSubtotal,
      taxAmount,
      totalAmount,
    }));
    setBuilderErrors([]);
    setBuilderFeedback(null);
  };

  const handleGenerateAndAudit = async (): Promise<void> => {
    if (isGeneratingPng) {
      return;
    }
    setBuilderActionError(null);
    setBuilderFeedback(null);

    const validation = validateDocumentBuilderForm(builderForm);
    if (!validation.ok) {
      setBuilderErrors(validation.errors);
      return;
    }

    setBuilderErrors([]);
    setIsGeneratingPng(true);
    try {
      const pngFile = await renderDocumentSpecToPngFile(renderSpec, generatedFileName);
      const docTitle = buildBuilderDocumentTitle(builderForm);

      if (onEnqueueGeneratedFile) {
        onEnqueueGeneratedFile(pngFile, builderForm.documentType, docTitle);
      } else {
        const dt = new DataTransfer();
        dt.items.add(pngFile);
        onEnqueueFiles(dt.files, builderForm.documentType);
      }

      setBuilderFeedback(
        `Documento "${generatedFileName}" enviado a Amazon S3 y AppSync. Generamos una nueva referencia por si deseas crear otro.`,
      );
      setBuilderForm((prev) => ({
        ...prev,
        referenceNumber: generateDocumentReference(prev.documentType),
      }));
    } catch (error: unknown) {
      setBuilderActionError(
        error instanceof Error ? error.message : 'No se pudo generar el documento PNG.',
      );
    } finally {
      setIsGeneratingPng(false);
    }
  };

  const handleDownloadPng = async (): Promise<void> => {
    if (isGeneratingPng) {
      return;
    }
    setBuilderActionError(null);
    setBuilderFeedback(null);

    const validation = validateDocumentBuilderForm(builderForm);
    if (!validation.ok) {
      setBuilderErrors(validation.errors);
      return;
    }

    setBuilderErrors([]);
    setIsGeneratingPng(true);
    try {
      const pngFile = await renderDocumentSpecToPngFile(renderSpec, generatedFileName);
      const objectUrl = URL.createObjectURL(pngFile);
      const anchor = window.document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = generatedFileName;
      window.document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
      setBuilderFeedback(
        `PNG "${generatedFileName}" descargado. Puedes subirlo nuevamente en "Subir archivo" para probar la deduplicación SHA-256.`,
      );
    } catch (error: unknown) {
      setBuilderActionError(
        error instanceof Error ? error.message : 'No se pudo descargar la imagen PNG.',
      );
    } finally {
      setIsGeneratingPng(false);
    }
  };

  const isBuilderMode = modalMode === 'builder';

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
        className={`modal-sheet relative z-10 flex max-h-[90vh] w-full flex-col overflow-hidden rounded-xl border border-border-strong bg-surface shadow-2xl shadow-black/50 transition-[max-width] duration-200 ${
          isBuilderMode ? 'max-w-4xl' : 'max-w-xl'
        }`}
      >
        <header className="flex items-start justify-between gap-3 border-b border-border-subtle px-5 py-4">
          <div>
            <h2 id="upload-modal-heading" className="text-base font-semibold text-slate-50">
              {isBuilderMode
                ? 'Crear factura o contrato de prueba (PNG real)'
                : 'Cargar documentos a Amazon S3'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              {isBuilderMode
                ? 'Genera una imagen nítida de alto contraste y envíala por EventBridge, Textract y Bedrock.'
                : 'Registra en AppSync y dispara EventBridge, Textract y Bedrock automáticamente.'}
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
          {/* Switcher de modo */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-3">
            <div
              role="tablist"
              aria-label="Modo de ingesta documental"
              className="inline-flex items-center rounded-lg border border-border-subtle bg-canvas p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={modalMode === 'upload'}
                onClick={() => setModalMode('upload')}
                className={`finops-press inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                  modalMode === 'upload'
                    ? 'bg-surface-elevated text-slate-50 shadow-sm'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <UploadCloud
                  className={`h-3.5 w-3.5 ${
                    modalMode === 'upload' ? 'text-accent-cyan' : 'text-slate-400'
                  }`}
                  aria-hidden="true"
                />
                <span>Subir archivo</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={modalMode === 'builder'}
                onClick={() => setModalMode('builder')}
                className={`finops-press inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                  modalMode === 'builder'
                    ? 'bg-surface-elevated text-slate-50 shadow-sm'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <FilePlus2
                  className={`h-3.5 w-3.5 ${
                    modalMode === 'builder' ? 'text-accent-indigo' : 'text-slate-400'
                  }`}
                  aria-hidden="true"
                />
                <span>Crear factura / contrato</span>
              </button>
            </div>

            {isBuilderMode ? (
              <span className="font-mono text-[11px] text-slate-400">
                Salida PNG · 1240×1650 px
              </span>
            ) : null}
          </div>

          {modalMode === 'upload' ? (
            <>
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
            </>
          ) : (
            <div className="space-y-4">
              {/* Presets en 1 clic */}
              <div>
                <p className="mb-2 flex items-center gap-1.5 text-xs font-medium text-slate-300">
                  <Sparkles className="h-3.5 w-3.5 text-accent-cyan" aria-hidden="true" />
                  <span>Plantillas rápidas para evaluar el pipeline real</span>
                </p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {BUILDER_PRESETS.map((preset) => {
                    const isSelected = activePresetId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => handleSelectPreset(preset.id)}
                        className={`finops-press rounded-lg border px-3 py-2 text-left cursor-pointer ${
                          isSelected
                            ? 'border-accent-cyan/50 bg-accent-cyan/10'
                            : 'border-border-subtle bg-canvas/60 hover:border-border-strong'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-100">
                            {preset.label}
                          </span>
                          <span className="rounded bg-surface-elevated px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                            {preset.shortBadge}
                          </span>
                        </div>
                        <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-slate-400">
                          {preset.description}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Formulario + Preview en vivo */}
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                <div className="space-y-3 lg:col-span-7">
                  {/* Tipo de documento */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-300">Tipo de documento</span>
                    <div
                      role="radiogroup"
                      aria-label="Tipo de documento a crear"
                      className="inline-flex items-center rounded-md border border-border-subtle bg-canvas p-0.5"
                    >
                      <button
                        type="button"
                        role="radio"
                        aria-checked={builderForm.documentType === 'INVOICE'}
                        onClick={() => handleBuilderTypeChange('INVOICE')}
                        className={`finops-press inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium cursor-pointer ${
                          builderForm.documentType === 'INVOICE'
                            ? 'bg-surface-elevated text-slate-50'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <Receipt className="h-3.5 w-3.5 text-accent-cyan" aria-hidden="true" />
                        <span>Factura</span>
                      </button>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={builderForm.documentType === 'CONTRACT'}
                        onClick={() => handleBuilderTypeChange('CONTRACT')}
                        className={`finops-press inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium cursor-pointer ${
                          builderForm.documentType === 'CONTRACT'
                            ? 'bg-surface-elevated text-slate-50'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <FileText className="h-3.5 w-3.5 text-accent-indigo" aria-hidden="true" />
                        <span>Contrato</span>
                      </button>
                    </div>
                  </div>

                  {/* Proveedor + chips de bandeja */}
                  <div className="space-y-1.5">
                    <label
                      htmlFor="builder-vendor-input"
                      className="block text-xs font-medium text-slate-300"
                    >
                      Proveedor
                    </label>
                    <input
                      id="builder-vendor-input"
                      type="text"
                      value={builderForm.vendorName}
                      onChange={(event) => {
                        const value = event.target.value;
                        setBuilderForm((prev) => ({ ...prev, vendorName: value }));
                        setBuilderErrors([]);
                        setBuilderFeedback(null);
                      }}
                      placeholder="Ej. CloudHosting LATAM S.A."
                      className="h-9 w-full rounded-md border border-border-strong bg-canvas px-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-accent-cyan"
                    />
                    {existingVendors.length > 0 ? (
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        <span className="text-[11px] text-slate-400">En bandeja:</span>
                        {existingVendors.map((vendor) => (
                          <button
                            key={vendor}
                            type="button"
                            onClick={() => {
                              setBuilderForm((prev) => ({ ...prev, vendorName: vendor }));
                              setBuilderErrors([]);
                              setBuilderFeedback(null);
                            }}
                            className="finops-press rounded border border-border-subtle bg-canvas px-2 py-0.5 text-[11px] text-slate-300 hover:border-accent-cyan/50 hover:text-white cursor-pointer"
                          >
                            {vendor}
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>

                  {/* Referencia y fechas */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div>
                      <label
                        htmlFor="builder-ref-input"
                        className="mb-1 block text-xs font-medium text-slate-300"
                      >
                        {builderForm.documentType === 'CONTRACT' ? 'No. Contrato' : 'No. Factura'}
                      </label>
                      <div className="flex gap-1">
                        <input
                          id="builder-ref-input"
                          type="text"
                          value={builderForm.referenceNumber}
                          onChange={(event) => {
                            const value = event.target.value;
                            setBuilderForm((prev) => ({ ...prev, referenceNumber: value }));
                            setBuilderErrors([]);
                            setBuilderFeedback(null);
                          }}
                          className="h-9 min-w-0 flex-1 rounded-md border border-border-strong bg-canvas px-2.5 font-mono text-xs text-slate-100"
                        />
                        <button
                          type="button"
                          title="Generar nueva referencia única"
                          aria-label="Generar nueva referencia única"
                          onClick={() => {
                            setBuilderForm((prev) => ({
                              ...prev,
                              referenceNumber: generateDocumentReference(prev.documentType),
                            }));
                            setBuilderFeedback(null);
                          }}
                          className="finops-press inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-border-strong bg-surface-elevated text-slate-300 hover:text-white cursor-pointer"
                        >
                          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="builder-issue-date"
                        className="mb-1 block text-xs font-medium text-slate-300"
                      >
                        {builderForm.documentType === 'CONTRACT' ? 'Inicio' : 'Emisión'}
                      </label>
                      <input
                        id="builder-issue-date"
                        type="date"
                        value={builderForm.issueDate}
                        onChange={(event) => {
                          const value = event.target.value;
                          setBuilderForm((prev) => ({ ...prev, issueDate: value }));
                          setBuilderErrors([]);
                        }}
                        className="h-9 w-full rounded-md border border-border-strong bg-canvas px-2.5 font-mono text-xs text-slate-100"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="builder-secondary-date"
                        className="mb-1 block text-xs font-medium text-slate-300"
                      >
                        {builderForm.documentType === 'CONTRACT' ? 'Renovación' : 'Vencimiento'}
                      </label>
                      <input
                        id="builder-secondary-date"
                        type="date"
                        value={builderForm.secondaryDate}
                        onChange={(event) => {
                          const value = event.target.value;
                          setBuilderForm((prev) => ({ ...prev, secondaryDate: value }));
                          setBuilderErrors([]);
                        }}
                        className="h-9 w-full rounded-md border border-border-strong bg-canvas px-2.5 font-mono text-xs text-slate-100"
                      />
                    </div>
                  </div>

                  {builderForm.documentType === 'INVOICE' ? (
                    <>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <div>
                          <label
                            htmlFor="builder-total-input"
                            className="mb-1 block text-xs font-medium text-slate-300"
                          >
                            Total USD
                          </label>
                          <input
                            id="builder-total-input"
                            type="number"
                            min="0.01"
                            step="0.01"
                            value={builderForm.totalAmount}
                            onChange={(event) => handleTotalAmountChange(event.target.value)}
                            className="h-9 w-full rounded-md border border-border-strong bg-canvas px-2.5 font-mono-nums text-xs text-slate-100"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor="builder-subtotal-input"
                            className="mb-1 block text-xs font-medium text-slate-300"
                          >
                            Subtotal USD
                          </label>
                          <input
                            id="builder-subtotal-input"
                            type="number"
                            min="0.01"
                            step="0.01"
                            value={builderForm.subtotalAmount}
                            onChange={(event) => handleSubtotalAmountChange(event.target.value)}
                            className="h-9 w-full rounded-md border border-border-strong bg-canvas px-2.5 font-mono-nums text-xs text-slate-100"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor="builder-tax-input"
                            className="mb-1 block text-xs font-medium text-slate-300"
                          >
                            IVA 16% USD
                          </label>
                          <input
                            id="builder-tax-input"
                            type="number"
                            min="0"
                            step="0.01"
                            value={builderForm.taxAmount}
                            onChange={(event) => {
                              const nextTax = parseNumericInput(event.target.value);
                              setBuilderForm((prev) => ({
                                ...prev,
                                taxAmount: nextTax,
                                totalAmount:
                                  Math.round((prev.subtotalAmount + nextTax + Number.EPSILON) * 100) /
                                  100,
                              }));
                            }}
                            className="h-9 w-full rounded-md border border-border-strong bg-canvas px-2.5 font-mono-nums text-xs text-slate-100"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                          <label
                            htmlFor="builder-concept-input"
                            className="mb-1 block text-xs font-medium text-slate-300"
                          >
                            Concepto principal
                          </label>
                          <input
                            id="builder-concept-input"
                            type="text"
                            value={builderForm.conceptDescription}
                            onChange={(event) => {
                              const value = event.target.value;
                              setBuilderForm((prev) => ({ ...prev, conceptDescription: value }));
                              setBuilderErrors([]);
                            }}
                            className="h-9 w-full rounded-md border border-border-strong bg-canvas px-3 text-xs text-slate-100"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor="builder-contract-ref-input"
                            className="mb-1 block text-xs font-medium text-slate-300"
                          >
                            Referencia contractual
                          </label>
                          <input
                            id="builder-contract-ref-input"
                            type="text"
                            value={builderForm.contractReference}
                            onChange={(event) => {
                              const value = event.target.value;
                              setBuilderForm((prev) => ({ ...prev, contractReference: value }));
                            }}
                            className="h-9 w-full rounded-md border border-border-strong bg-canvas px-3 font-mono text-xs text-slate-100"
                          />
                        </div>
                      </div>

                      <div>
                        <label
                          htmlFor="builder-notes-input"
                          className="mb-1 block text-xs font-medium text-slate-300"
                        >
                          Observaciones (opcional)
                        </label>
                        <input
                          id="builder-notes-input"
                          type="text"
                          value={builderForm.notes}
                          onChange={(event) => {
                            const value = event.target.value;
                            setBuilderForm((prev) => ({ ...prev, notes: value }));
                          }}
                          className="h-9 w-full rounded-md border border-border-strong bg-canvas px-3 text-xs text-slate-100"
                        />
                      </div>
                    </>
                  ) : (
                    <>
                      <div>
                        <label
                          htmlFor="builder-cap-input"
                          className="mb-1 block text-xs font-medium text-slate-300"
                        >
                          Tope mensual pactado (USD)
                        </label>
                        <input
                          id="builder-cap-input"
                          type="number"
                          min="1"
                          step="0.01"
                          value={builderForm.monthlyCapUsd}
                          onChange={(event) => {
                            const cap = parseNumericInput(event.target.value);
                            setBuilderForm((prev) => ({ ...prev, monthlyCapUsd: cap }));
                            setBuilderErrors([]);
                          }}
                          className="h-9 w-full rounded-md border border-border-strong bg-canvas px-3 font-mono-nums text-xs text-slate-100"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="builder-clause-input"
                          className="mb-1 block text-xs font-medium text-slate-300"
                        >
                          Cláusula contractual principal
                        </label>
                        <textarea
                          id="builder-clause-input"
                          rows={3}
                          value={builderForm.clauseText}
                          onChange={(event) => {
                            const value = event.target.value;
                            setBuilderForm((prev) => ({ ...prev, clauseText: value }));
                            setBuilderErrors([]);
                          }}
                          className="w-full rounded-md border border-border-strong bg-canvas px-3 py-2 text-xs text-slate-100"
                        />
                      </div>
                    </>
                  )}

                  {builderErrors.length > 0 ? (
                    <div
                      role="alert"
                      className="rounded-lg border border-status-critical/40 bg-status-critical/10 px-3 py-2 text-xs text-rose-200"
                    >
                      <ul className="list-disc space-y-0.5 pl-4">
                        {builderErrors.map((err) => (
                          <li key={err}>{err}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}

                  {builderActionError ? (
                    <div
                      role="alert"
                      className="rounded-lg border border-status-critical/40 bg-status-critical/10 px-3 py-2 text-xs text-rose-200"
                    >
                      {builderActionError}
                    </div>
                  ) : null}

                  {builderFeedback ? (
                    <div
                      role="status"
                      className="rounded-lg border border-status-ok/35 bg-status-ok/10 px-3 py-2 text-xs text-emerald-200"
                    >
                      {builderFeedback}
                    </div>
                  ) : null}

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={isGeneratingPng}
                      onClick={() => {
                        void handleGenerateAndAudit();
                      }}
                      className="finops-press inline-flex h-9 items-center gap-1.5 rounded-md bg-accent-indigo px-3.5 text-xs font-semibold text-white hover:bg-indigo-500 cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {isGeneratingPng ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <UploadCloud className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>Generar y auditar en AWS</span>
                    </button>

                    <button
                      type="button"
                      disabled={isGeneratingPng}
                      onClick={() => {
                        void handleDownloadPng();
                      }}
                      className="finops-press inline-flex h-9 items-center gap-1.5 rounded-md border border-border-strong bg-surface-elevated px-3 text-xs font-medium text-slate-200 hover:border-accent-cyan/45 hover:text-white cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <Download className="h-3.5 w-3.5 text-accent-cyan" aria-hidden="true" />
                      <span>Descargar PNG</span>
                    </button>
                  </div>
                </div>

                {/* Vista previa en vivo */}
                <div className="flex flex-col rounded-lg border border-border-subtle bg-canvas/70 p-3 lg:col-span-5">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-slate-300">
                      Vista previa OCR (Textract)
                    </span>
                    <span
                      title={generatedFileName}
                      className="max-w-[180px] truncate font-mono text-[10px] text-slate-400"
                    >
                      {generatedFileName}
                    </span>
                  </div>

                  <div className="mx-auto w-full max-w-[280px] overflow-hidden rounded border border-border-strong bg-white shadow-lg">
                    <canvas
                      ref={previewCanvasRef}
                      aria-label="Vista previa del documento PNG generado"
                      className="block aspect-[1240/1650] h-auto w-full"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Cola de cargas activa (compartida por ambos modos) */}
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

              <ul className="max-h-48 divide-y divide-border-subtle overflow-y-auto rounded-lg border border-border-subtle bg-canvas/50">
                {queueItems.map((item) => {
                  const isBusy =
                    item.status === 'VALIDATING' ||
                    item.status === 'REGISTERING' ||
                    item.status === 'UPLOADING';

                  return (
                    <li key={item.queueId} className="px-3.5 py-2.5">
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <p
                            className="truncate text-xs font-medium text-slate-100"
                            title={item.fileName}
                          >
                            {item.fileName}
                          </p>
                          <p className="mt-0.5 text-xs text-slate-400">
                            <span className="font-mono-nums">
                              {formatReadableFileSize(item.fileSize)}
                            </span>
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
