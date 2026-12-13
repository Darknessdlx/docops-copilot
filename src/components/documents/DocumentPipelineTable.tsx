import { useMemo, useState, type MouseEvent, type ReactElement } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronRight,
  DatabaseZap,
  FileCheck2,
  FileText,
  Search,
  SkipForward,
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
  type PipelineStepperModel,
  type PipelineStepState,
} from '../../lib/pipelineStages';
import type { DocOpsAuditFinding, DocOpsDocument } from '../../lib/types';

export interface DocumentPipelineTableProps {
  readonly documents: readonly DocOpsDocument[];
  readonly findings: readonly DocOpsAuditFinding[];
  readonly isLoading: boolean;
  readonly isSynced: boolean;
  readonly selectedDocumentId: string | null;
  readonly onSelectDocument: (documentId: string) => void;
}

type PipelineFilterKey =
  | 'ALL'
  | 'PROCESSING'
  | 'PENDING'
  | 'DUPLICATES'
  | 'DECIDED'
  | 'FAILED';

interface FilterDefinition {
  readonly key: PipelineFilterKey;
  readonly label: string;
  readonly matches: (doc: DocOpsDocument) => boolean;
}

const FILTER_DEFINITIONS: readonly FilterDefinition[] = [
  {
    key: 'ALL',
    label: 'Todos',
    matches: () => true,
  },
  {
    key: 'PROCESSING',
    label: 'En proceso',
    matches: (doc) => isDocumentProcessing(doc.status),
  },
  {
    key: 'PENDING',
    label: 'Pendientes',
    matches: (doc) => doc.status === 'PENDING_APPROVAL',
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

const VARIANT_BADGE_CLASSES: Readonly<Record<PipelineFinalVariant, string>> = {
  ok: 'badge-ok',
  warn: 'badge-warn',
  critical: 'badge-critical',
  neutral: 'badge-neutral',
};

const SKELETON_ROWS = ['row-1', 'row-2', 'row-3'] as const;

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
      return 'bg-slate-700/60';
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
        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${dotColor}`}
      >
        <Check className="h-3 w-3 stroke-[2.75]" aria-hidden="true" />
      </span>
    );
  }

  if (step.state === 'active') {
    return (
      <span
        title={tooltip}
        aria-label={tooltip}
        className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-accent-cyan/60 bg-accent-cyan/15"
      >
        <span className="pipeline-dot-active h-2.5 w-2.5 rounded-full bg-accent-cyan" />
      </span>
    );
  }

  if (step.state === 'skipped') {
    return (
      <span
        title={tooltip}
        aria-label={tooltip}
        className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-dashed border-slate-600 bg-surface-elevated/60 text-slate-400 opacity-75"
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
        className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-status-critical/70 bg-status-critical text-white"
      >
        <X className="h-3 w-3 stroke-[2.75]" aria-hidden="true" />
      </span>
    );
  }

  return (
    <span
      title={tooltip}
      aria-label={tooltip}
      className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-border-strong bg-canvas"
    >
      <span className="h-1.5 w-1.5 rounded-full bg-slate-500" />
    </span>
  );
}

function getSinglePipelineStatusMeta(
  status: DocOpsDocument['status'],
  stepper: PipelineStepperModel,
  activeStepLabel: string | null,
  statusLabel: string,
): { readonly label: string; readonly badgeClass: string } {
  if (stepper.isProcessing) {
    return {
      label: activeStepLabel ?? statusLabel,
      badgeClass: 'badge-cyan',
    };
  }

  switch (status) {
    case 'PENDING_APPROVAL':
      return { label: 'Pendiente de aprobación', badgeClass: 'badge-warn' };
    case 'FLAGGED_DUPLICATE':
      return { label: 'Duplicado SHA-256', badgeClass: 'badge-critical' };
    case 'APPROVED':
      return { label: 'Aprobado', badgeClass: 'badge-ok' };
    case 'REJECTED':
      return { label: 'Rechazado', badgeClass: 'badge-critical' };
    case 'FAILED':
      return { label: 'Error de procesamiento', badgeClass: 'badge-critical' };
    default:
      return {
        label: statusLabel,
        badgeClass: VARIANT_BADGE_CLASSES[stepper.finalVariant],
      };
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
 * Bandeja documental en vivo alimentada por la suscripción central de AWS AppSync.
 * Muestra el stepper animado de 5 etapas, métricas de riesgo, costo IA y selección hacia el drawer.
 */
export function DocumentPipelineTable({
  documents,
  findings,
  isLoading,
  selectedDocumentId,
  onSelectDocument,
}: DocumentPipelineTableProps): ReactElement {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<PipelineFilterKey>('ALL');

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
      PROCESSING: 0,
      PENDING: 0,
      DUPLICATES: 0,
      DECIDED: 0,
      FAILED: 0,
    };

    for (const doc of documents) {
      if (isDocumentProcessing(doc.status)) {
        counts.PROCESSING += 1;
      }
      if (doc.status === 'PENDING_APPROVAL') {
        counts.PENDING += 1;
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

  const filteredDocuments = useMemo(() => {
    const activeDefinition =
      FILTER_DEFINITIONS.find((definition) => definition.key === activeFilter) ??
      FILTER_DEFINITIONS[0];

    return documents.filter((doc) => {
      if (activeDefinition && !activeDefinition.matches(doc)) {
        return false;
      }
      return matchesSearchQuery(doc, normalizedQuery);
    });
  }, [documents, activeFilter, normalizedQuery]);

  const hasActiveFilters = normalizedQuery.length > 0 || activeFilter !== 'ALL';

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
    <section
      aria-labelledby="pipeline-table-heading"
      className="finops-card overflow-hidden"
    >
      {/* Barra superior de título, búsqueda y tira segmentada de filtros */}
      <div className="space-y-3 border-b border-border-subtle px-5 py-4 sm:px-6">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <FileCheck2 className="h-4 w-4 shrink-0 text-accent-cyan" aria-hidden="true" />
              <h2
                id="pipeline-table-heading"
                className="text-base font-semibold text-slate-50"
              >
                Bandeja de Auditoría en Tiempo Real
              </h2>
              <span className="badge-neutral font-mono font-mono-nums tabular-nums">
                {filteredDocuments.length === documents.length
                  ? `${documents.length} doc(s)`
                  : `${filteredDocuments.length} de ${documents.length}`}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-400">
              Haz clic en cualquier fila para inspeccionar vista previa S3, cruce contractual y
              aprobación RBAC.
            </p>
          </div>

          <div className="relative w-full lg:w-80">
            <label htmlFor="pipeline-search-input" className="sr-only">
              Buscar por título, archivo, proveedor o número de factura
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
              placeholder="Buscar proveedor, archivo o # ref..."
              className="w-full rounded-lg border border-border-strong bg-canvas py-1.5 pl-9 pr-9 text-xs text-slate-100 placeholder:text-slate-400 focus:border-accent-cyan focus:outline-none sm:text-sm"
            />
            {searchQuery.length > 0 ? (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Limpiar búsqueda"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 transition-colors hover:text-slate-100 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>

        <div
          role="group"
          aria-label="Filtrar documentos por estado"
          className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-lg border border-border-subtle bg-canvas p-1"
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
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                  isActive
                    ? 'border-border-strong bg-surface-elevated text-slate-50'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <span>{filterItem.label}</span>
                <span
                  className={`font-mono font-mono-nums text-[11px] tabular-nums ${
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

      {/* Cuerpo de tabla responsiva */}
      {isLoading && documents.length === 0 ? (
        <div className="divide-y divide-border-subtle p-5" aria-busy="true">
          {SKELETON_ROWS.map((key) => (
            <div
              key={key}
              className="flex motion-safe:animate-pulse flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="space-y-2">
                <div className="h-4 w-56 rounded bg-surface-elevated" />
                <div className="h-3 w-40 rounded bg-surface-elevated" />
              </div>
              <div className="h-4 w-28 rounded bg-surface-elevated" />
              <div className="h-5 w-44 rounded bg-surface-elevated" />
              <div className="h-4 w-24 rounded bg-surface-elevated" />
            </div>
          ))}
        </div>
      ) : documents.length === 0 ? (
        <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
          <FileText className="h-7 w-7 text-slate-400" aria-hidden="true" />
          <h3 className="mt-3 text-sm font-semibold text-slate-100">
            Aún no hay documentos en la bandeja
          </h3>
          <p className="mt-1.5 max-w-md text-xs leading-relaxed text-slate-400">
            Sube una factura o contrato en la zona superior, o ejecuta el botón{' '}
            <span className="font-semibold text-slate-200">
              Cargar Escenario Demo Real (3 archivos)
            </span>{' '}
            para observar el pipeline completo de AWS en tiempo real.
          </p>
        </div>
      ) : filteredDocuments.length === 0 ? (
        <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
          <AlertTriangle className="h-6 w-6 text-status-warn" aria-hidden="true" />
          <h3 className="mt-3 text-sm font-semibold text-slate-100">
            Sin coincidencias para los filtros actuales
          </h3>
          <p className="mt-1 max-w-md text-xs text-slate-400">
            No se encontraron documentos que coincidan con la búsqueda o el estado seleccionado.
          </p>
          {hasActiveFilters ? (
            <button
              type="button"
              onClick={resetFilters}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-border-strong bg-surface-elevated px-3.5 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-accent-cyan/50 hover:text-white cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              Limpiar filtros
            </button>
          ) : null}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[940px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-border-subtle bg-canvas/70 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                <th scope="col" className="px-5 py-3">
                  Documento
                </th>
                <th scope="col" className="px-4 py-3">
                  Proveedor
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  Monto / Tope
                </th>
                <th scope="col" className="px-4 py-3">
                  Riesgo
                </th>
                <th scope="col" className="px-4 py-3">
                  Pipeline AWS
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  Costo / Latencia
                </th>
                <th scope="col" className="w-12 px-4 py-3 text-right">
                  <span className="sr-only">Detalle</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {filteredDocuments.map((doc) => {
                const isSelected = doc.id === selectedDocumentId;
                const docFindings = findingsByDocumentId.get(doc.id) ?? [];
                const stepper = buildPipelineStepper(doc.status, doc.summary);
                const riskVariant = getRiskBadgeVariant(doc.riskLevel);
                const activeStep = stepper.steps.find((step) => step.state === 'active');
                const statusLabel = getDocumentStatusLabel(doc.status);
                const pipelineStatusMeta = getSinglePipelineStatusMeta(
                  doc.status,
                  stepper,
                  activeStep?.label ?? null,
                  statusLabel,
                );
                const riskScore =
                  typeof doc.riskScore === 'number' && Number.isFinite(doc.riskScore)
                    ? doc.riskScore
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
                    className={`group cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-accent-cyan/10 ring-1 ring-inset ring-accent-cyan/35'
                        : 'hover:bg-surface-elevated/70'
                    }`}
                  >
                    {/* Documento */}
                    <td className="px-5 py-3.5 align-top">
                      <div className="space-y-1.5">
                        <button
                          type="button"
                          onClick={() => onSelectDocument(doc.id)}
                          aria-expanded={isSelected}
                          className="text-left text-sm font-semibold text-slate-100 transition-colors group-hover:text-accent-cyan hover:text-accent-cyan cursor-pointer"
                        >
                          {doc.title}
                        </button>

                        <p className="max-w-[260px] truncate font-mono text-[11px] text-slate-400">
                          {doc.fileName}
                        </p>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={isContract ? 'badge-indigo' : 'badge-cyan'}>
                            {getDocumentTypeLabel(doc.documentType)}
                          </span>

                          {doc.cacheHit === true ? (
                            <span className="badge-ok">
                              <DatabaseZap className="h-3 w-3" aria-hidden="true" />
                              Caché SHA-256
                            </span>
                          ) : null}

                          <span className="font-mono font-mono-nums text-[11px] tabular-nums text-slate-400">
                            {formatDateTimeEs(doc.createdAt)}
                          </span>
                        </div>
                      </div>
                    </td>

                    {/* Proveedor */}
                    <td className="px-4 py-3.5 align-top">
                      <div className="space-y-1">
                        <p className="max-w-[190px] truncate text-xs font-medium text-slate-200">
                          {doc.vendorName?.trim() || '—'}
                        </p>
                        {trimmedReference.length > 0 ? (
                          <p className="font-mono font-mono-nums text-[11px] tabular-nums text-slate-400">
                            {isContract ? `Ref. ${trimmedReference}` : `Factura ${trimmedReference}`}
                          </p>
                        ) : null}
                      </div>
                    </td>

                    {/* Monto / Tope */}
                    <td className="px-4 py-3.5 text-right align-top">
                      {showContractCapAsPrimary ? (
                        <>
                          <p className="whitespace-nowrap font-mono font-mono-nums text-xs font-semibold tabular-nums text-slate-100">
                            {formatCurrencyUsd(doc.contractMonthlyCap, doc.currency)}
                          </p>
                          <p className="mt-0.5 whitespace-nowrap text-[11px] font-medium text-status-ok">
                            Tope mensual
                          </p>
                        </>
                      ) : hasTotalAmount ? (
                        <>
                          <p className="whitespace-nowrap font-mono font-mono-nums text-xs font-semibold tabular-nums text-slate-100">
                            {formatCurrencyUsd(doc.totalAmount, doc.currency)}
                          </p>
                          {hasTaxAmount ? (
                            <p className="mt-0.5 whitespace-nowrap font-mono font-mono-nums text-[11px] tabular-nums text-slate-400">
                              IVA: {formatCurrencyUsd(doc.taxAmount, doc.currency)}
                            </p>
                          ) : isContract && hasContractMonthlyCap ? (
                            <p className="mt-0.5 whitespace-nowrap font-mono font-mono-nums text-[11px] tabular-nums text-status-ok">
                              Tope: {formatCurrencyUsd(doc.contractMonthlyCap, doc.currency)}
                            </p>
                          ) : null}
                        </>
                      ) : (
                        <p className="whitespace-nowrap font-mono font-mono-nums text-xs font-semibold tabular-nums text-slate-400">
                          {formatCurrencyUsd(null, doc.currency)}
                        </p>
                      )}
                    </td>

                    {/* Riesgo */}
                    <td className="px-4 py-3.5 align-top">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={VARIANT_BADGE_CLASSES[riskVariant]}>
                            {getRiskLevelLabel(doc.riskLevel)}
                          </span>
                          {riskScore !== null ? (
                            <span className="font-mono font-mono-nums text-[11px] font-semibold tabular-nums text-slate-300">
                              {Math.round(riskScore)}/100
                            </span>
                          ) : null}
                        </div>

                        {docFindings.length > 0 ? (
                          <p className="font-mono font-mono-nums text-[11px] tabular-nums text-slate-400">
                            {docFindings.length}{' '}
                            {docFindings.length === 1 ? 'hallazgo' : 'hallazgos'}
                          </p>
                        ) : (
                          <p className="text-[11px] text-slate-400">
                            {stepper.isProcessing ? 'Evaluando...' : 'Sin hallazgos'}
                          </p>
                        )}
                      </div>
                    </td>

                    {/* Pipeline AWS */}
                    <td className="px-4 py-3.5 align-top">
                      <div className="space-y-1.5">
                        <div
                          className="flex items-center"
                          aria-label={`Progreso del pipeline: ${pipelineStatusMeta.label}`}
                        >
                          {stepper.steps.map((step, index) => (
                            <div key={step.key} className="flex items-center">
                              {index > 0 ? (
                                <span
                                  aria-hidden="true"
                                  className={`h-0.5 w-3.5 ${getConnectorClass(step.state)}`}
                                />
                              ) : null}
                              {renderStepDot(step, stepper.finalVariant)}
                            </div>
                          ))}
                        </div>

                        <div>
                          <span className={pipelineStatusMeta.badgeClass}>
                            {pipelineStatusMeta.label}
                          </span>
                        </div>
                      </div>
                    </td>

                    {/* Costo / Latencia */}
                    <td className="px-4 py-3.5 text-right align-top">
                      <p className="whitespace-nowrap font-mono font-mono-nums text-xs font-medium tabular-nums text-slate-200">
                        {formatAiCostUsd(doc.estimatedAiCostUsd)}
                      </p>
                      <p className="mt-0.5 whitespace-nowrap font-mono font-mono-nums text-[11px] tabular-nums text-slate-400">
                        {formatLatencyMs(doc.processingMs)}
                      </p>
                    </td>

                    {/* Botón explícito abrir detalle */}
                    <td className="px-4 py-3.5 text-right align-middle">
                      <button
                        type="button"
                        onClick={() => onSelectDocument(doc.id)}
                        aria-label={`Inspeccionar documento ${doc.title}`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border-subtle bg-canvas/80 text-slate-400 transition-colors hover:border-accent-cyan/50 hover:text-accent-cyan cursor-pointer"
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
      )}
    </section>
  );
}
