import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
} from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Cpu,
  DatabaseZap,
  ExternalLink,
  FileSearch,
  FileText,
  Hash,
  History,
  Loader2,
  Lock,
  RefreshCw,
  Scale,
  ShieldAlert,
  ShieldCheck,
  SkipForward,
  X,
  XCircle,
} from 'lucide-react';
import { useDocumentDetail } from '../../hooks/useDocumentDetail';
import { getDataClient } from '../../lib/amplifyClient';
import {
  buildOverchargeComparison,
  getApprovalPanelState,
  getAuditActionLabel,
  getActorRoleLabel,
  getFindingCategoryLabel,
  mapApprovalErrorToSpanish,
  parseExtractedJson,
  validateApprovalComment,
} from '../../lib/documentDetail';
import {
  formatAiCostUsd,
  formatCurrencyUsd,
  formatDateEs,
  formatDateTimeEs,
  formatLatencyMs,
  formatShortHash,
  formatTokenCount,
  getDocumentStatusLabel,
  getDocumentTypeLabel,
  getRiskLevelLabel,
} from '../../lib/formatters';
import {
  buildPipelineStepper,
  getRiskBadgeVariant,
  type PipelineFinalVariant,
  type PipelineStep,
  type PipelineStepState,
} from '../../lib/pipelineStages';
import type {
  DocOpsAuditFinding,
  DocOpsDocument,
  DocOpsRiskLevel,
  DocOpsRole,
} from '../../lib/types';

export interface DocumentDetailDrawerProps {
  readonly document: DocOpsDocument | null;
  readonly documents: readonly DocOpsDocument[];
  readonly findings: readonly DocOpsAuditFinding[];
  readonly role: DocOpsRole;
  readonly onClose: () => void;
  readonly onOpenDocument: (documentId: string) => void;
}

type ApprovalDecision = 'APPROVED' | 'REJECTED';

interface GraphQLErrorItem {
  readonly message?: string;
  readonly errorType?: string;
}

interface ApprovalMutationPayload {
  readonly documentId: string;
  readonly status: ApprovalDecision;
  readonly reviewedByEmail: string;
  readonly reviewComment: string;
  readonly reviewedAt: string;
  readonly auditEventId?: string | null;
}

interface ApprovalMutationsClient {
  readonly decideDocumentApproval: (input: {
    readonly documentId: string;
    readonly decision: ApprovalDecision;
    readonly comment: string;
  }) => Promise<{
    readonly data?: ApprovalMutationPayload | null;
    readonly errors?: readonly GraphQLErrorItem[];
  }>;
}

interface ExtractedLineItemView {
  readonly description: string;
  readonly quantity: string | null;
  readonly unitPrice: number | null;
  readonly price: number | null;
}

interface ExtractedTokensView {
  readonly inputTokens: number;
  readonly outputTokens: number;
}

const MAX_COMMENT_LENGTH = 1000;
const COPY_FEEDBACK_DURATION_MS = 1800;

const VARIANT_BADGE_CLASSES: Readonly<Record<PipelineFinalVariant, string>> = {
  ok: 'badge-ok',
  warn: 'badge-warn',
  critical: 'badge-critical',
  neutral: 'badge-neutral',
};

const SEVERITY_RANK: Readonly<Record<DocOpsRiskLevel, number>> = {
  CRITICAL: 0,
  HIGH: 1,
  MEDIUM: 2,
  LOW: 3,
};

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readOptionalFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function extractLineItemsFromJson(
  extracted: Record<string, unknown> | null,
): readonly ExtractedLineItemView[] {
  if (!extracted || !Array.isArray(extracted.lineItems)) {
    return [];
  }

  const items: ExtractedLineItemView[] = [];
  for (const rawItem of extracted.lineItems) {
    if (!isPlainRecord(rawItem)) {
      continue;
    }
    const description =
      typeof rawItem.description === 'string' && rawItem.description.trim().length > 0
        ? rawItem.description.trim()
        : 'Partida sin descripción';
    const quantity =
      typeof rawItem.quantity === 'string' && rawItem.quantity.trim().length > 0
        ? rawItem.quantity.trim()
        : typeof rawItem.quantity === 'number' && Number.isFinite(rawItem.quantity)
          ? String(rawItem.quantity)
          : null;
    const unitPrice = readOptionalFiniteNumber(rawItem.unitPrice);
    const price = readOptionalFiniteNumber(rawItem.price);

    items.push({ description, quantity, unitPrice, price });
  }

  return items;
}

function extractTokensFromJson(
  extracted: Record<string, unknown> | null,
): ExtractedTokensView | null {
  if (!extracted || !isPlainRecord(extracted.tokens)) {
    return null;
  }

  const inputTokens = readOptionalFiniteNumber(extracted.tokens.inputTokens);
  const outputTokens = readOptionalFiniteNumber(extracted.tokens.outputTokens);
  if (inputTokens === null && outputTokens === null) {
    return null;
  }

  return {
    inputTokens: inputTokens ?? 0,
    outputTokens: outputTokens ?? 0,
  };
}

function getSeverityRank(severity: DocOpsRiskLevel | null | undefined): number {
  if (!severity) {
    return 99;
  }
  return SEVERITY_RANK[severity] ?? 99;
}

function getStepConnectorClass(nextState: PipelineStepState): string {
  switch (nextState) {
    case 'complete':
      return 'bg-status-ok/60';
    case 'active':
      return 'bg-accent-cyan/60';
    case 'failed':
      return 'bg-status-critical/60';
    case 'skipped':
      return 'bg-border-subtle';
    case 'pending':
      return 'bg-border-strong';
  }
}

