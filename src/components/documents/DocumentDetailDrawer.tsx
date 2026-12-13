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
  Copy,
  DatabaseZap,
  ExternalLink,
  FileSearch,
  FileText,
  History,
  Loader2,
  Lock,
  RefreshCw,
  Scale,
  ShieldCheck,
  SkipForward,
  X,
  XCircle,
} from 'lucide-react';
import { useDocumentDetail } from '../../hooks/useDocumentDetail';
import { getDataClient } from '../../lib/amplifyClient';
import {
  buildOverchargeComparison,
  getActorRoleLabel,
  getApprovalPanelState,
  getAuditActionLabel,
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
type InspectorTabKey = 'audit' | 'data' | 'events' | 'preview';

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
const DRAWER_EXIT_DURATION_MS = 200;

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
 * Inspector Split-Screen de detalle documental: vista previa S3 y telemetría a la izquierda,
 * pestañas Auditoría / Datos OCR / Bitácora a la derecha y footer sticky de Decisión RBAC.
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
  const closeTimerRef = useRef<number | null>(null);

  const [renderedDoc, setRenderedDoc] = useState<DocOpsDocument | null>(document);
  const [isVisible, setIsVisible] = useState(document !== null);
  const [activeTab, setActiveTab] = useState<InspectorTabKey>('audit');

  const [comment, setComment] = useState('');
  const [commentError, setCommentError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);
  const [submittingDecision, setSubmittingDecision] = useState<ApprovalDecision | null>(null);
  const [imageRenderFailed, setImageRenderFailed] = useState(false);
  const [copiedHash, setCopiedHash] = useState(false);

  useEffect(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }

    if (document !== null) {
      setRenderedDoc(document);
      const frame = window.requestAnimationFrame(() => {
        setIsVisible(true);
      });
      return () => window.cancelAnimationFrame(frame);
    }

    setIsVisible(false);
    if (renderedDoc !== null) {
      closeTimerRef.current = window.setTimeout(() => {
        closeTimerRef.current = null;
        setRenderedDoc(null);
      }, DRAWER_EXIT_DURATION_MS);
    }

    return undefined;
  }, [document, renderedDoc]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, []);

  const targetDoc = document ?? renderedDoc;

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
  } = useDocumentDetail(targetDoc);

  const documentId = targetDoc?.id ?? null;
  activeDocumentIdRef.current = document?.id ?? null;

  useEffect(() => {
    setActiveTab('audit');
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

  // Gestión de foco accesible al abrir/cerrar
  const isOpen = document !== null;
  useEffect(() => {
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
  }, [isOpen]);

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

  // Cierre con Escape y bloqueo de scroll de fondo mientras esté abierto
  useEffect(() => {
    if (!isOpen) {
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
  }, [isOpen, onClose]);

  const docFindings = useMemo(() => {
    if (!targetDoc) {
      return [];
    }
    return findings
      .filter((item) => item.documentId === targetDoc.id)
      .slice()
      .sort((a, b) => {
        const rankDiff = getSeverityRank(a.severity) - getSeverityRank(b.severity);
        if (rankDiff !== 0) {
          return rankDiff;
        }
        return (b.createdAt ?? '').localeCompare(a.createdAt ?? '');
      });
  }, [targetDoc, findings]);

  const parsedExtracted = useMemo(
    () => (targetDoc ? parseExtractedJson(targetDoc.extractedJson) : null),
    [targetDoc],
  );

  const lineItems = useMemo(() => extractLineItemsFromJson(parsedExtracted), [parsedExtracted]);
  const extractedTokens = useMemo(
    () => extractTokensFromJson(parsedExtracted),
    [parsedExtracted],
  );

  const overchargeComparison = useMemo(() => {
    if (!targetDoc) {
      return null;
    }
    return buildOverchargeComparison(targetDoc, docFindings, documents);
  }, [targetDoc, docFindings, documents]);

  if (targetDoc === null) {
    return null;
  }

  const stepper = buildPipelineStepper(targetDoc.status, targetDoc.summary);
  const riskVariant = getRiskBadgeVariant(targetDoc.riskLevel);
  const approvalPanelState = getApprovalPanelState(role, targetDoc.status);
  const riskScore =
    typeof targetDoc.riskScore === 'number' && Number.isFinite(targetDoc.riskScore)
      ? Math.round(targetDoc.riskScore)
      : null;

  const duplicateOriginal = targetDoc.duplicateOfDocumentId
    ? documents.find((item) => item.id === targetDoc.duplicateOfDocumentId) ?? null
    : null;

  const hasRecordedReview = Boolean(
    targetDoc.reviewedByEmail?.trim() ||
      targetDoc.reviewComment?.trim() ||
      targetDoc.reviewedAt?.trim(),
  );

  const normalizedFileHash = targetDoc.fileHash?.trim() ?? '';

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

    const targetDocumentId = targetDoc.id;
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
        `Documento ${actionText} en AppSync y notificación enviada por Amazon SNS.`,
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

  const renderPreviewPanelContent = (compactHeight: boolean): ReactElement => (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle px-4 py-2.5">
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-200">
          <FileSearch className="h-3.5 w-3.5 text-accent-cyan" aria-hidden="true" />
          <span>Documento original (Amazon S3)</span>
        </span>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={reloadPreview}
            disabled={isPreviewLoading}
            className="finops-press inline-flex items-center gap-1 rounded-md border border-border-strong bg-surface-elevated px-2.5 py-1 text-xs font-medium text-slate-300 hover:text-white cursor-pointer disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3 w-3 ${isPreviewLoading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>Recargar</span>
          </button>

          {previewUrl ? (
            <a
              href={previewUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="finops-press inline-flex items-center gap-1 rounded-md border border-accent-cyan/40 bg-accent-cyan/10 px-2.5 py-1 text-xs font-medium text-sky-200 hover:bg-accent-cyan/20"
            >
              <span>Abrir</span>
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
          ) : null}
        </div>
      </div>

      <div
        className={`flex-1 overflow-auto p-4 ${
          compactHeight ? 'min-h-[260px]' : 'min-h-[300px]'
        }`}
      >
        {isPreviewLoading ? (
          <div className="flex h-full min-h-[220px] flex-col items-center justify-center gap-2 rounded-lg border border-border-subtle bg-canvas text-xs text-slate-400">
            <Loader2 className="h-5 w-5 animate-spin text-accent-cyan" aria-hidden="true" />
            <span>Generando URL firmada desde Amazon S3...</span>
          </div>
        ) : previewError ? (
          <div
            role="alert"
            className="flex flex-col items-start gap-3 rounded-lg border border-status-warn/40 bg-status-warn/10 p-4 text-xs text-amber-100"
          >
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-status-warn" aria-hidden="true" />
              <p className="leading-relaxed">{previewError}</p>
            </div>
            <button
              type="button"
              onClick={reloadPreview}
              className="finops-press inline-flex items-center gap-1.5 rounded-md border border-status-warn/45 bg-surface px-3 py-1.5 text-xs font-semibold text-amber-200 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reintentar vista previa</span>
            </button>
          </div>
        ) : previewUrl ? (
          previewKind === 'image' && !imageRenderFailed ? (
            <div className="flex h-full items-center justify-center rounded-lg border border-border-subtle bg-canvas p-2">
              <img
                src={previewUrl}
                alt={`Vista previa de ${targetDoc.title}`}
                onError={() => setImageRenderFailed(true)}
                className={`w-full rounded object-contain ${
                  compactHeight ? 'max-h-72' : 'max-h-[calc(100vh-20rem)]'
                }`}
              />
            </div>
          ) : previewKind === 'pdf' ? (
            <div className="h-full min-h-[320px] overflow-hidden rounded-lg border border-border-subtle bg-canvas">
              <iframe
                src={previewUrl}
                title={`Vista previa PDF de ${targetDoc.title}`}
                className="h-full min-h-[320px] w-full"
              />
            </div>
          ) : (
            <div className="flex h-full min-h-[200px] flex-col items-center justify-center gap-2 rounded-lg border border-border-subtle bg-canvas p-6 text-center text-xs text-slate-400">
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

      {/* Pie técnico unificado en grid 1px */}
      <dl className="grid shrink-0 grid-cols-2 gap-px border-t border-border-subtle bg-border-subtle text-xs">
        <div className="col-span-2 flex items-center justify-between gap-2 bg-surface px-4 py-2.5">
          <div>
            <dt className="text-[11px] font-medium text-slate-400">Huella SHA-256</dt>
            <dd
              className="mt-0.5 font-mono-nums text-xs text-slate-200"
              title={targetDoc.fileHash ?? undefined}
            >
              {formatShortHash(targetDoc.fileHash, 16)}
            </dd>
          </div>

          {normalizedFileHash ? (
            <button
              type="button"
              onClick={() => {
                void handleCopyFileHash();
              }}
              aria-label={copiedHash ? 'Hash SHA-256 copiado' : 'Copiar SHA-256 completo'}
              className={`finops-press inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium cursor-pointer ${
                copiedHash
                  ? 'border-status-ok/40 bg-status-ok/15 text-emerald-300'
                  : 'border-border-strong bg-surface-elevated text-slate-300 hover:text-white'
              }`}
            >
              {copiedHash ? (
                <>
                  <Check className="h-3 w-3" aria-hidden="true" />
                  <span>Copiado</span>
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" aria-hidden="true" />
                  <span>Copiar</span>
                </>
              )}
            </button>
          ) : null}
        </div>

        <div className="bg-surface px-4 py-2.5">
          <dt className="text-[11px] font-medium text-slate-400">Motor OCR</dt>
          <dd
            className="mt-0.5 truncate font-mono text-xs text-slate-200"
            title={targetDoc.extractionEngine ?? undefined}
          >
            {targetDoc.extractionEngine?.trim() || '—'}
          </dd>
        </div>

        <div className="bg-surface px-4 py-2.5">
          <dt className="text-[11px] font-medium text-slate-400">Modelo IA</dt>
          <dd
            className="mt-0.5 truncate font-mono text-xs text-slate-200"
            title={targetDoc.modelUsed ?? undefined}
          >
            {targetDoc.modelUsed?.trim() || '—'}
          </dd>
        </div>

        <div className="bg-surface px-4 py-2.5">
          <dt className="text-[11px] font-medium text-slate-400">Latencia</dt>
          <dd className="mt-0.5 font-mono-nums text-xs text-slate-200">
            {formatLatencyMs(targetDoc.processingMs)}
          </dd>
        </div>

        <div className="bg-surface px-4 py-2.5">
          <dt className="text-[11px] font-medium text-slate-400">Costo IA</dt>
          <dd className="mt-0.5 font-mono-nums text-xs font-semibold text-accent-cyan">
            {formatAiCostUsd(targetDoc.estimatedAiCostUsd)}
          </dd>
        </div>
      </dl>
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      {/* Backdrop */}
      <div
        aria-hidden="true"
        onClick={onClose}
        className={`drawer-backdrop fixed inset-0 bg-canvas/80 ${
          isVisible ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Inspector Split-Screen */}
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="drawer-document-title"
        data-state={isVisible ? 'open' : 'closing'}
        className={`drawer-sheet relative z-10 flex h-full w-full flex-col border-l border-border-strong bg-surface text-slate-100 shadow-2xl shadow-black/60 sm:max-w-2xl xl:max-w-5xl ${
          isVisible ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        {/* Header compacto */}
        <header className="shrink-0 border-b border-border-subtle bg-surface px-5 py-3.5">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  className={
                    targetDoc.documentType === 'CONTRACT' ? 'badge-indigo' : 'badge-cyan'
                  }
                >
                  {getDocumentTypeLabel(targetDoc.documentType)}
                </span>

                <span className={VARIANT_BADGE_CLASSES[stepper.finalVariant]}>
                  {getDocumentStatusLabel(targetDoc.status)}
                </span>

                <span className={VARIANT_BADGE_CLASSES[riskVariant]}>
                  Riesgo {getRiskLevelLabel(targetDoc.riskLevel)}
                  {riskScore !== null ? (
                    <span className="font-mono-nums">· {riskScore}/100</span>
                  ) : null}
                </span>
              </div>

              <h2
                id="drawer-document-title"
                className="truncate text-base font-semibold text-slate-50"
                title={targetDoc.title}
              >
                {targetDoc.title}
              </h2>

              <p className="truncate text-xs text-slate-400">
                {targetDoc.vendorName?.trim() || 'Proveedor por extraer'} ·{' '}
                <span className="font-mono">{targetDoc.fileName}</span>
              </p>
            </div>

            <button
              ref={closeButtonRef}
              type="button"
              onClick={onClose}
              aria-label="Cerrar panel de detalle"
              className="finops-press inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border-strong bg-surface-elevated text-slate-300 hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </header>

        {/* Cuerpo Split-Screen */}
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden xl:flex-row">
          {/* Izquierda: S3 + Telemetría en xl+ */}
          <aside
            aria-label="Documento original y telemetría"
            className="hidden xl:flex xl:w-[44%] xl:shrink-0 xl:flex-col xl:border-r xl:border-border-subtle xl:bg-canvas/45"
          >
            {renderPreviewPanelContent(false)}
          </aside>

          {/* Derecha: Stepper + Tabs + Contenido + Footer Sticky RBAC */}
          <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-surface">
            {/* Stepper compacto */}
            <div className="shrink-0 border-b border-border-subtle bg-canvas/30 px-5 py-3">
              <div className="grid grid-cols-5">
                {stepper.steps.map((step, index) => (
                  <div
                    key={step.key}
                    className="relative flex flex-col items-center gap-1 text-center"
                  >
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
                            ? 'font-semibold text-rose-300'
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

            {/* Tabs subrayadas */}
            <nav
              aria-label="Secciones de inspección"
              className="flex shrink-0 items-center gap-5 overflow-x-auto border-b border-border-subtle px-5 text-xs font-medium"
            >
              <button
                type="button"
                onClick={() => setActiveTab('audit')}
                className={`-mb-px shrink-0 border-b-2 py-2.5 transition-colors cursor-pointer ${
                  activeTab === 'audit'
                    ? 'border-accent-cyan text-slate-50'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                Auditoría y cruce
                {docFindings.length > 0 ? (
                  <span className="ml-1.5 font-mono-nums text-slate-300">
                    ({docFindings.length})
                  </span>
                ) : null}
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('data')}
                className={`-mb-px shrink-0 border-b-2 py-2.5 transition-colors cursor-pointer ${
                  activeTab === 'data'
                    ? 'border-accent-cyan text-slate-50'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                Datos y OCR
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('events')}
                className={`-mb-px shrink-0 border-b-2 py-2.5 transition-colors cursor-pointer ${
                  activeTab === 'events'
                    ? 'border-accent-cyan text-slate-50'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                Bitácora
                {auditEvents.length > 0 ? (
                  <span className="ml-1.5 font-mono-nums text-slate-300">
                    ({auditEvents.length})
                  </span>
                ) : null}
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('preview')}
                className={`-mb-px shrink-0 border-b-2 py-2.5 transition-colors xl:hidden cursor-pointer ${
                  activeTab === 'preview'
                    ? 'border-accent-cyan text-slate-50'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                Documento S3
              </button>
            </nav>

            {/* Contenido de pestaña con scroll independiente */}
            <div
              ref={drawerBodyRef}
              className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4"
            >
              {activeTab === 'audit' ? (
                <>
                  {/* Alerta de duplicado SHA-256 */}
                  {targetDoc.status === 'FLAGGED_DUPLICATE' || targetDoc.cacheHit === true ? (
                    <section
                      aria-label="Alerta de documento duplicado"
                      className="rounded-lg border border-status-critical/40 bg-status-critical/10 p-4"
                    >
                      <div className="flex items-start gap-3">
                        <DatabaseZap
                          className="mt-0.5 h-4 w-4 shrink-0 text-status-critical"
                          aria-hidden="true"
                        />
                        <div className="min-w-0 flex-1 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h3 className="text-sm font-semibold text-rose-100">
                              Duplicado interceptado por caché SHA-256
                            </h3>
                            <span className="badge-ok font-mono-nums">Costo IA $0.0000 USD</span>
                          </div>
                          <p className="text-xs leading-relaxed text-rose-100/90">
                            {targetDoc.summary?.trim() ||
                              'Archivo idéntico byte a byte a un documento previo; bloqueado antes de invocar Textract o Bedrock.'}
                          </p>
                          {targetDoc.duplicateOfDocumentId ? (
                            <button
                              type="button"
                              onClick={() =>
                                onOpenDocument(targetDoc.duplicateOfDocumentId as string)
                              }
                              className="finops-press inline-flex items-center gap-1.5 rounded-md border border-status-critical/40 bg-surface px-3 py-1.5 text-xs font-semibold text-rose-100 hover:border-accent-cyan/50 hover:text-accent-cyan cursor-pointer"
                            >
                              <FileSearch className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>
                                Abrir original
                                {duplicateOriginal ? `: ${duplicateOriginal.title}` : ''}
                              </span>
                            </button>
                          ) : null}
                        </div>
                      </div>
                    </section>
                  ) : null}

                  {/* Comparativa Contrato Pactado vs. Factura Cobrada */}
                  {overchargeComparison !== null ? (
                    <section
                      aria-labelledby="overcharge-comparison-heading"
                      className="finops-strip divide-y divide-border-subtle border-status-critical/40"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                        <div className="flex items-center gap-2">
                          <Scale className="h-4 w-4 text-status-critical" aria-hidden="true" />
                          <h3
                            id="overcharge-comparison-heading"
                            className="text-xs font-semibold text-slate-50 sm:text-sm"
                          >
                            Contrato Pactado vs. Factura Cobrada
                          </h3>
                        </div>
                        <span className="badge-critical font-mono-nums">
                          {overchargeComparison.differenceUsd > 0 ? '+' : ''}
                          {formatCurrencyUsd(
                            overchargeComparison.differenceUsd,
                            overchargeComparison.currency,
                          )}{' '}
                          ({overchargeComparison.differencePercent > 0 ? '+' : ''}
                          {overchargeComparison.differencePercent.toFixed(2)}%)
                        </span>
                      </div>

                      <div className="grid grid-cols-1 gap-px bg-border-subtle sm:grid-cols-2">
                        <div className="bg-surface px-4 py-3.5">
                          <p className="text-xs font-medium text-emerald-300">
                            Tope pactado en contrato
                          </p>
                          <p className="mt-1 font-mono-nums text-xl font-semibold text-slate-50">
                            {formatCurrencyUsd(
                              overchargeComparison.contractCapUsd,
                              overchargeComparison.currency,
                            )}
                          </p>
                          <p className="mt-0.5 truncate text-xs text-slate-400">
                            {overchargeComparison.contractTitle}
                          </p>
                        </div>

                        <div className="bg-surface px-4 py-3.5">
                          <p className="text-xs font-medium text-rose-300">
                            Monto cobrado en factura
                          </p>
                          <p className="mt-1 font-mono-nums text-xl font-semibold text-rose-200">
                            {formatCurrencyUsd(
                              overchargeComparison.invoiceTotalUsd,
                              overchargeComparison.currency,
                            )}
                          </p>
                          <p className="mt-0.5 truncate text-xs text-slate-400">
                            {targetDoc.invoiceNumber?.trim()
                              ? `Factura ${targetDoc.invoiceNumber}`
                              : targetDoc.fileName}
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
                          <div className="space-y-3 bg-canvas/45 px-4 py-3">
                            <div className="space-y-2">
                              <div className="space-y-1">
                                <div className="flex justify-between text-xs text-slate-300">
                                  <span>Tope mensual autorizado</span>
                                  <span className="font-mono-nums text-emerald-300">100%</span>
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
                                  <span className="font-mono-nums text-rose-300">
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
                                className="finops-press inline-flex items-center gap-1.5 rounded-md border border-accent-cyan/40 bg-accent-cyan/10 px-3 py-1.5 text-xs font-medium text-sky-200 hover:bg-accent-cyan/20 cursor-pointer"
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

                  {/* Resumen ejecutivo IA */}
                  <section className="rounded-lg border border-border-subtle bg-canvas/40 px-4 py-3.5">
                    <h3 className="text-xs font-semibold text-slate-300">
                      Resumen ejecutivo de auditoría IA
                    </h3>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-200 sm:text-sm">
                      {targetDoc.summary?.trim() ||
                        'El pipeline está procesando este documento; el resumen aparecerá automáticamente al concluir Bedrock.'}
                    </p>
                  </section>

                  {/* Hallazgos de Auditoría */}
                  <section aria-labelledby="findings-heading" className="finops-strip">
                    <div className="flex items-center justify-between border-b border-border-subtle px-4 py-3">
                      <h3 id="findings-heading" className="text-xs font-semibold text-slate-100 sm:text-sm">
                        Hallazgos detectados
                      </h3>
                      <span className="font-mono-nums text-xs text-slate-400">
                        {docFindings.length}
                      </span>
                    </div>

                    {docFindings.length === 0 ? (
                      <p className="px-4 py-4 text-xs text-slate-400">
                        {stepper.isProcessing
                          ? 'El análisis de Amazon Bedrock aún está en curso.'
                          : 'No se detectaron discrepancias ni riesgos para este documento.'}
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
                            <li key={finding.id} className="space-y-2 px-4 py-3.5">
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
                                  <span className="font-mono-nums text-xs font-semibold text-rose-300">
                                    Impacto:{' '}
                                    {formatCurrencyUsd(finding.estimatedImpactUsd, targetDoc.currency)}
                                  </span>
                                ) : null}
                              </div>

                              <h4 className="text-sm font-semibold text-slate-50">
                                {finding.title}
                              </h4>
                              <p className="text-xs leading-relaxed text-slate-300">
                                {finding.explanation}
                              </p>

                              {finding.evidenceQuote?.trim() ? (
                                <blockquote className="rounded-md border border-border-subtle bg-canvas px-3 py-2 font-mono text-[11px] leading-relaxed text-slate-300">
                                  {finding.evidenceQuote}
                                </blockquote>
                              ) : null}

                              {finding.recommendedAction?.trim() ? (
                                <p className="text-xs text-sky-300">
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
                </>
              ) : null}

              {activeTab === 'data' ? (
                <>
                  <section aria-label="Campos extraídos" className="finops-strip">
                    <dl className="grid grid-cols-1 gap-px bg-border-subtle text-xs sm:grid-cols-2">
                      <div className="bg-surface px-4 py-3">
                        <dt className="text-xs font-medium text-slate-400">Proveedor</dt>
                        <dd className="mt-1 font-medium text-slate-100">
                          {targetDoc.vendorName?.trim() || '—'}
                        </dd>
                        {targetDoc.vendorNormalized?.trim() ? (
                          <dd className="mt-0.5 font-mono text-[11px] text-slate-400">
                            Canónico: {targetDoc.vendorNormalized}
                          </dd>
                        ) : null}
                      </div>

                      <div className="bg-surface px-4 py-3">
                        <dt className="text-xs font-medium text-slate-400">Monto e impuestos</dt>
                        <dd className="mt-1 font-mono-nums text-sm font-semibold text-slate-50">
                          {formatCurrencyUsd(targetDoc.totalAmount, targetDoc.currency)}
                        </dd>
                        <dd className="mt-0.5 font-mono-nums text-xs text-slate-400">
                          IVA / Impuestos: {formatCurrencyUsd(targetDoc.taxAmount, targetDoc.currency)}
                        </dd>
                      </div>

                      <div className="bg-surface px-4 py-3">
                        <dt className="text-xs font-medium text-slate-400">Folio / Referencia</dt>
                        <dd className="mt-1 font-mono-nums text-slate-100">
                          {targetDoc.invoiceNumber?.trim() || '—'}
                        </dd>
                      </div>

                      <div className="bg-surface px-4 py-3">
                        <dt className="text-xs font-medium text-slate-400">
                          Emisión / Vencimiento
                        </dt>
                        <dd className="mt-1 font-mono-nums text-slate-100">
                          {formatDateEs(targetDoc.issueDate)} · {formatDateEs(targetDoc.dueDate)}
                        </dd>
                      </div>

                      <div className="bg-surface px-4 py-3">
                        <dt className="text-xs font-medium text-slate-400">
                          Tope mensual contractual
                        </dt>
                        <dd className="mt-1 font-mono-nums font-semibold text-emerald-300">
                          {formatCurrencyUsd(targetDoc.contractMonthlyCap, targetDoc.currency)}
                        </dd>
                      </div>

                      <div className="bg-surface px-4 py-3">
                        <dt className="text-xs font-medium text-slate-400">Fecha de renovación</dt>
                        <dd className="mt-1 font-mono-nums text-slate-100">
                          {formatDateEs(targetDoc.renewalDate)}
                        </dd>
                      </div>
                    </dl>
                  </section>

                  {extractedTokens ? (
                    <p className="font-mono-nums text-xs text-slate-400">
                      Tokens Bedrock: {formatTokenCount(extractedTokens.inputTokens)} entrada ·{' '}
                      {formatTokenCount(extractedTokens.outputTokens)} salida
                    </p>
                  ) : null}

                  {lineItems.length > 0 ? (
                    <section aria-label="Partidas OCR" className="finops-strip">
                      <div className="border-b border-border-subtle px-4 py-2.5 text-xs font-semibold text-slate-200">
                        Partidas extraídas ({lineItems.length})
                      </div>
                      <ul className="divide-y divide-border-subtle text-xs">
                        {lineItems.map((item, idx) => (
                          <li
                            key={`${item.description}-${idx}`}
                            className="flex items-center justify-between gap-3 px-4 py-2.5"
                          >
                            <span className="text-slate-200">
                              {item.description}
                              {item.quantity ? (
                                <span className="ml-2 font-mono text-[11px] text-slate-400">
                                  (Cant: {item.quantity})
                                </span>
                              ) : null}
                            </span>
                            <span className="shrink-0 font-mono-nums text-slate-100">
                              {formatCurrencyUsd(
                                item.price ?? item.unitPrice,
                                targetDoc.currency,
                              )}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </section>
                  ) : null}

                  {targetDoc.rawTextPreview?.trim() ? (
                    <section className="space-y-1.5">
                      <h3 className="text-xs font-semibold text-slate-300">
                        Texto OCR capturado (Textract / Bedrock)
                      </h3>
                      <pre className="max-h-60 overflow-auto whitespace-pre-wrap rounded-lg border border-border-subtle bg-canvas p-3.5 font-mono text-xs leading-relaxed text-slate-300">
                        {targetDoc.rawTextPreview}
                      </pre>
                    </section>
                  ) : null}
                </>
              ) : null}

              {activeTab === 'events' ? (
                <section aria-labelledby="audit-events-heading" className="finops-strip">
                  <div className="flex items-center justify-between gap-2 border-b border-border-subtle px-4 py-3">
                    <div className="flex items-center gap-2">
                      <History className="h-4 w-4 text-accent-indigo" aria-hidden="true" />
                      <h3
                        id="audit-events-heading"
                        className="text-xs font-semibold text-slate-100 sm:text-sm"
                      >
                        Bitácora cronológica (AuditEvent)
                      </h3>
                    </div>

                    <button
                      type="button"
                      onClick={reloadEvents}
                      disabled={isEventsLoading}
                      className="finops-press inline-flex items-center gap-1.5 rounded-md border border-border-strong bg-surface-elevated px-2.5 py-1 text-xs font-medium text-slate-300 hover:text-white cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`h-3 w-3 ${isEventsLoading ? 'animate-spin' : ''}`}
                        aria-hidden="true"
                      />
                      <span>Recargar</span>
                    </button>
                  </div>

                  {isEventsLoading && auditEvents.length === 0 ? (
                    <div className="flex items-center gap-2 px-4 py-4 text-xs text-slate-400">
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-accent-cyan" aria-hidden="true" />
                      <span>Consultando eventos en AWS AppSync...</span>
                    </div>
                  ) : eventsError ? (
                    <div className="p-4">
                      <div
                        role="alert"
                        className="flex items-start gap-2 rounded-md border border-status-warn/40 bg-status-warn/10 px-3 py-2.5 text-xs text-amber-100"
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
                            <span className="font-mono-nums text-xs text-slate-400">
                              {formatDateTimeEs(eventItem.createdAt)}
                            </span>
                          </div>

                          <p className="mt-1 pl-4 text-xs text-slate-400">
                            <span className="text-slate-300">{eventItem.actorEmail}</span>
                            <span aria-hidden="true"> · </span>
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
              ) : null}

              {activeTab === 'preview' ? (
                <div className="finops-strip xl:hidden">{renderPreviewPanelContent(true)}</div>
              ) : null}
            </div>

            {/* Footer Sticky de Decisión Financiera RBAC */}
            <footer
              aria-labelledby="rbac-approval-heading"
              className="shrink-0 border-t border-border-strong bg-surface-elevated/60 px-5 py-3.5"
            >
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-accent-indigo" aria-hidden="true" />
                  <h3 id="rbac-approval-heading" className="text-xs font-semibold text-slate-100">
                    Decisión Financiera RBAC
                  </h3>
                </div>
                <span className="font-mono text-[11px] text-indigo-300">FINANCE_APPROVER</span>
              </div>

              {hasRecordedReview ? (
                <div className="mb-2.5 rounded-md border border-border-subtle bg-canvas/60 px-3 py-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-slate-100">
                      Resolución: {getDocumentStatusLabel(targetDoc.status)}
                    </span>
                    {targetDoc.reviewedAt ? (
                      <span className="font-mono-nums text-xs text-slate-400">
                        {formatDateTimeEs(targetDoc.reviewedAt)}
                      </span>
                    ) : null}
                  </div>
                  {targetDoc.reviewedByEmail ? (
                    <p className="mt-0.5 text-slate-400">
                      Revisor: <span className="font-mono text-slate-200">{targetDoc.reviewedByEmail}</span>
                    </p>
                  ) : null}
                  {targetDoc.reviewComment ? (
                    <p className="mt-1 text-slate-200">{targetDoc.reviewComment}</p>
                  ) : null}
                </div>
              ) : null}

              {approvalPanelState.kind === 'locked_rbac' ? (
                <div className="flex items-start gap-2.5 rounded-md border border-accent-indigo/35 bg-accent-indigo/10 px-3 py-2.5 text-xs">
                  <Lock className="mt-0.5 h-4 w-4 shrink-0 text-accent-indigo" aria-hidden="true" />
                  <div className="space-y-0.5">
                    <p className="font-semibold text-indigo-100">
                      Aprobación bloqueada para el rol Operador
                    </p>
                    <p className="leading-snug text-indigo-200/90">
                      {approvalPanelState.reason}
                    </p>
                  </div>
                </div>
              ) : null}

              {approvalPanelState.kind === 'not_allowed' && !hasRecordedReview ? (
                <p className="rounded-md border border-border-subtle bg-canvas/50 px-3 py-2 text-xs text-slate-300">
                  {approvalPanelState.reason}
                </p>
              ) : null}

              {approvalPanelState.kind === 'ready' ? (
                <div className="space-y-2.5">
                  {approvalPanelState.helperText ? (
                    <p className="flex items-center gap-1.5 text-xs text-amber-200">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-status-warn" aria-hidden="true" />
                      <span>{approvalPanelState.helperText}</span>
                    </p>
                  ) : null}

                  {submitError ? (
                    <div
                      role="alert"
                      className="flex items-start gap-2 rounded-md border border-status-critical/40 bg-status-critical/10 px-3 py-2 text-xs text-rose-100"
                    >
                      <AlertCircle
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 text-status-critical"
                        aria-hidden="true"
                      />
                      <span>{submitError}</span>
                    </div>
                  ) : null}

                  {submitSuccess ? (
                    <div
                      role="status"
                      className="flex items-start gap-2 rounded-md border border-status-ok/40 bg-status-ok/10 px-3 py-2 text-xs text-emerald-100"
                    >
                      <CheckCircle2
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 text-status-ok"
                        aria-hidden="true"
                      />
                      <span>{submitSuccess}</span>
                    </div>
                  ) : null}

                  <div>
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <label
                        htmlFor="approval-comment-textarea"
                        className="text-xs font-medium text-slate-300"
                      >
                        Comentario de auditoría (obligatorio)
                      </label>
                      <span className="font-mono-nums text-[11px] text-slate-400">
                        {comment.length}/{MAX_COMMENT_LENGTH}
                      </span>
                    </div>
                    <textarea
                      id="approval-comment-textarea"
                      rows={2}
                      maxLength={MAX_COMMENT_LENGTH}
                      disabled={submittingDecision !== null}
                      value={comment}
                      onChange={(event) => {
                        setComment(event.target.value);
                        if (commentError) {
                          setCommentError(null);
                        }
                      }}
                      placeholder="Justifica la aprobación o rechazo (ej. Sobrecobro de +$350.00 USD)..."
                      className="w-full rounded-md border border-border-strong bg-canvas px-3 py-2 text-xs text-slate-100 placeholder:text-slate-400 focus:border-accent-cyan focus:outline-none disabled:opacity-60"
                    />
                    {commentError ? (
                      <p role="alert" className="mt-1 text-xs text-rose-300">
                        {commentError}
                      </p>
                    ) : null}
                  </div>

                  <div className="flex flex-col gap-2 sm:flex-row">
                    {approvalPanelState.allowApprove ? (
                      <button
                        type="button"
                        disabled={submittingDecision !== null}
                        onClick={() => void handleApprovalSubmit('APPROVED')}
                        className="finops-press inline-flex flex-1 items-center justify-center gap-1.5 rounded-md border border-status-ok/45 bg-status-ok/15 px-3.5 py-2 text-xs font-semibold text-emerald-100 hover:bg-status-ok/25 cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {submittingDecision === 'APPROVED' ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                            <span>Aprobando...</span>
                          </>
                        ) : (
                          <>
                            <CheckCircle2 className="h-3.5 w-3.5 text-status-ok" aria-hidden="true" />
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
                        className="finops-press inline-flex flex-1 items-center justify-center gap-1.5 rounded-md border border-status-critical/45 bg-status-critical/15 px-3.5 py-2 text-xs font-semibold text-rose-100 hover:bg-status-critical/25 cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {submittingDecision === 'REJECTED' ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                            <span>Rechazando...</span>
                          </>
                        ) : (
                          <>
                            <XCircle className="h-3.5 w-3.5 text-status-critical" aria-hidden="true" />
                            <span>Rechazar documento</span>
                          </>
                        )}
                      </button>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </footer>
          </div>
        </div>
      </section>
    </div>
  );
}
