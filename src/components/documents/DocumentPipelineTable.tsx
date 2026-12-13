import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type ReactElement,
} from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  Check,
  ChevronDown,
  ChevronRight,
  FileText,
  Loader2,
  Play,
  Search,
  SkipForward,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  formatAiCostUsd,
  formatCurrencyUsd,
  formatDateTimeEs,
  formatLatencyMs,
  getDocumentStatusLabel,
  getDocumentTypeLabel,
  getRiskLevelLabel,
} from '../../lib/formatters';
import {
  buildPipelineStepper,
  getRiskBadgeVariant,
  isDocumentProcessing,
  type PipelineFinalVariant,
  type PipelineStep,
  type PipelineStepState,
} from '../../lib/pipelineStages';
import {
  sortPipelineDocuments,
  summarizeDocumentOvercharge,
  type PipelineSortKey,
} from '../../lib/pipelineTableHelpers';
import type { DocOpsAuditFinding, DocOpsDocument } from '../../lib/types';

export interface DocumentPipelineTableProps {
  readonly documents: readonly DocOpsDocument[];
  readonly findings: readonly DocOpsAuditFinding[];
  readonly isLoading: boolean;
  readonly isSynced: boolean;
  readonly selectedDocumentId: string | null;
  readonly onSelectDocument: (documentId: string) => void;
  readonly onOpenUpload?: () => void;
  readonly onStartDemo?: () => void;
  readonly isDemoRunning?: boolean;
}

type PipelineFilterKey =
  | 'ALL'
  | 'PENDING'
  | 'PROCESSING'
  | 'DUPLICATES'
  | 'DECIDED'
  | 'FAILED';

interface FilterDefinition {
  readonly key: PipelineFilterKey;
  readonly label: string;
  readonly matches: (doc: DocOpsDocument) => boolean;
}

const FILTER_DEFINITIONS: readonly FilterDefinition[] = [
  { key: 'ALL', label: 'Todos', matches: () => true },
  {
    key: 'PENDING',
    label: 'Pendientes',
    matches: (doc) => doc.status === 'PENDING_APPROVAL',
  },
  {
    key: 'PROCESSING',
    label: 'En proceso',
    matches: (doc) => isDocumentProcessing(doc.status),
  },
  {
    key: 'DUPLICATES',
    label: 'Duplicados',
    matches: (doc) => doc.status === 'FLAGGED_DUPLICATE',
  },
  {
    key: 'DECIDED',
    label: 'Decididos',
    matches: (doc) => doc.status === 'APPROVED' || doc.status === 'REJECTED',
  },
  {
    key: 'FAILED',
    label: 'Errores',
    matches: (doc) => doc.status === 'FAILED',
  },
];

const SORT_OPTIONS: readonly { readonly key: PipelineSortKey; readonly label: string }[] = [
  { key: 'date', label: 'Más recientes' },
  { key: 'risk', label: 'Mayor riesgo' },
  { key: 'amount', label: 'Mayor monto' },
  { key: 'latency', label: 'Mayor latencia' },
];

const SKELETON_ROWS = ['row-1', 'row-2', 'row-3', 'row-4'] as const;

function getStepStateLabel(state: PipelineStepState): string {
  switch (state) {
    case 'complete':
      return 'Completado';
    case 'active':
      return 'En ejecución';
    case 'pending':
      return 'Pendiente';
    case 'skipped':
      return 'Omitido por caché SHA-256';
    case 'failed':
      return 'Con error';
  }
}

function getConnectorClass(nextState: PipelineStepState): string {
  switch (nextState) {
    case 'complete':
      return 'bg-status-ok/70';
    case 'active':
      return 'bg-accent-cyan/70';
    case 'failed':
      return 'bg-status-critical/70';
    case 'skipped':
      return 'bg-slate-700/70';
    case 'pending':
      return 'bg-border-strong';
  }
}