function renderDrawerStepCircle(
  step: PipelineStep,
  finalVariant: PipelineFinalVariant,
): ReactElement {
  if (step.state === 'complete') {
    const circleStyle =
      step.key === 'FINAL' && finalVariant === 'critical'
        ? 'border-status-critical/70 bg-status-critical text-white'
        : step.key === 'FINAL' && finalVariant === 'warn'
          ? 'border-status-warn/70 bg-status-warn text-canvas'
          : 'border-status-ok/70 bg-status-ok text-canvas';

    return (
      <span
        className={`relative z-10 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${circleStyle}`}
      >
        <Check className="h-3 w-3 stroke-[2.75]" aria-hidden="true" />
      </span>
    );
  }

  if (step.state === 'active') {
    return (
      <span className="relative z-10 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-accent-cyan/60 bg-accent-cyan/15">
        <span className="pipeline-dot-active h-2 w-2 rounded-full bg-accent-cyan" />
      </span>
    );
  }

  if (step.state === 'skipped') {
    return (
      <span className="relative z-10 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-dashed border-slate-500 bg-surface-elevated text-slate-400">
        <SkipForward className="h-2.5 w-2.5" aria-hidden="true" />
      </span>
    );
  }

  if (step.state === 'failed') {
    return (
      <span className="relative z-10 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-status-critical/70 bg-status-critical text-white">
        <X className="h-3 w-3 stroke-[2.75]" aria-hidden="true" />
      </span>
    );
  }

  return (
    <span className="relative z-10 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-border-strong bg-canvas">
      <span className="h-1.5 w-1.5 rounded-full bg-slate-500" />
    </span>
  );
}

function extractMutationErrorMessage(
  errors: readonly GraphQLErrorItem[] | undefined,
  fallbackError: unknown,
): string {
  if (errors && errors.length > 0) {
    const combined = errors
      .map((item) => item.message?.trim() || item.errorType?.trim() || '')
      .filter((msg) => msg.length > 0)
      .join('; ');
    if (combined.length > 0) {
      return mapApprovalErrorToSpanish(combined);
    }
  }

  if (fallbackError instanceof Error && fallbackError.message.trim().length > 0) {
    return mapApprovalErrorToSpanish(fallbackError.message);
  }

  if (typeof fallbackError === 'string' && fallbackError.trim().length > 0) {
    return mapApprovalErrorToSpanish(fallbackError);
  }

  return mapApprovalErrorToSpanish('No se pudo registrar la decisión financiera en AWS AppSync.');
}

/**
 * Drawer lateral de detalle documental con vista previa S3, cruce Contrato vs Factura,
 * hallazgos de auditoría, bitácora cronológica AuditEvent y aprobación RBAC.
 */
export function DocumentDetailDrawer({
  document,
  documents,
  findings,
  role,
  onClose,
  onOpenDocument,
}: DocumentDetailDrawerProps): ReactElement | null {
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const drawerBodyRef = useRef<HTMLDivElement | null>(null);
  const previousFocusedElementRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);
  const activeDocumentIdRef = useRef<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  const [comment, setComment] = useState('');
  const [commentError, setCommentError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);
  const [submittingDecision, setSubmittingDecision] = useState<ApprovalDecision | null>(null);
  const [imageRenderFailed, setImageRenderFailed] = useState(false);
  const [copiedHash, setCopiedHash] = useState(false);

  const {
    previewUrl,
    previewKind,
    previewError,
    isPreviewLoading,
    auditEvents,
    isEventsLoading,
    eventsError,
    reloadEvents,
    reloadPreview,
  } = useDocumentDetail(document);

  const documentId = document?.id ?? null;
  activeDocumentIdRef.current = documentId;

  // Reinicia estados locales de formulario y copia SHA-256 al cambiar de documento
  useEffect(() => {
    setComment('');
    setCommentError(null);
    setSubmitError(null);
    setSubmitSuccess(null);
    setSubmittingDecision(null);
    setImageRenderFailed(false);
    setCopiedHash(false);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
    drawerBodyRef.current?.scrollTo({ top: 0 });
  }, [documentId]);

  // Limpia timer de portapapeles al desmontar el componente
  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, []);

  // Gestión de foco accesible y bloqueo de scroll mientras el drawer esté abierto
  useEffect(() => {
    const isOpen = documentId !== null;
    const dom = window.document;

    if (isOpen && !wasOpenRef.current) {
      wasOpenRef.current = true;
      previousFocusedElementRef.current =
        dom.activeElement instanceof HTMLElement ? dom.activeElement : null;

      const frameId = window.requestAnimationFrame(() => {
        closeButtonRef.current?.focus();
      });

      return () => {
        window.cancelAnimationFrame(frameId);
      };
    }

    if (!isOpen && wasOpenRef.current) {
      wasOpenRef.current = false;
      const previousElement = previousFocusedElementRef.current;
      previousFocusedElementRef.current = null;
      if (previousElement && previousElement.isConnected) {
        previousElement.focus();
      }
    }

    return undefined;
  }, [documentId]);

  // Restaura foco si el componente completo se desmonta estando abierto
  useEffect(() => {
    return () => {
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        const previousElement = previousFocusedElementRef.current;
        previousFocusedElementRef.current = null;
        if (previousElement && previousElement.isConnected) {
          previousElement.focus();
        }
      }
    };
  }, []);

  // Cierre con tecla Escape y bloqueo de scroll de fondo
  useEffect(() => {
    if (!documentId) {
      return;
    }

    const dom = window.document;
    const previousOverflow = dom.body.style.overflow;
    dom.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };

    dom.addEventListener('keydown', handleKeyDown);
    return () => {
      dom.body.style.overflow = previousOverflow;
      dom.removeEventListener('keydown', handleKeyDown);
    };
  }, [documentId, onClose]);

  const docFindings = useMemo(() => {
    if (!document) {
      return [];
    }
    return findings
      .filter((item) => item.documentId === document.id)
      .slice()
      .sort((a, b) => {
        const rankDiff = getSeverityRank(a.severity) - getSeverityRank(b.severity);
        if (rankDiff !== 0) {
          return rankDiff;
        }
        return (b.createdAt ?? '').localeCompare(a.createdAt ?? '');
      });
  }, [document, findings]);

  const parsedExtracted = useMemo(
    () => (document ? parseExtractedJson(document.extractedJson) : null),
    [document],
  );

  const lineItems = useMemo(() => extractLineItemsFromJson(parsedExtracted), [parsedExtracted]);
  const extractedTokens = useMemo(
    () => extractTokensFromJson(parsedExtracted),
    [parsedExtracted],
  );

  const overchargeComparison = useMemo(() => {
    if (!document) {
      return null;
    }
    return buildOverchargeComparison(document, docFindings, documents);
  }, [document, docFindings, documents]);

  if (document === null) {
    return null;
  }

  const stepper = buildPipelineStepper(document.status, document.summary);
  const riskVariant = getRiskBadgeVariant(document.riskLevel);
  const approvalPanelState = getApprovalPanelState(role, document.status);
  const riskScore =
    typeof document.riskScore === 'number' && Number.isFinite(document.riskScore)
      ? Math.round(document.riskScore)
      : null;

  const duplicateOriginal = document.duplicateOfDocumentId
    ? documents.find((item) => item.id === document.duplicateOfDocumentId) ?? null
    : null;

  const hasRecordedReview = Boolean(
    document.reviewedByEmail?.trim() ||
      document.reviewComment?.trim() ||
      document.reviewedAt?.trim(),
  );

  const normalizedFileHash = document.fileHash?.trim() ?? '';

  const handleCopyFileHash = async (): Promise<void> => {
    if (!normalizedFileHash) {
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
      return;
    }

    try {
      await navigator.clipboard.writeText(normalizedFileHash);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      setCopiedHash(true);
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null;
        setCopiedHash(false);
      }, COPY_FEEDBACK_DURATION_MS);
    } catch {
      // Ignora restricciones del navegador sobre portapapeles sin interrumpir el detalle.
    }
  };

  const handleApprovalSubmit = async (decision: ApprovalDecision): Promise<void> => {
    if (submittingDecision !== null) {
      return;
    }

    const validation = validateApprovalComment(comment);
    if (!validation.ok) {
      setCommentError(validation.reason);
      setSubmitError(null);
      setSubmitSuccess(null);
      return;
    }

    const targetDocumentId = document.id;
    const trimmedComment = validation.comment;

    setCommentError(null);
    setSubmitError(null);
    setSubmitSuccess(null);
    setSubmittingDecision(decision);

    try {
      const client = getDataClient();
      const mutations: ApprovalMutationsClient = client.mutations;
      const result = await mutations.decideDocumentApproval({
        documentId: targetDocumentId,
        decision,
        comment: trimmedComment,
      });

      if (activeDocumentIdRef.current !== targetDocumentId) {
        return;
      }

      if (result.errors && result.errors.length > 0) {
        setSubmitError(extractMutationErrorMessage(result.errors, null));
        return;
      }

      if (!result.data) {
        setSubmitError(
          'AWS AppSync no devolvió confirmación de la decisión financiera. Verifica el estado del documento.',
        );
        return;
      }

      const actionText = decision === 'APPROVED' ? 'aprobado' : 'rechazado';
      setSubmitSuccess(
        `Documento ${actionText} correctamente en AppSync y notificación enviada mediante Amazon SNS.`,
      );
      setComment('');
      reloadEvents();
    } catch (error: unknown) {
      if (activeDocumentIdRef.current !== targetDocumentId) {
        return;
      }
      setSubmitError(extractMutationErrorMessage(undefined, error));
    } finally {
      if (activeDocumentIdRef.current === targetDocumentId) {
        setSubmittingDecision(null);
      }
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      {/* Overlay clicable */}
      <div
        aria-hidden="true"
        onClick={onClose}
        className="fixed inset-0 bg-canvas/80 backdrop-blur-sm transition-opacity motion-reduce:transition-none"
      />

      {/* Panel lateral derecho */}
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="drawer-document-title"
        className="relative z-10 flex h-full w-full flex-col border-l border-border-strong bg-surface text-slate-100 shadow-2xl sm:max-w-2xl"
      >
        {/* 1. Cabecera sticky delgada (~88–96px) */}
        <header className="sticky top-0 z-20 shrink-0 border-b border-border-subtle bg-surface/95 px-5 py-3.5 backdrop-blur-md sm:px-6">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <span
                className={
                  document.documentType === 'CONTRACT'
                    ? 'badge-indigo py-0.5 text-[11px]'
                    : 'badge-cyan py-0.5 text-[11px]'
                }
              >
                {getDocumentTypeLabel(document.documentType)}
              </span>

              <span className={`${VARIANT_BADGE_CLASSES[stepper.finalVariant]} py-0.5 text-[11px]`}>
                {getDocumentStatusLabel(document.status)}
              </span>

              <span className={`${VARIANT_BADGE_CLASSES[riskVariant]} py-0.5 text-[11px]`}>
                Riesgo {getRiskLevelLabel(document.riskLevel)}
                {riskScore !== null ? (
                  <span className="font-mono tabular-nums">· {riskScore}/100</span>
                ) : null}
              </span>
            </div>

            <button
              ref={closeButtonRef}
              type="button"
              onClick={onClose}
              aria-label="Cerrar panel de detalle"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border-strong bg-surface-elevated text-slate-300 transition-colors hover:border-accent-cyan/50 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/70 cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <h2
            id="drawer-document-title"
            className="mt-2 truncate text-base font-semibold leading-snug text-slate-50"
            title={document.title}
          >
            {document.title}
          </h2>

          <p className="mt-0.5 truncate font-mono text-xs text-slate-400" title={document.fileName}>
            {document.fileName}
          </p>
        </header>

        {/* Cuerpo con scroll interno oscuro */}
        <div
          ref={drawerBodyRef}
          className="flex-1 space-y-5 overflow-y-auto px-5 py-5 sm:px-6"
        >
          {/* Stepper de 5 pasos y barra técnica FinOps */}
          <section
            aria-label="Estado del pipeline y telemetría del documento"
            className="finops-card overflow-hidden divide-y divide-border-subtle"
          >
            <div className="px-4 py-3.5">
              <div className="grid grid-cols-5">
                {stepper.steps.map((step, index) => (
                  <div key={step.key} className="relative flex flex-col items-center gap-1.5 text-center">
                    {index > 0 ? (
                      <span
                        aria-hidden="true"
                        className={`absolute right-1/2 top-2.5 h-px w-full ${getStepConnectorClass(step.state)}`}
                      />
                    ) : null}
                    {renderDrawerStepCircle(step, stepper.finalVariant)}
                    <span
                      className={`px-1 text-[11px] leading-tight ${
                        step.state === 'active'
                          ? 'font-semibold text-accent-cyan'
                          : step.state === 'failed'
                            ? 'font-semibold text-status-critical'
                            : step.state === 'skipped'
                              ? 'text-slate-400 line-through'
                              : step.state === 'complete'
                                ? 'font-medium text-slate-200'
                                : 'text-slate-400'
                      }`}
                    >
                      {step.label}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <dl className="grid grid-cols-2 divide-y divide-border-subtle bg-canvas/35 text-xs sm:grid-cols-5 sm:divide-x sm:divide-y-0">
              <div className="px-3 py-2.5 odd:border-r odd:border-border-subtle sm:odd:border-r-0">
                <dt className="flex items-center gap-1 text-[11px] font-medium text-slate-400">
                  <Hash className="h-3 w-3 text-slate-400" aria-hidden="true" />
                  <span>SHA-256</span>
                </dt>
                <dd className="mt-1 flex items-center justify-between gap-1.5">
                  <span
                    className="truncate font-mono text-[11px] tabular-nums text-slate-200"
                    title={document.fileHash ?? undefined}
                  >
                    {formatShortHash(document.fileHash, 10)}
                  </span>
                  {normalizedFileHash ? (
                    <button
                      type="button"
                      onClick={() => {
                        void handleCopyFileHash();
                      }}
                      aria-label={
                        copiedHash ? 'Hash SHA-256 copiado' : 'Copiar SHA-256 completo'
                      }
                      title={copiedHash ? 'Copiado' : 'Copiar SHA-256'}
                      className={`inline-flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/70 cursor-pointer ${
                        copiedHash
                          ? 'border-status-ok/40 bg-status-ok/15 text-status-ok'
                          : 'border-border-strong bg-surface-elevated text-slate-300 hover:border-accent-cyan/50 hover:text-white'
                      }`}
                    >
                      {copiedHash ? (
                        <>
                          <Check className="h-2.5 w-2.5" aria-hidden="true" />
                          <span>Copiado</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-2.5 w-2.5" aria-hidden="true" />
                          <span className="sr-only sm:not-sr-only">Copiar</span>
                        </>
                      )}
                    </button>
                  ) : null}
                </dd>
              </div>

              <div className="px-3 py-2.5">
                <dt className="text-[11px] font-medium text-slate-400">Motor OCR</dt>
                <dd
                  className="mt-1 truncate font-mono text-[11px] text-slate-200"
                  title={document.extractionEngine ?? undefined}
                >
                  {document.extractionEngine?.trim() || '—'}
                </dd>
              </div>

              <div className="px-3 py-2.5 odd:border-r odd:border-border-subtle sm:odd:border-r-0">
                <dt className="flex items-center gap-1 text-[11px] font-medium text-slate-400">
                  <Cpu className="h-3 w-3 text-slate-400" aria-hidden="true" />
                  <span>Modelo IA</span>
                </dt>
                <dd
                  className="mt-1 truncate font-mono text-[11px] text-slate-200"
                  title={document.modelUsed ?? undefined}
                >
                  {document.modelUsed?.trim() || '—'}
                </dd>
              </div>

              <div className="px-3 py-2.5">
                <dt className="flex items-center gap-1 text-[11px] font-medium text-slate-400">
                  <Clock className="h-3 w-3 text-slate-400" aria-hidden="true" />
                  <span>Latencia</span>
                </dt>
                <dd className="mt-1 font-mono text-[11px] tabular-nums text-slate-200">
                  {formatLatencyMs(document.processingMs)}
                </dd>
              </div>

              <div className="col-span-2 px-3 py-2.5 sm:col-span-1">
                <dt className="text-[11px] font-medium text-slate-400">Costo IA</dt>
                <dd className="mt-1 font-mono text-[11px] font-semibold tabular-nums text-accent-cyan">
                  {formatAiCostUsd(document.estimatedAiCostUsd)}
                </dd>
              </div>
            </dl>
          </section>

          {/* Alerta de Duplicado */}
          {document.status === 'FLAGGED_DUPLICATE' || document.cacheHit === true ? (
            <section
              aria-label="Alerta de documento duplicado"
              className="rounded-xl border border-status-critical/40 bg-status-critical/10 p-4"
            >
              <div className="flex items-start gap-3">
                <DatabaseZap
                  className="mt-0.5 h-5 w-5 shrink-0 text-status-critical"
                  aria-hidden="true"
                />
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-rose-100">
                      Duplicado interceptado por caché SHA-256
                    </h3>
                    <span className="badge-ok font-mono tabular-nums">Costo IA $0.0000 USD</span>
                  </div>
                  <p className="text-xs leading-relaxed text-rose-100/90">
                    {document.summary?.trim() ||
                      'Este archivo coincide byte a byte con un documento previo y fue bloqueado antes de invocar Amazon Textract o Amazon Bedrock.'}
                  </p>
                  {document.duplicateOfDocumentId ? (
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() => onOpenDocument(document.duplicateOfDocumentId as string)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-status-critical/40 bg-surface px-3 py-1.5 text-xs font-semibold text-rose-100 transition-colors hover:border-accent-cyan/50 hover:text-accent-cyan focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/70 cursor-pointer"
                      >
                        <FileSearch className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          Abrir documento original
                          {duplicateOriginal ? `: ${duplicateOriginal.title}` : ''}
                        </span>
                      </button>
                    </div>
                  ) : null}
                </div>
              </div>
            </section>
          ) : null}

          {/* Comparativa Contrato Pactado vs Factura Cobrada */}
          {overchargeComparison !== null ? (
            <section
              aria-labelledby="overcharge-comparison-heading"
              className="finops-card overflow-hidden divide-y divide-border-subtle border-status-critical/40"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                <div className="flex items-center gap-2">
                  <Scale className="h-4 w-4 text-status-critical" aria-hidden="true" />
                  <h3
                    id="overcharge-comparison-heading"
                    className="text-sm font-semibold text-slate-50"
                  >
                    Comparativa Contrato Pactado vs. Factura Cobrada
                  </h3>
                </div>
                <span className="badge-critical font-mono tabular-nums">
                  {overchargeComparison.differenceUsd > 0 ? '+' : ''}
                  {formatCurrencyUsd(overchargeComparison.differenceUsd, overchargeComparison.currency)}{' '}
                  ({overchargeComparison.differencePercent > 0 ? '+' : ''}
                  {overchargeComparison.differencePercent.toFixed(2)}%)
                </span>
              </div>

              <div className="grid grid-cols-1 divide-y divide-border-subtle sm:grid-cols-2 sm:divide-x sm:divide-y-0">
                <div className="bg-status-ok/5 p-4">
                  <p className="text-xs font-medium text-status-ok">
                    Tope Pactado en Contrato
                  </p>
                  <p className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-emerald-100">
                    {formatCurrencyUsd(
                      overchargeComparison.contractCapUsd,
                      overchargeComparison.currency,
                    )}
                  </p>
                  <p className="mt-1 truncate text-xs text-slate-300">
                    {overchargeComparison.contractTitle}
                  </p>
                </div>

                <div className="bg-status-critical/5 p-4">
                  <p className="text-xs font-medium text-status-critical">
                    Monto Cobrado en Factura
                  </p>
                  <p className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-rose-100">
                    {formatCurrencyUsd(
                      overchargeComparison.invoiceTotalUsd,
                      overchargeComparison.currency,
                    )}
                  </p>
                  <p className="mt-1 truncate text-xs text-slate-300">
                    {document.invoiceNumber?.trim()
                      ? `Factura ${document.invoiceNumber}`
                      : document.fileName}
                  </p>
                </div>
              </div>

              {(() => {
                const baseline = Math.max(
                  overchargeComparison.contractCapUsd,
                  overchargeComparison.invoiceTotalUsd,
                  1,
                );
                const capPct = Math.min(
                  100,
                  Math.max(4, Math.round((overchargeComparison.contractCapUsd / baseline) * 100)),
                );
                const invoicePct = Math.min(
                  100,
                  Math.max(4, Math.round((overchargeComparison.invoiceTotalUsd / baseline) * 100)),
                );

                return (
                  <div className="space-y-3 bg-canvas/35 px-4 py-3.5">
                    <div className="space-y-2">
                      <div className="space-y-1">
                        <div className="flex justify-between text-xs text-slate-300">
                          <span>Tope mensual autorizado</span>
                          <span className="font-mono tabular-nums text-status-ok">100%</span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-elevated">
                          <div
                            className="h-full rounded-full bg-status-ok"
                            style={{ width: `${capPct}%` }}
                          />
                        </div>
                      </div>

                      <div className="space-y-1">
                        <div className="flex justify-between text-xs text-slate-300">
                          <span>Total facturado</span>
                          <span className="font-mono tabular-nums text-status-critical">
                            +{overchargeComparison.differencePercent.toFixed(2)}% exceso
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-elevated">
                          <div
                            className="h-full rounded-full bg-status-critical"
                            style={{ width: `${invoicePct}%` }}
                          />
                        </div>
                      </div>
                    </div>

                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => onOpenDocument(overchargeComparison.contractDocumentId)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-accent-cyan/40 bg-accent-cyan/10 px-3 py-1.5 text-xs font-semibold text-sky-100 transition-colors hover:bg-accent-cyan/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/70 cursor-pointer"
                      >
                        <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Abrir contrato relacionado</span>
                      </button>
                    </div>
                  </div>
                );
              })()}
            </section>
          ) : null}

          {/* Vista previa S3 */}
          <section aria-labelledby="s3-preview-heading" className="finops-card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle px-4 py-3">
              <div className="flex items-center gap-2">
                <FileSearch className="h-4 w-4 text-accent-cyan" aria-hidden="true" />
                <h3 id="s3-preview-heading" className="text-sm font-semibold text-slate-100">
                  Vista Previa Segura (Amazon S3)
                </h3>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={reloadPreview}
                  disabled={isPreviewLoading}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border-strong bg-surface-elevated px-2.5 py-1 text-xs font-medium text-slate-300 transition-colors hover:border-accent-cyan/40 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/70 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-3 w-3 ${isPreviewLoading ? 'motion-safe:animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  <span>Recargar</span>
                </button>

                {previewUrl ? (
                  <a
                    href={previewUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-accent-cyan/40 bg-accent-cyan/10 px-2.5 py-1 text-xs font-medium text-accent-cyan transition-colors hover:bg-accent-cyan/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/70"
                  >
                    <span>Abrir en pestaña nueva</span>
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                ) : null}
              </div>
            </div>

            <div className="p-4">
              {isPreviewLoading ? (
                <div className="flex h-52 flex-col items-center justify-center gap-2 rounded-lg border border-border-subtle bg-canvas text-xs text-slate-400">
                  <Loader2
                    className="h-5 w-5 motion-safe:animate-spin text-accent-cyan"
                    aria-hidden="true"
                  />
                  <span>Generando URL firmada desde Amazon S3...</span>
                </div>
              ) : previewError ? (
                <div
                  role="alert"
                  className="flex flex-col items-start gap-3 rounded-lg border border-status-warn/40 bg-status-warn/10 p-4 text-xs text-amber-100"
                >
                  <div className="flex items-start gap-2">
                    <AlertTriangle
                      className="mt-0.5 h-4 w-4 shrink-0 text-status-warn"
                      aria-hidden="true"
                    />
                    <p className="leading-relaxed">{previewError}</p>
                  </div>
                  <button
                    type="button"
                    onClick={reloadPreview}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-status-warn/45 bg-surface px-3 py-1.5 text-xs font-semibold text-status-warn transition-colors hover:bg-surface-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/70 cursor-pointer"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    Reintentar vista previa
                  </button>
                </div>
              ) : previewUrl ? (
                previewKind === 'image' && !imageRenderFailed ? (
                  <div className="overflow-hidden rounded-lg border border-border-subtle bg-canvas p-2">
                    <img
                      src={previewUrl}
                      alt={`Vista previa de ${document.title}`}
                      onError={() => setImageRenderFailed(true)}
                      className="mx-auto max-h-80 w-full rounded object-contain"
                    />
                  </div>
                ) : previewKind === 'pdf' ? (
                  <div className="overflow-hidden rounded-lg border border-border-subtle bg-canvas">
                    <iframe
                      src={previewUrl}
                      title={`Vista previa PDF de ${document.title}`}
                      className="h-80 w-full"
                    />
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-border-subtle bg-canvas p-6 text-center text-xs text-slate-400">
                    <FileText className="h-6 w-6 text-slate-400" aria-hidden="true" />
                    <p>
                      {imageRenderFailed
                        ? 'No se pudo renderizar la imagen directamente en el navegador.'
                        : 'Vista previa incrustada no disponible para este formato.'}
                    </p>
                    <a
                      href={previewUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-accent-cyan hover:underline"
                    >
                      <span>Abrir archivo en pestaña nueva</span>
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  </div>
                )
              ) : (
                <p className="text-xs text-slate-400">Vista previa S3 no disponible.</p>
              )}
            </div>
          </section>

          {/* Datos extraídos y resumen */}
          <section aria-labelledby="extracted-data-heading" className="finops-card overflow-hidden">
            <div className="border-b border-border-subtle px-4 py-3">
              <h3 id="extracted-data-heading" className="text-sm font-semibold text-slate-100">
                Datos Extraídos y Resumen Ejecutivo
              </h3>
            </div>

            <dl className="grid grid-cols-1 border-b border-border-subtle text-xs sm:grid-cols-2">
              <div className="border-b border-border-subtle p-3.5 sm:border-r">
                <dt className="text-xs font-medium text-slate-400">Proveedor</dt>
                <dd className="mt-1 font-medium text-slate-100">
                  {document.vendorName?.trim() || '—'}
                </dd>
                {document.vendorNormalized?.trim() ? (
                  <dd className="mt-0.5 font-mono text-[11px] text-slate-400">
                    Canónico: {document.vendorNormalized}
                  </dd>
                ) : null}
              </div>

              <div className="border-b border-border-subtle p-3.5">
                <dt className="text-xs font-medium text-slate-400">Monto total e impuestos</dt>
                <dd className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-50">
                  {formatCurrencyUsd(document.totalAmount, document.currency)}
                </dd>
                <dd className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-400">
                  Impuestos: {formatCurrencyUsd(document.taxAmount, document.currency)}
                </dd>
              </div>

              <div className="border-b border-border-subtle p-3.5 sm:border-r">
                <dt className="text-xs font-medium text-slate-400">Número de factura / Folio</dt>
                <dd className="mt-1 font-mono tabular-nums text-slate-100">
                  {document.invoiceNumber?.trim() || '—'}
                </dd>
              </div>

              <div className="border-b border-border-subtle p-3.5">
                <dt className="text-xs font-medium text-slate-400">Fechas (Emisión / Vencimiento)</dt>
                <dd className="mt-1 font-mono tabular-nums text-slate-100">
                  {formatDateEs(document.issueDate)} · {formatDateEs(document.dueDate)}
                </dd>
              </div>

              <div className="border-b border-border-subtle p-3.5 sm:border-b-0 sm:border-r">
                <dt className="text-xs font-medium text-slate-400">Tope mensual contractual</dt>
                <dd className="mt-1 font-mono font-semibold tabular-nums text-status-ok">
                  {formatCurrencyUsd(document.contractMonthlyCap, document.currency)}
                </dd>
              </div>

              <div className="p-3.5">
                <dt className="text-xs font-medium text-slate-400">Fecha de renovación</dt>
                <dd className="mt-1 font-mono tabular-nums text-slate-100">
                  {formatDateEs(document.renewalDate)}
                </dd>
              </div>
            </dl>

            <div className="px-4 py-3.5">
              <p className="text-xs font-semibold text-slate-300">Resumen de Auditoría IA</p>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-200">
                {document.summary?.trim() ||
                  'El pipeline está procesando este documento; el resumen ejecutivo aparecerá automáticamente al concluir Bedrock.'}
              </p>
              {extractedTokens ? (
                <p className="mt-2 font-mono text-[11px] tabular-nums text-slate-400">
                  Tokens consumidos: {formatTokenCount(extractedTokens.inputTokens)} entrada ·{' '}
                  {formatTokenCount(extractedTokens.outputTokens)} salida
                </p>
              ) : null}
            </div>

            {lineItems.length > 0 || document.rawTextPreview?.trim() ? (
              <details className="border-t border-border-subtle bg-canvas/30 px-4 py-3 text-xs">
                <summary className="cursor-pointer font-medium text-slate-300 transition-colors hover:text-accent-cyan focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/70">
                  Ver partidas OCR y texto extraído ({lineItems.length} partidas)
                </summary>
                <div className="mt-3 space-y-3">
                  {lineItems.length > 0 ? (
                    <ul className="divide-y divide-border-subtle overflow-hidden rounded-lg border border-border-subtle bg-canvas/60">
                      {lineItems.map((item, idx) => (
                        <li
                          key={`${item.description}-${idx}`}
                          className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                        >
                          <span className="text-slate-200">
                            {item.description}
                            {item.quantity ? (
                              <span className="ml-2 font-mono text-[11px] text-slate-400">
                                (Cant: {item.quantity})
                              </span>
                            ) : null}
                          </span>
                          <span className="font-mono tabular-nums text-slate-100">
                            {formatCurrencyUsd(item.price ?? item.unitPrice, document.currency)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : null}

                  {document.rawTextPreview?.trim() ? (
                    <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded-lg border border-border-subtle bg-canvas p-3 font-mono text-[11px] leading-relaxed text-slate-300">
                      {document.rawTextPreview}
                    </pre>
                  ) : null}
                </div>
              </details>
            ) : null}
          </section>

          {/* Hallazgos de Auditoría */}
          <section aria-labelledby="findings-heading" className="finops-card overflow-hidden">
            <div className="flex items-center justify-between gap-2 border-b border-border-subtle px-4 py-3">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-status-warn" aria-hidden="true" />
                <h3 id="findings-heading" className="text-sm font-semibold text-slate-100">
                  Hallazgos de Auditoría
                </h3>
              </div>
              <span className="badge-neutral font-mono tabular-nums">
                {docFindings.length}
              </span>
            </div>

            {docFindings.length === 0 ? (
              <p className="px-4 py-4 text-xs text-slate-400">
                {stepper.isProcessing
                  ? 'El análisis de Amazon Bedrock aún está en curso.'
                  : 'No se detectaron hallazgos de riesgo ni discrepancias para este documento.'}
              </p>
            ) : (
              <ul className="divide-y divide-border-subtle">
                {docFindings.map((finding) => {
                  const findingVariant = getRiskBadgeVariant(finding.severity);
                  const hasImpact =
                    typeof finding.estimatedImpactUsd === 'number' &&
                    Number.isFinite(finding.estimatedImpactUsd) &&
                    finding.estimatedImpactUsd > 0;

                  return (
                    <li key={finding.id} className="space-y-2.5 px-4 py-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={VARIANT_BADGE_CLASSES[findingVariant]}>
                            {getRiskLevelLabel(finding.severity)}
                          </span>
                          <span className="badge-neutral">
                            {getFindingCategoryLabel(finding.category)}
                          </span>
                        </div>
                        {hasImpact ? (
                          <span className="font-mono text-xs font-semibold tabular-nums text-status-critical">
                            Impacto: {formatCurrencyUsd(finding.estimatedImpactUsd, document.currency)}
                          </span>
                        ) : null}
                      </div>

                      <h4 className="text-sm font-semibold text-slate-50">{finding.title}</h4>
                      <p className="text-xs leading-relaxed text-slate-300">
                        {finding.explanation}
                      </p>

                      {finding.evidenceQuote?.trim() ? (
                        <blockquote className="rounded-lg border border-border-subtle bg-canvas/70 px-3 py-2 font-mono text-[11px] leading-relaxed text-slate-300">
                          {finding.evidenceQuote}
                        </blockquote>
                      ) : null}

                      {finding.recommendedAction?.trim() ? (
                        <p className="text-xs text-accent-cyan">
                          <span className="font-semibold">Acción recomendada:</span>{' '}
                          {finding.recommendedAction}
                        </p>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Bitácora Cronológica AuditEvent */}
          <section aria-labelledby="audit-events-heading" className="finops-card overflow-hidden">
            <div className="flex items-center justify-between gap-2 border-b border-border-subtle px-4 py-3">
              <div className="flex items-center gap-2">
                <History className="h-4 w-4 text-accent-indigo" aria-hidden="true" />
                <h3 id="audit-events-heading" className="text-sm font-semibold text-slate-100">
                  Bitácora Cronológica (AuditEvent)
                </h3>
              </div>

              <button
                type="button"
                onClick={reloadEvents}
                disabled={isEventsLoading}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border-strong bg-surface-elevated px-2.5 py-1 text-xs font-medium text-slate-300 transition-colors hover:border-accent-cyan/40 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/70 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3 w-3 ${isEventsLoading ? 'motion-safe:animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>Recargar</span>
              </button>
            </div>

            {isEventsLoading && auditEvents.length === 0 ? (
              <div className="flex items-center gap-2 px-4 py-4 text-xs text-slate-400">
                <Loader2
                  className="h-3.5 w-3.5 motion-safe:animate-spin text-accent-cyan"
                  aria-hidden="true"
                />
                <span>Consultando eventos en AWS AppSync...</span>
              </div>
            ) : eventsError ? (
              <div className="p-4">
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-status-warn/40 bg-status-warn/10 px-3.5 py-3 text-xs text-amber-100"
                >
                  <AlertTriangle
                    className="mt-0.5 h-4 w-4 shrink-0 text-status-warn"
                    aria-hidden="true"
                  />
                  <span>{eventsError}</span>
                </div>
              </div>
            ) : auditEvents.length === 0 ? (
              <p className="px-4 py-4 text-xs text-slate-400">
                Sin eventos de auditoría registrados todavía para este documento.
              </p>
            ) : (
              <ol className="divide-y divide-border-subtle">
                {auditEvents.map((eventItem) => (
                  <li key={eventItem.id} className="px-4 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 text-xs font-semibold text-slate-100">
                        <span
                          aria-hidden="true"
                          className="h-2 w-2 shrink-0 rounded-full bg-accent-indigo"
                        />
                        <span>{getAuditActionLabel(eventItem.action)}</span>
                      </span>
                      <span className="font-mono text-[11px] tabular-nums text-slate-400">
                        {formatDateTimeEs(eventItem.createdAt)}
                      </span>
                    </div>

                    <p className="mt-1 pl-4 text-xs text-slate-400">
                      <span className="font-medium text-slate-300">{eventItem.actorEmail}</span>{' '}
                      <span aria-hidden="true">·</span>{' '}
                      <span>{getActorRoleLabel(eventItem.actorRole)}</span>
                    </p>

                    {eventItem.details?.trim() ? (
                      <p className="mt-1.5 pl-4 text-xs leading-relaxed text-slate-300">
                        {eventItem.details}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ol>
            )}
          </section>

          {/* Decisión Financiera RBAC */}
          <section aria-labelledby="rbac-approval-heading" className="finops-card overflow-hidden">
            <div className="flex items-center justify-between gap-2 border-b border-border-subtle px-4 py-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-accent-indigo" aria-hidden="true" />
                <h3 id="rbac-approval-heading" className="text-sm font-semibold text-slate-100">
                  Decisión Financiera RBAC
                </h3>
              </div>
              <span className="badge-indigo font-mono">FINANCE_APPROVER</span>
            </div>

            <div className="space-y-4 p-4">
              {hasRecordedReview ? (
                <div className="space-y-1.5 rounded-lg border border-border-subtle bg-canvas/50 p-3.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-slate-100">
                      Decisión registrada: {getDocumentStatusLabel(document.status)}
                    </span>
                    {document.reviewedAt ? (
                      <span className="font-mono text-[11px] tabular-nums text-slate-400">
                        {formatDateTimeEs(document.reviewedAt)}
                      </span>
                    ) : null}
                  </div>
                  {document.reviewedByEmail ? (
                    <p className="text-slate-300">
                      Revisado por:{' '}
                      <span className="font-mono text-slate-100">{document.reviewedByEmail}</span>
                    </p>
                  ) : null}
                  {document.reviewComment ? (
                    <p className="rounded border border-border-subtle bg-canvas px-2.5 py-2 text-slate-200">
                      {document.reviewComment}
                    </p>
                  ) : null}
                </div>
              ) : null}

              {approvalPanelState.kind === 'locked_rbac' ? (
                <div className="rounded-lg border border-accent-indigo/35 bg-accent-indigo/10 p-3.5">
                  <div className="flex items-start gap-3">
                    <Lock
                      className="mt-0.5 h-4 w-4 shrink-0 text-accent-indigo"
                      aria-hidden="true"
                    />
                    <div className="space-y-1 text-xs">
                      <p className="font-semibold text-indigo-100">
                        Aprobación bloqueada para el rol Operador
                      </p>
                      <p className="leading-relaxed text-indigo-100/90">
                        {approvalPanelState.reason}
                      </p>
                    </div>
                  </div>
                </div>
              ) : null}

              {approvalPanelState.kind === 'not_allowed' ? (
                <div className="rounded-lg border border-border-subtle bg-canvas/50 px-3.5 py-3 text-xs text-slate-300">
                  {approvalPanelState.reason}
                </div>
              ) : null}

              {approvalPanelState.kind === 'ready' ? (
                <div className="space-y-3">
                  {approvalPanelState.helperText ? (
                    <div className="flex items-start gap-2 rounded-lg border border-status-warn/35 bg-status-warn/10 px-3.5 py-2.5 text-xs text-amber-100">
                      <AlertTriangle
                        className="mt-0.5 h-4 w-4 shrink-0 text-status-warn"
                        aria-hidden="true"
                      />
                      <span>{approvalPanelState.helperText}</span>
                    </div>
                  ) : null}
                  {submitError ? (
                    <div
                      role="alert"
                      className="flex items-start gap-2 rounded-lg border border-status-critical/40 bg-status-critical/10 px-3.5 py-2.5 text-xs text-rose-100"
                    >
                      <AlertCircle
                        className="mt-0.5 h-4 w-4 shrink-0 text-status-critical"
                        aria-hidden="true"
                      />
                      <span>{submitError}</span>
                    </div>
                  ) : null}

                  {submitSuccess ? (
                    <div
                      role="status"
                      className="flex items-start gap-2 rounded-lg border border-status-ok/40 bg-status-ok/10 px-3.5 py-2.5 text-xs text-emerald-100"
                    >
                      <CheckCircle2
                        className="mt-0.5 h-4 w-4 shrink-0 text-status-ok"
                        aria-hidden="true"
                      />
                      <span>{submitSuccess}</span>
                    </div>
                  ) : null}

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="approval-comment-textarea"
                        className="text-xs font-medium text-slate-200"
                      >
                        Comentario de auditoría financiera (obligatorio)
                      </label>
                      <span className="font-mono text-[11px] tabular-nums text-slate-400">
                        {comment.length}/{MAX_COMMENT_LENGTH}
                      </span>
                    </div>
                    <textarea
                      id="approval-comment-textarea"
                      rows={3}
                      maxLength={MAX_COMMENT_LENGTH}
                      disabled={submittingDecision !== null}
                      value={comment}
                      onChange={(event) => {
                        setComment(event.target.value);
                        if (commentError) {
                          setCommentError(null);
                        }
                      }}
                      placeholder="Justifica la aprobación o rechazo (ej. Sobrecobro de +$350.00 USD respecto al contrato vigente)..."
                      className="w-full rounded-lg border border-border-strong bg-canvas px-3 py-2 text-xs text-slate-100 placeholder:text-slate-400 focus:border-accent-cyan focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/70 disabled:opacity-60"
                    />
                    {commentError ? (
                      <p role="alert" className="text-xs text-status-critical">
                        {commentError}
                      </p>
                    ) : null}
                  </div>

                  <div className="flex flex-col gap-2.5 sm:flex-row">
                    {approvalPanelState.allowApprove ? (
                      <button
                        type="button"
                        disabled={submittingDecision !== null}
                        onClick={() => void handleApprovalSubmit('APPROVED')}
                        className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg border border-status-ok/45 bg-status-ok/15 px-4 py-2.5 text-xs font-semibold text-emerald-100 transition-colors hover:bg-status-ok/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/70 cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {submittingDecision === 'APPROVED' ? (
                          <>
                            <Loader2
                              className="h-4 w-4 motion-safe:animate-spin"
                              aria-hidden="true"
                            />
                            <span>Aprobando...</span>
                          </>
                        ) : (
                          <>
                            <CheckCircle2 className="h-4 w-4 text-status-ok" aria-hidden="true" />
                            <span>Aprobar documento</span>
                          </>
                        )}
                      </button>
                    ) : null}

                    {approvalPanelState.allowReject ? (
                      <button
                        type="button"
                        disabled={submittingDecision !== null}
                        onClick={() => void handleApprovalSubmit('REJECTED')}
                        className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg border border-status-critical/45 bg-status-critical/15 px-4 py-2.5 text-xs font-semibold text-rose-100 transition-colors hover:bg-status-critical/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/70 cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {submittingDecision === 'REJECTED' ? (
                          <>
                            <Loader2
                              className="h-4 w-4 motion-safe:animate-spin"
                              aria-hidden="true"
                            />
                            <span>Rechazando...</span>
                          </>
                        ) : (
                          <>
                            <XCircle
                              className="h-4 w-4 text-status-critical"
                              aria-hidden="true"
                            />
                            <span>Rechazar documento</span>
                          </>
                        )}
                      </button>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </div>
          </section>
        </div>
      </section>
    </div>
  );
}