function renderStepDot(step: PipelineStep, finalVariant: PipelineFinalVariant): ReactElement {
  const tooltip = `${step.label}: ${getStepStateLabel(step.state)}`;

  if (step.state === 'complete') {
    const isFinalCritical = step.key === 'FINAL' && finalVariant === 'critical';
    const isFinalWarn = step.key === 'FINAL' && finalVariant === 'warn';
    const dotColor = isFinalCritical
      ? 'border-status-critical/70 bg-status-critical text-white'
      : isFinalWarn
        ? 'border-status-warn/70 bg-status-warn text-canvas'
        : 'border-status-ok/70 bg-status-ok text-canvas';

    return (
      <span
        title={tooltip}
        aria-label={tooltip}
        className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${dotColor}`}
      >
        <Check className="h-2.5 w-2.5 stroke-[2.75]" aria-hidden="true" />
      </span>
    );
  }

  if (step.state === 'active') {
    return (
      <span
        title={tooltip}
        aria-label={tooltip}
        className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-accent-cyan/60 bg-accent-cyan/15"
      >
        <span className="pipeline-dot-active h-2 w-2 rounded-full bg-accent-cyan" />
      </span>
    );
  }

  if (step.state === 'skipped') {
    return (
      <span
        title={tooltip}
        aria-label={tooltip}
        className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-dashed border-slate-600 bg-surface-elevated text-slate-400"
      >
        <SkipForward className="h-2.5 w-2.5" aria-hidden="true" />
      </span>
    );
  }

  if (step.state === 'failed') {
    return (
      <span
        title={tooltip}
        aria-label={tooltip}
        className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-status-critical/70 bg-status-critical text-white"
      >
        <X className="h-2.5 w-2.5 stroke-[2.75]" aria-hidden="true" />
      </span>
    );
  }

  return (
    <span
      title={tooltip}
      aria-label={tooltip}
      className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-border-strong bg-canvas"
    >
      <span className="h-1.5 w-1.5 rounded-full bg-slate-500" />
    </span>
  );
}

function getRiskDotColor(variant: PipelineFinalVariant): string {
  switch (variant) {
    case 'critical':
      return 'bg-status-critical';
    case 'warn':
      return 'bg-status-warn';
    case 'ok':
      return 'bg-status-ok';
    case 'neutral':
      return 'bg-slate-400';
  }
}

function getRiskTextColor(variant: PipelineFinalVariant): string {
  switch (variant) {
    case 'critical':
      return 'text-rose-300';
    case 'warn':
      return 'text-amber-300';
    case 'ok':
      return 'text-emerald-300';
    case 'neutral':
      return 'text-slate-300';
  }
}

function getStatusTextMeta(
  status: DocOpsDocument['status'],
  isProcessing: boolean,
  activeStepLabel: string | null,
  statusLabel: string,
): { readonly label: string; readonly colorClass: string } {
  if (isProcessing) {
    return {
      label: activeStepLabel ?? statusLabel,
      colorClass: 'text-accent-cyan',
    };
  }

  switch (status) {
    case 'PENDING_APPROVAL':
      return { label: 'Pendiente de aprobación', colorClass: 'text-amber-300' };
    case 'FLAGGED_DUPLICATE':
      return { label: 'Duplicado SHA-256', colorClass: 'text-rose-300' };
    case 'APPROVED':
      return { label: 'Aprobado', colorClass: 'text-emerald-300' };
    case 'REJECTED':
      return { label: 'Rechazado', colorClass: 'text-rose-300' };
    case 'FAILED':
      return { label: 'Error de procesamiento', colorClass: 'text-rose-300' };
    default:
      return { label: statusLabel, colorClass: 'text-slate-300' };
  }
}

function matchesSearchQuery(doc: DocOpsDocument, normalizedQuery: string): boolean {
  if (!normalizedQuery) {
    return true;
  }

  const searchableParts = [
    doc.title,
    doc.fileName,
    doc.vendorName ?? '',
    doc.vendorNormalized ?? '',
    doc.invoiceNumber ?? '',
  ];

  return searchableParts.some((part) => part.toLowerCase().includes(normalizedQuery));
}

/**
 * Bandeja de auditoría en tiempo real (Audit-First) con filtros por estado, búsqueda,
 * menú de ordenamiento oscuro, señal de sobrecobro directa y vista responsiva sin recorte horizontal.
 */
export function DocumentPipelineTable({
  documents,
  findings,
  isLoading,
  selectedDocumentId,
  onSelectDocument,
  onOpenUpload,
  onStartDemo,
  isDemoRunning = false,
}: DocumentPipelineTableProps): ReactElement {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<PipelineFilterKey>('ALL');
  const [sortKey, setSortKey] = useState<PipelineSortKey>('date');
  const [isSortMenuOpen, setIsSortMenuOpen] = useState(false);

  const sortMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isSortMenuOpen) {
      return;
    }

    const dom = window.document;
    const handlePointerDown = (event: globalThis.MouseEvent): void => {
      if (
        sortMenuRef.current &&
        event.target instanceof Node &&
        !sortMenuRef.current.contains(event.target)
      ) {
        setIsSortMenuOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        setIsSortMenuOpen(false);
      }
    };

    dom.addEventListener('mousedown', handlePointerDown);
    dom.addEventListener('keydown', handleKeyDown);
    return () => {
      dom.removeEventListener('mousedown', handlePointerDown);
      dom.removeEventListener('keydown', handleKeyDown);
    };
  }, [isSortMenuOpen]);

  const findingsByDocumentId = useMemo(() => {
    const grouped = new Map<string, DocOpsAuditFinding[]>();
    for (const finding of findings) {
      const existing = grouped.get(finding.documentId);
      if (existing) {
        existing.push(finding);
      } else {
        grouped.set(finding.documentId, [finding]);
      }
    }
    return grouped;
  }, [findings]);

  const filterCounts = useMemo(() => {
    const counts: Record<PipelineFilterKey, number> = {
      ALL: documents.length,
      PENDING: 0,
      PROCESSING: 0,
      DUPLICATES: 0,
      DECIDED: 0,
      FAILED: 0,
    };

    for (const doc of documents) {
      if (doc.status === 'PENDING_APPROVAL') {
        counts.PENDING += 1;
      }
      if (isDocumentProcessing(doc.status)) {
        counts.PROCESSING += 1;
      }
      if (doc.status === 'FLAGGED_DUPLICATE') {
        counts.DUPLICATES += 1;
      }
      if (doc.status === 'APPROVED' || doc.status === 'REJECTED') {
        counts.DECIDED += 1;
      }
      if (doc.status === 'FAILED') {
        counts.FAILED += 1;
      }
    }

    return counts;
  }, [documents]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const displayedDocuments = useMemo(() => {
    const activeDefinition =
      FILTER_DEFINITIONS.find((definition) => definition.key === activeFilter) ??
      FILTER_DEFINITIONS[0];

    const filtered = documents.filter((doc) => {
      if (activeDefinition && !activeDefinition.matches(doc)) {
        return false;
      }
      return matchesSearchQuery(doc, normalizedQuery);
    });

    return sortPipelineDocuments(filtered, sortKey, 'desc');
  }, [documents, activeFilter, normalizedQuery, sortKey]);

  const hasActiveFilters = normalizedQuery.length > 0 || activeFilter !== 'ALL';
  const activeSortLabel =
    SORT_OPTIONS.find((opt) => opt.key === sortKey)?.label ?? 'Más recientes';

  const handleRowClick = (event: MouseEvent<HTMLTableRowElement>, documentId: string): void => {
    const target = event.target;
    if (target instanceof HTMLElement && target.closest('button, a, input, select, textarea')) {
      return;
    }
    onSelectDocument(documentId);
  };

  const resetFilters = (): void => {
    setSearchQuery('');
    setActiveFilter('ALL');
  };

  return (
    <section aria-labelledby="pipeline-table-heading" className="finops-strip">
      {/* Barra de título y herramientas */}
      <div className="space-y-3 border-b border-border-subtle px-4 py-3.5 sm:px-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-baseline gap-2.5">
            <h2
              id="pipeline-table-heading"
              className="text-sm font-semibold text-slate-50 sm:text-base"
            >
              Bandeja de auditoría
            </h2>
            <span className="font-mono-nums text-xs text-slate-400">
              {displayedDocuments.length === documents.length
                ? `${documents.length} ${documents.length === 1 ? 'documento' : 'documentos'}`
                : `${displayedDocuments.length} de ${documents.length}`}
            </span>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative w-full sm:w-64 lg:w-72">
              <label htmlFor="pipeline-search-input" className="sr-only">
                Buscar por título, archivo, proveedor o factura
              </label>
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                id="pipeline-search-input"
                type="search"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Buscar proveedor, folio o archivo..."
                className="h-9 w-full rounded-md border border-border-strong bg-canvas pl-9 pr-8 text-xs text-slate-100 placeholder:text-slate-400 focus:border-accent-cyan focus:outline-none sm:text-sm"
              />
              {searchQuery.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Limpiar búsqueda"
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-100 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              ) : null}
            </div>

            {/* Menú oscuro de ordenamiento alineado al centro */}
            <div ref={sortMenuRef} className="relative shrink-0">
              <button
                type="button"
                aria-haspopup="listbox"
                aria-expanded={isSortMenuOpen}
                aria-label={`Ordenar documentos: ${activeSortLabel}`}
                onClick={() => setIsSortMenuOpen((prev) => !prev)}
                className="finops-press flex h-9 w-full items-center justify-between gap-2 rounded-md border border-border-strong bg-canvas px-3 text-xs font-medium text-slate-200 hover:border-slate-500 hover:text-white sm:w-auto cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5">
                  <ArrowUpDown className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                  <span>{activeSortLabel}</span>
                </span>
                <ChevronDown
                  className={`h-3.5 w-3.5 text-slate-400 transition-transform duration-150 ${
                    isSortMenuOpen ? 'rotate-180' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>

              {isSortMenuOpen ? (
                <ul
                  role="listbox"
                  aria-label="Opciones de ordenamiento"
                  className="absolute right-0 z-20 mt-1.5 w-44 origin-top-right overflow-hidden rounded-lg border border-border-strong bg-surface-elevated py-1 shadow-xl shadow-black/50"
                >
                  {SORT_OPTIONS.map((option) => {
                    const isSelected = option.key === sortKey;
                    return (
                      <li key={option.key}>
                        <button
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          onClick={() => {
                            setSortKey(option.key);
                            setIsSortMenuOpen(false);
                          }}
                          className={`flex w-full items-center justify-between px-3 py-2 text-left text-xs cursor-pointer ${
                            isSelected
                              ? 'bg-canvas/70 font-semibold text-accent-cyan'
                              : 'text-slate-200 hover:bg-canvas/45 hover:text-white'
                          }`}
                        >
                          <span>{option.label}</span>
                          {isSelected ? (
                            <Check className="h-3.5 w-3.5 text-accent-cyan" aria-hidden="true" />
                          ) : null}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </div>
          </div>
        </div>

        {/* Tira de filtros por estado */}
        <div
          role="group"
          aria-label="Filtrar documentos por estado"
          className="no-scrollbar flex items-center gap-1 overflow-x-auto"
        >
          {FILTER_DEFINITIONS.map((filterItem) => {
            const isActive = activeFilter === filterItem.key;
            const count = filterCounts[filterItem.key];

            return (
              <button
                key={filterItem.key}
                type="button"
                aria-pressed={isActive}
                onClick={() => setActiveFilter(filterItem.key)}
                className={`finops-press inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 py-1 text-xs font-medium cursor-pointer ${
                  isActive
                    ? 'border-border-strong bg-surface-elevated text-slate-50'
                    : 'border-transparent text-slate-400 hover:bg-canvas/60 hover:text-slate-200'
                }`}
              >
                <span>{filterItem.label}</span>
                <span
                  className={`font-mono-nums text-xs ${
                    isActive ? 'text-accent-cyan' : 'text-slate-400'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Estados de carga, vacío o tabla */}
      {isLoading && documents.length === 0 ? (
        <div className="divide-y divide-border-subtle px-5 py-4" aria-busy="true">
          {SKELETON_ROWS.map((key) => (
            <div
              key={key}
              className="flex flex-col gap-3 py-3.5 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="space-y-2">
                <div className="h-4 w-56 rounded bg-surface-elevated" />
                <div className="h-3.5 w-44 rounded bg-surface-elevated" />
              </div>
              <div className="h-4 w-24 rounded bg-surface-elevated" />
              <div className="h-4 w-36 rounded bg-surface-elevated" />
              <div className="h-4 w-20 rounded bg-surface-elevated" />
            </div>
          ))}
        </div>
      ) : documents.length === 0 ? (
        <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
          <FileText className="h-7 w-7 text-slate-400" aria-hidden="true" />
          <h3 className="mt-3 text-sm font-semibold text-slate-100">
            Aún no hay documentos auditados
          </h3>
          <p className="mt-1.5 max-w-md text-xs leading-relaxed text-slate-400">
            Sube una factura o contrato hacia Amazon S3, o ejecuta el escenario demo de 3 archivos
            para validar Textract, Bedrock Nova y caché SHA-256 en tiempo real.
          </p>

          {(onOpenUpload || onStartDemo) ? (
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              {onOpenUpload ? (
                <button
                  type="button"
                  onClick={onOpenUpload}
                  className="finops-press inline-flex items-center gap-1.5 rounded-md border border-border-strong bg-surface-elevated px-3.5 py-2 text-xs font-semibold text-slate-100 hover:border-accent-cyan/50 cursor-pointer"
                >
                  <UploadCloud className="h-4 w-4 text-accent-cyan" aria-hidden="true" />
                  <span>Cargar documento</span>
                </button>
              ) : null}

              {onStartDemo ? (
                <button
                  type="button"
                  disabled={isDemoRunning}
                  onClick={onStartDemo}
                  className="finops-press inline-flex items-center gap-1.5 rounded-md bg-accent-indigo px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500 cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isDemoRunning ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Play className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>
                    {isDemoRunning
                      ? 'Ejecutando escenario...'
                      : 'Cargar Escenario Demo Real (3 archivos)'}
                  </span>
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : displayedDocuments.length === 0 ? (
        <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
          <AlertTriangle className="h-6 w-6 text-status-warn" aria-hidden="true" />
          <h3 className="mt-3 text-sm font-semibold text-slate-100">
            Sin coincidencias para los filtros actuales
          </h3>
          <p className="mt-1 max-w-md text-xs text-slate-400">
            Ajusta tu búsqueda o limpia el filtro de estado para volver a ver toda la cartera.
          </p>
          {hasActiveFilters ? (
            <button
              type="button"
              onClick={resetFilters}
              className="finops-press mt-4 inline-flex items-center gap-1.5 rounded-md border border-border-strong bg-surface-elevated px-3.5 py-2 text-xs font-medium text-slate-200 hover:border-accent-cyan/50 hover:text-white cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Limpiar filtros</span>
            </button>
          ) : null}
        </div>
      ) : (
        <>
          {/* Vista móvil y tablet (< lg): filas adaptativas sin recorte horizontal */}
          <ul className="divide-y divide-border-subtle lg:hidden">
            {displayedDocuments.map((doc) => {
              const isSelected = doc.id === selectedDocumentId;
              const docFindings = findingsByDocumentId.get(doc.id) ?? [];
              const stepper = buildPipelineStepper(doc.status, doc.summary);
              const riskVariant = getRiskBadgeVariant(doc.riskLevel);
              const activeStep = stepper.steps.find((step) => step.state === 'active');
              const statusMeta = getStatusTextMeta(
                doc.status,
                stepper.isProcessing,
                activeStep?.label ?? null,
                getDocumentStatusLabel(doc.status),
              );
              const overcharge = summarizeDocumentOvercharge(doc, docFindings);
              const isContract = doc.documentType === 'CONTRACT';
              const showContractCapAsPrimary =
                isContract &&
                doc.totalAmount == null &&
                typeof doc.contractMonthlyCap === 'number' &&
                Number.isFinite(doc.contractMonthlyCap);
              const primaryAmount = showContractCapAsPrimary
                ? formatCurrencyUsd(doc.contractMonthlyCap, doc.currency)
                : formatCurrencyUsd(doc.totalAmount, doc.currency);

              return (
                <li key={doc.id}>
                  <button
                    type="button"
                    onClick={() => onSelectDocument(doc.id)}
                    className={`finops-row-hover flex w-full flex-col gap-2 px-4 py-3.5 text-left sm:px-5 cursor-pointer ${
                      isSelected
                        ? 'bg-surface-elevated shadow-[inset_2px_0_0_0_#38BDF8]'
                        : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-slate-100">{doc.title}</p>
                        <p className="mt-0.5 truncate text-xs text-slate-400">
                          <span className={isContract ? 'text-indigo-300' : 'text-sky-300'}>
                            {getDocumentTypeLabel(doc.documentType)}
                          </span>
                          {' · '}
                          {doc.vendorName?.trim() || doc.fileName}
                          {doc.cacheHit === true ? (
                            <span className="ml-1.5 font-medium text-emerald-300">
                              · Caché SHA-256
                            </span>
                          ) : null}
                        </p>
                      </div>

                      <div className="shrink-0 text-right">
                        <p className="font-mono-nums text-xs font-semibold text-slate-100">
                          {primaryAmount}
                        </p>
                        {overcharge?.kind === 'OVERCHARGE' ? (
                          <p className="mt-0.5 font-mono-nums text-xs font-medium text-rose-300">
                            +{formatCurrencyUsd(overcharge.impactUsd, doc.currency)} exceso
                          </p>
                        ) : showContractCapAsPrimary ? (
                          <p className="mt-0.5 text-xs text-emerald-300">Tope mensual</p>
                        ) : null}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="inline-flex items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 text-slate-300">
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${getRiskDotColor(riskVariant)}`}
                            aria-hidden="true"
                          />
                          <span>{getRiskLevelLabel(doc.riskLevel)}</span>
                        </span>
                        <span className="text-slate-600" aria-hidden="true">·</span>
                        <span className={`font-medium ${statusMeta.colorClass}`}>
                          {statusMeta.label}
                        </span>
                      </span>

                      <span className="inline-flex items-center gap-1 font-mono-nums text-xs text-slate-400">
                        <span>{formatDateTimeEs(doc.createdAt)}</span>
                        <ChevronRight className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                      </span>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>

          {/* Vista desktop (lg+) */}
          <div className="hidden overflow-x-auto lg:block">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-border-subtle text-xs font-medium text-slate-400">
                  <th scope="col" className="w-[30%] px-5 py-3 font-medium">
                    Documento
                  </th>
                  <th scope="col" className="px-4 py-3 font-medium">
                    Proveedor
                  </th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">
                    Monto / Tope
                  </th>
                  <th scope="col" className="px-4 py-3 font-medium">
                    Riesgo
                  </th>
                  <th scope="col" className="px-4 py-3 font-medium">
                    Pipeline AWS
                  </th>
                  <th scope="col" className="hidden px-4 py-3 text-right font-medium xl:table-cell">
                    Costo IA / Latencia
                  </th>
                  <th scope="col" className="w-10 px-4 py-3 text-right">
                    <span className="sr-only">Inspeccionar</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {displayedDocuments.map((doc) => {
                  const isSelected = doc.id === selectedDocumentId;
                  const docFindings = findingsByDocumentId.get(doc.id) ?? [];
                  const stepper = buildPipelineStepper(doc.status, doc.summary);
                  const riskVariant = getRiskBadgeVariant(doc.riskLevel);
                  const activeStep = stepper.steps.find((step) => step.state === 'active');
                  const statusMeta = getStatusTextMeta(
                    doc.status,
                    stepper.isProcessing,
                    activeStep?.label ?? null,
                    getDocumentStatusLabel(doc.status),
                  );
                  const overcharge = summarizeDocumentOvercharge(doc, docFindings);
                  const riskScore =
                    typeof doc.riskScore === 'number' && Number.isFinite(doc.riskScore)
                      ? Math.round(doc.riskScore)
                      : null;

                  const isContract = doc.documentType === 'CONTRACT';
                  const hasTotalAmount =
                    typeof doc.totalAmount === 'number' && Number.isFinite(doc.totalAmount);
                  const hasContractMonthlyCap =
                    typeof doc.contractMonthlyCap === 'number' &&
                    Number.isFinite(doc.contractMonthlyCap);
                  const hasTaxAmount =
                    typeof doc.taxAmount === 'number' && Number.isFinite(doc.taxAmount);
                  const showContractCapAsPrimary =
                    isContract && doc.totalAmount == null && hasContractMonthlyCap;
                  const trimmedReference = doc.invoiceNumber?.trim() ?? '';

                  return (
                    <tr
                      key={doc.id}
                      onClick={(event) => handleRowClick(event, doc.id)}
                      className={`finops-row-hover group cursor-pointer ${
                        isSelected
                          ? 'bg-surface-elevated shadow-[inset_2px_0_0_0_#38BDF8]'
                          : ''
                      }`}
                    >
                      {/* Documento */}
                      <td className="px-5 py-3.5 align-top">
                        <button
                          type="button"
                          onClick={() => onSelectDocument(doc.id)}
                          aria-expanded={isSelected}
                          className="text-left text-sm font-medium text-slate-100 transition-colors group-hover:text-accent-cyan hover:text-accent-cyan cursor-pointer"
                        >
                          {doc.title}
                        </button>

                        <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-slate-400">
                          <span
                            className={`whitespace-nowrap ${isContract ? 'text-indigo-300' : 'text-sky-300'}`}
                          >
                            {getDocumentTypeLabel(doc.documentType)}
                          </span>
                          <span className="whitespace-nowrap font-mono-nums">
                            · {formatDateTimeEs(doc.createdAt)}
                          </span>
                          {doc.cacheHit === true ? (
                            <span className="whitespace-nowrap font-medium text-emerald-300">
                              · Caché SHA-256
                            </span>
                          ) : null}
                        </p>
                      </td>

                      {/* Proveedor */}
                      <td className="px-4 py-3.5 align-top">
                        <p className="max-w-[180px] truncate text-xs font-medium text-slate-200">
                          {doc.vendorName?.trim() || '—'}
                        </p>
                        {trimmedReference.length > 0 ? (
                          <p className="mt-1 font-mono-nums text-xs text-slate-400">
                            {isContract ? `Ref. ${trimmedReference}` : `Factura ${trimmedReference}`}
                          </p>
                        ) : (
                          <p className="mt-1 max-w-[180px] truncate font-mono text-[11px] text-slate-400">
                            {doc.fileName}
                          </p>
                        )}
                      </td>

                      {/* Monto / Tope + Sobrecobro */}
                      <td className="px-4 py-3.5 text-right align-top">
                        {showContractCapAsPrimary ? (
                          <>
                            <p className="whitespace-nowrap font-mono-nums text-xs font-semibold text-slate-100">
                              {formatCurrencyUsd(doc.contractMonthlyCap, doc.currency)}
                            </p>
                            <p className="mt-1 whitespace-nowrap text-xs text-emerald-300">
                              Tope mensual
                            </p>
                          </>
                        ) : hasTotalAmount ? (
                          <>
                            <p className="whitespace-nowrap font-mono-nums text-xs font-semibold text-slate-100">
                              {formatCurrencyUsd(doc.totalAmount, doc.currency)}
                            </p>
                            {overcharge?.kind === 'OVERCHARGE' ? (
                              <p className="mt-1 whitespace-nowrap font-mono-nums text-xs font-medium text-rose-300">
                                +{formatCurrencyUsd(overcharge.impactUsd, doc.currency)} exceso
                              </p>
                            ) : overcharge?.kind === 'DUPLICATE' ? (
                              <p className="mt-1 whitespace-nowrap font-mono-nums text-xs text-amber-300">
                                {formatCurrencyUsd(overcharge.impactUsd, doc.currency)} evitado
                              </p>
                            ) : hasTaxAmount ? (
                              <p className="mt-1 whitespace-nowrap font-mono-nums text-xs text-slate-400">
                                IVA {formatCurrencyUsd(doc.taxAmount, doc.currency)}
                              </p>
                            ) : null}
                          </>
                        ) : (
                          <p className="whitespace-nowrap font-mono-nums text-xs text-slate-400">
                            —
                          </p>
                        )}
                      </td>

                      {/* Riesgo */}
                      <td className="px-4 py-3.5 align-top">
                        <div className="flex items-center gap-1.5 text-xs">
                          <span
                            className={`h-2 w-2 shrink-0 rounded-full ${getRiskDotColor(riskVariant)}`}
                            aria-hidden="true"
                          />
                          <span className={`font-medium ${getRiskTextColor(riskVariant)}`}>
                            {getRiskLevelLabel(doc.riskLevel)}
                          </span>
                          {riskScore !== null ? (
                            <span className="font-mono-nums text-slate-300">{riskScore}</span>
                          ) : null}
                        </div>

                        <p className="mt-1 text-xs text-slate-400">
                          {docFindings.length > 0
                            ? `${docFindings.length} ${docFindings.length === 1 ? 'hallazgo' : 'hallazgos'}`
                            : stepper.isProcessing
                              ? 'Evaluando...'
                              : 'Sin hallazgos'}
                        </p>
                      </td>

                      {/* Pipeline AWS */}
                      <td className="px-4 py-3.5 align-top">
                        <div
                          className="flex items-center"
                          aria-label={`Progreso del pipeline: ${statusMeta.label}`}
                        >
                          {stepper.steps.map((step, index) => (
                            <div key={step.key} className="flex items-center">
                              {index > 0 ? (
                                <span
                                  aria-hidden="true"
                                  className={`h-0.5 w-3 ${getConnectorClass(step.state)}`}
                                />
                              ) : null}
                              {renderStepDot(step, stepper.finalVariant)}
                            </div>
                          ))}
                        </div>

                        <p className={`mt-1.5 text-xs font-medium ${statusMeta.colorClass}`}>
                          {statusMeta.label}
                        </p>
                      </td>

                      {/* Costo IA / Latencia (en xl+) */}
                      <td className="hidden px-4 py-3.5 text-right align-top xl:table-cell">
                        <p
                          className={`whitespace-nowrap font-mono-nums text-xs font-medium ${
                            doc.cacheHit === true ? 'text-emerald-300' : 'text-slate-200'
                          }`}
                        >
                          {formatAiCostUsd(doc.estimatedAiCostUsd)}
                        </p>
                        <p className="mt-1 whitespace-nowrap font-mono-nums text-xs text-slate-400">
                          {formatLatencyMs(doc.processingMs)}
                        </p>
                      </td>

                      {/* Abrir detalle */}
                      <td className="px-4 py-3.5 text-right align-middle">
                        <button
                          type="button"
                          onClick={() => onSelectDocument(doc.id)}
                          aria-label={`Inspeccionar documento ${doc.title}`}
                          className="finops-press inline-flex h-8 w-8 items-center justify-center rounded-md border border-border-subtle bg-canvas text-slate-400 hover:border-accent-cyan/50 hover:text-accent-cyan cursor-pointer"
                        >
                          <ChevronRight className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
