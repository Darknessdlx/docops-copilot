import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactElement,
} from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Bot,
  Clock,
  Cpu,
  ExternalLink,
  FileSearch,
  FileText,
  FolderOpen,
  Hash,
  Loader2,
  MessageSquarePlus,
  RefreshCw,
  Send,
  Sparkles,
  User,
  X,
} from 'lucide-react';
import { useCopilotSession } from '../../hooks/useCopilotSession';
import {
  COPILOT_QUICK_PROMPTS,
  MAX_COPILOT_QUESTION_CHARS,
  formatBedrockModelLabel,
  type CopilotChatMessage,
} from '../../lib/copilotHelpers';
import {
  parseCopilotMarkdown,
  type CopilotInlineToken,
} from '../../lib/copilotMarkdown';
import {
  formatCurrencyUsd,
  formatDateTimeEs,
  formatLatencyMs,
  formatShortHash,
  formatTokenCount,
  getDocumentTypeLabel,
} from '../../lib/formatters';
import { getRiskBadgeVariant, type PipelineFinalVariant } from '../../lib/pipelineStages';
import { sortPipelineDocuments } from '../../lib/pipelineTableHelpers';
import type { DocOpsDocument } from '../../lib/types';

export interface CopilotPanelProps {
  readonly userId: string;
  readonly documents: readonly DocOpsDocument[];
  readonly onOpenDocument: (documentId: string) => void;
}

interface FailedQuestionAttempt {
  readonly question: string;
  readonly focusDocumentId: string | null;
}

const NEAR_LIMIT_THRESHOLD = 1600;

function getRiskDotClass(variant: PipelineFinalVariant): string {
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

function renderInlineTokens(
  tokens: readonly CopilotInlineToken[],
  keyPrefix: string,
): readonly ReactElement[] {
  return tokens.map((token, idx) => {
    const key = `${keyPrefix}-${idx}`;
    switch (token.kind) {
      case 'bold':
        return (
          <strong key={key} className="font-semibold text-slate-50">
            {token.value}
          </strong>
        );
      case 'code':
        return (
          <code
            key={key}
            className="rounded bg-canvas px-1.5 py-0.5 font-mono text-xs text-sky-300"
          >
            {token.value}
          </code>
        );
      case 'currency':
        return (
          <span key={key} className="font-mono-nums font-medium text-slate-50">
            {token.value}
          </span>
        );
      case 'text':
        return <span key={key}>{token.value}</span>;
    }
  });
}

function renderStructuredContent(content: string, messageId: string): ReactElement {
  const blocks = parseCopilotMarkdown(content);
  if (blocks.length === 0) {
    return <p className="text-sm leading-relaxed text-slate-100">{content}</p>;
  }

  return (
    <div className="space-y-3">
      {blocks.map((block, index) => {
        const key = `${messageId}-block-${index}`;
        switch (block.kind) {
          case 'heading':
            return (
              <h3 key={key} className="pt-1 text-sm font-semibold text-slate-50">
                {block.text}
              </h3>
            );
          case 'paragraph':
            return (
              <p key={key} className="text-sm leading-relaxed text-slate-200">
                {renderInlineTokens(block.tokens, key)}
              </p>
            );
          case 'unordered-list':
            return (
              <ul
                key={key}
                className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-slate-200"
              >
                {block.items.map((itemTokens, itemIdx) => (
                  <li key={`${key}-li-${itemIdx}`}>
                    {renderInlineTokens(itemTokens, `${key}-li-${itemIdx}`)}
                  </li>
                ))}
              </ul>
            );
          case 'ordered-list':
            return (
              <ol
                key={key}
                className="list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-slate-200"
              >
                {block.items.map((itemTokens, itemIdx) => (
                  <li key={`${key}-ol-${itemIdx}`}>
                    {renderInlineTokens(itemTokens, `${key}-ol-${itemIdx}`)}
                  </li>
                ))}
              </ol>
            );
        }
      })}
    </div>
  );
}

/**
 * Consola Split del Copiloto Financiero y Contractual con hilo editorial estructurado,
 * citas navegables al Inspector Split-Screen y rail interactivo de cartera documental.
 */
export function CopilotPanel({
  userId,
  documents,
  onOpenDocument,
}: CopilotPanelProps): ReactElement {
  const questionInputId = useId();
  const messagesContainerRef = useRef<HTMLDivElement | null>(null);

  const [focusDocumentId, setFocusDocumentId] = useState<string>('');
  const [draft, setDraft] = useState<string>('');
  const [lastFailedAttempt, setLastFailedAttempt] = useState<FailedQuestionAttempt | null>(null);
  const [isMobileRailOpen, setIsMobileRailOpen] = useState(false);

  const {
    sessionId,
    messages,
    isLoadingHistory,
    isSending,
    historyError,
    sendError,
    sendQuestion,
    startNewSession,
    reloadHistory,
    clearSendError,
  } = useCopilotSession(userId);

  const documentsById = useMemo(() => {
    const index = new Map<string, DocOpsDocument>();
    for (const doc of documents) {
      index.set(doc.id, doc);
    }
    return index;
  }, [documents]);

  const sortedDocuments = useMemo(
    () => sortPipelineDocuments(documents, 'risk', 'desc'),
    [documents],
  );

  const activeFocusDocumentId =
    focusDocumentId && documentsById.has(focusDocumentId) ? focusDocumentId : '';
  const activeFocusDocument = activeFocusDocumentId
    ? documentsById.get(activeFocusDocumentId) ?? null
    : null;

  useEffect(() => {
    const container = messagesContainerRef.current;
    if (!container) {
      return;
    }
    container.scrollTop = container.scrollHeight;
  }, [messages.length, isSending, isLoadingHistory]);

  const trimmedDraftLength = draft.trim().length;
  const rawDraftLength = draft.length;
  const showCharCounter =
    rawDraftLength >= NEAR_LIMIT_THRESHOLD || rawDraftLength > MAX_COPILOT_QUESTION_CHARS;
  const isNearLimit =
    rawDraftLength >= NEAR_LIMIT_THRESHOLD && rawDraftLength <= MAX_COPILOT_QUESTION_CHARS;
  const isOverLimit = trimmedDraftLength > MAX_COPILOT_QUESTION_CHARS;

  const submitQuestion = async (
    rawQuestion: string,
    targetFocusId: string | null,
    clearDraftOnSuccess: boolean,
  ): Promise<void> => {
    if (isSending) {
      return;
    }

    const succeeded = await sendQuestion(rawQuestion, targetFocusId);
    if (succeeded) {
      setLastFailedAttempt(null);
      if (clearDraftOnSuccess) {
        setDraft('');
      }
    } else {
      const normalized = rawQuestion.trim();
      if (normalized.length > 0) {
        setLastFailedAttempt({
          question: normalized,
          focusDocumentId: targetFocusId,
        });
      }
    }
  };

  const handleFormSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    void submitQuestion(draft, activeFocusDocumentId || null, true);
  };

  const handleTextareaKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      if (!isSending && trimmedDraftLength > 0) {
        void submitQuestion(draft, activeFocusDocumentId || null, true);
      }
    }
  };

  const handleQuickPromptClick = (question: string): void => {
    void submitQuestion(question, activeFocusDocumentId || null, false);
  };

  const handleRetrySend = (): void => {
    if (isSending) {
      return;
    }
    if (trimmedDraftLength > 0) {
      void submitQuestion(draft, activeFocusDocumentId || null, true);
      return;
    }
    if (lastFailedAttempt) {
      void submitQuestion(
        lastFailedAttempt.question,
        lastFailedAttempt.focusDocumentId,
        false,
      );
    }
  };

  const handleStartNewSession = (): void => {
    if (isSending) {
      return;
    }
    setLastFailedAttempt(null);
    startNewSession();
  };

  const renderMessageItem = (message: CopilotChatMessage): ReactElement => {
    const isUser = message.role === 'USER';
    const hasTokenBreakdown =
      (typeof message.inputTokens === 'number' && Number.isFinite(message.inputTokens)) ||
      (typeof message.outputTokens === 'number' && Number.isFinite(message.outputTokens));

    if (isUser) {
      return (
        <div key={message.id} className="flex justify-end">
          <article className="max-w-2xl rounded-xl border border-border-strong bg-surface-elevated px-4 py-3 text-slate-100">
            <div className="mb-1 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-300">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <User className="h-3.5 w-3.5 text-accent-cyan" aria-hidden="true" />
                <span>Tú</span>
              </span>
              <span className="font-mono-nums text-[11px] text-slate-400">
                {message.pending ? (
                  <span className="inline-flex items-center gap-1 text-accent-cyan">
                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                    Enviando...
                  </span>
                ) : message.createdAt ? (
                  formatDateTimeEs(message.createdAt)
                ) : null}
              </span>
            </div>

            <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-50">
              {message.content}
            </p>
          </article>
        </div>
      );
    }

    return (
      <div key={message.id} className="flex justify-start">
        <article className="w-full space-y-3 border-b border-border-subtle pb-5 last:border-b-0 last:pb-0">
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
            <span className="inline-flex items-center gap-2 font-semibold text-accent-cyan">
              <Bot className="h-4 w-4 text-accent-cyan" aria-hidden="true" />
              <span>Copiloto IA</span>
            </span>
            {message.createdAt ? (
              <span className="font-mono-nums text-[11px] text-slate-400">
                {formatDateTimeEs(message.createdAt)}
              </span>
            ) : null}
          </div>

          {renderStructuredContent(message.content, message.id)}

          {message.citations.length > 0 ? (
            <div className="space-y-2 pt-1">
              <p className="flex items-center gap-1.5 text-xs font-medium text-slate-400">
                <FileSearch className="h-3.5 w-3.5 text-accent-cyan" aria-hidden="true" />
                <span>
                  Fuentes documentales (
                  <span className="font-mono-nums text-slate-200">
                    {message.citations.length}
                  </span>
                  )
                </span>
              </p>

              <div className="flex flex-wrap gap-2">
                {message.citations.map((citation) => {
                  const targetDocument = documentsById.get(citation.documentId);
                  if (targetDocument) {
                    return (
                      <button
                        key={citation.documentId}
                        type="button"
                        onClick={() => onOpenDocument(citation.documentId)}
                        aria-label={`Abrir documento citado: ${citation.title}`}
                        title={citation.excerpt || citation.title}
                        className="finops-press group inline-flex max-w-full items-center gap-2 rounded-md border border-accent-cyan/35 bg-accent-cyan/10 px-3 py-1.5 text-left hover:border-accent-cyan/60 hover:bg-accent-cyan/15 cursor-pointer"
                      >
                        <FileText
                          className="h-3.5 w-3.5 shrink-0 text-accent-cyan"
                          aria-hidden="true"
                        />
                        <span className="min-w-0">
                          <span className="block truncate text-xs font-semibold text-sky-100">
                            {citation.title}
                          </span>
                          {citation.excerpt ? (
                            <span className="block max-w-xs truncate text-xs text-slate-300">
                              {citation.excerpt}
                            </span>
                          ) : null}
                        </span>
                        <ExternalLink
                          className="h-3.5 w-3.5 shrink-0 text-accent-cyan"
                          aria-hidden="true"
                        />
                      </button>
                    );
                  }

                  return (
                    <span
                      key={citation.documentId}
                      title={citation.excerpt || citation.title}
                      className="inline-flex max-w-full items-center gap-2 rounded-md border border-border-subtle bg-surface px-3 py-1.5 text-left"
                    >
                      <FileText className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                      <span className="min-w-0">
                        <span className="block truncate text-xs font-medium text-slate-300">
                          {citation.title}
                        </span>
                        {citation.excerpt ? (
                          <span className="block max-w-xs truncate text-xs text-slate-400">
                            {citation.excerpt}
                          </span>
                        ) : null}
                      </span>
                      <span className="badge-neutral shrink-0">No disponible</span>
                    </span>
                  );
                })}
              </div>
            </div>
          ) : null}

          <footer className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono-nums text-[11px] text-slate-400">
            <span className="inline-flex items-center gap-1.5 text-slate-300">
              <Cpu className="h-3 w-3 text-accent-indigo" aria-hidden="true" />
              {formatBedrockModelLabel(message.modelUsed)}
            </span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3 w-3 text-slate-400" aria-hidden="true" />
              {formatLatencyMs(message.latencyMs)}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              <span className="text-slate-200">{formatTokenCount(message.tokensUsed)}</span> tokens
            </span>
            {hasTokenBreakdown ? (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  In <span className="text-slate-200">{formatTokenCount(message.inputTokens)}</span>
                  {' / '}
                  Out <span className="text-slate-200">{formatTokenCount(message.outputTokens)}</span>
                </span>
              </>
            ) : null}
          </footer>
        </article>
      </div>
    );
  };

  const renderPortfolioRailContent = (showCloseButton: boolean): ReactElement => (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-border-subtle px-4 py-3">
        <div>
          <h2 className="text-xs font-semibold text-slate-100">Contexto de cartera</h2>
          <p className="mt-0.5 font-mono-nums text-[11px] text-slate-400">
            Sesión {formatShortHash(sessionId, 8)}
          </p>
        </div>

        {showCloseButton ? (
          <button
            type="button"
            onClick={() => setIsMobileRailOpen(false)}
            aria-label="Cerrar panel de cartera"
            className="finops-press inline-flex h-8 w-8 items-center justify-center rounded-md border border-border-strong bg-surface text-slate-300 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        ) : null}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto divide-y divide-border-subtle">
        {/* Opción: Toda la cartera */}
        <button
          type="button"
          disabled={isSending}
          onClick={() => {
            setFocusDocumentId('');
            setIsMobileRailOpen(false);
          }}
          className={`finops-row-hover flex w-full items-center justify-between gap-2 px-4 py-3 text-left cursor-pointer disabled:opacity-60 ${
            activeFocusDocumentId === ''
              ? 'bg-surface-elevated shadow-[inset_2px_0_0_0_#38BDF8]'
              : ''
          }`}
        >
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-100">Toda la cartera</p>
            <p className="mt-0.5 text-xs text-slate-400">
              Cruce global de contratos, facturas y hallazgos
            </p>
          </div>
          <span className="shrink-0 font-mono-nums text-xs text-slate-300">
            {documents.length}
          </span>
        </button>

        {/* Lista interactiva de documentos */}
        {sortedDocuments.length === 0 ? (
          <p className="px-4 py-6 text-xs text-slate-400">
            Sin documentos en cartera todavía.
          </p>
        ) : (
          sortedDocuments.map((doc) => {
            const isSelected = activeFocusDocumentId === doc.id;
            const riskVariant = getRiskBadgeVariant(doc.riskLevel);
            const isContract = doc.documentType === 'CONTRACT';
            const displayAmount =
              isContract &&
              doc.totalAmount == null &&
              typeof doc.contractMonthlyCap === 'number' &&
              Number.isFinite(doc.contractMonthlyCap)
                ? formatCurrencyUsd(doc.contractMonthlyCap, doc.currency)
                : formatCurrencyUsd(doc.totalAmount, doc.currency);

            return (
              <div
                key={doc.id}
                className={`finops-row-hover flex items-start gap-2 px-4 py-3 ${
                  isSelected
                    ? 'bg-surface-elevated shadow-[inset_2px_0_0_0_#38BDF8]'
                    : ''
                }`}
              >
                <button
                  type="button"
                  disabled={isSending}
                  onClick={() => {
                    setFocusDocumentId(doc.id);
                    setIsMobileRailOpen(false);
                  }}
                  className="min-w-0 flex-1 text-left cursor-pointer disabled:opacity-60"
                >
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`h-2 w-2 shrink-0 rounded-full ${getRiskDotClass(riskVariant)}`}
                      aria-hidden="true"
                    />
                    <span className="truncate text-xs font-medium text-slate-100">
                      {doc.title}
                    </span>
                  </div>
                  <p className="mt-1 flex items-center justify-between gap-2 pl-3.5 text-xs text-slate-400">
                    <span className="truncate">{getDocumentTypeLabel(doc.documentType)}</span>
                    <span className="shrink-0 font-mono-nums text-slate-200">{displayAmount}</span>
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => onOpenDocument(doc.id)}
                  aria-label={`Inspeccionar ${doc.title}`}
                  title="Abrir en Inspector Split-Screen"
                  className="finops-press mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded border border-border-subtle bg-surface text-slate-400 hover:border-accent-cyan/50 hover:text-accent-cyan cursor-pointer"
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            );
          })
        )}
      </div>

      {/* Consultas rápidas accesibles durante conversaciones activas */}
      {messages.length > 0 ? (
        <div className="shrink-0 space-y-2 border-t border-border-subtle bg-surface/70 p-3.5">
          <p className="text-xs font-medium text-slate-400">Consultas sugeridas</p>
          <div className="space-y-1.5">
            {COPILOT_QUICK_PROMPTS.map((prompt) => (
              <button
                key={prompt.id}
                type="button"
                disabled={isSending}
                onClick={() => {
                  handleQuickPromptClick(prompt.question);
                  setIsMobileRailOpen(false);
                }}
                className="finops-press flex w-full items-center justify-between gap-2 rounded-md border border-border-subtle bg-canvas px-2.5 py-1.5 text-left text-xs text-slate-200 hover:border-accent-cyan/45 hover:text-white cursor-pointer disabled:opacity-50"
              >
                <span className="truncate">{prompt.label}</span>
                <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );

  return (
    <div className="space-y-4">
      {/* Encabezado editorial coherente con Telemetría y Auditoría */}
      <header
        aria-labelledby="copilot-panel-heading"
        className="flex flex-wrap items-start justify-between gap-3"
      >
        <div>
          <h1
            id="copilot-panel-heading"
            className="text-lg font-semibold tracking-tight text-slate-50 sm:text-xl"
          >
            Copiloto Financiero y Contractual
          </h1>
          <p className="mt-0.5 text-sm text-slate-400">
            Consultas en lenguaje natural con grounding sobre contratos, facturas y citas en AWS AppSync.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setIsMobileRailOpen(true)}
            className="finops-press inline-flex h-9 items-center gap-1.5 rounded-md border border-border-strong bg-surface px-3 text-xs font-medium text-slate-200 hover:border-accent-cyan/50 hover:text-white xl:hidden cursor-pointer"
          >
            <FolderOpen className="h-3.5 w-3.5 text-accent-cyan" aria-hidden="true" />
            <span>Cartera ({documents.length})</span>
          </button>

          <button
            type="button"
            disabled={isSending}
            onClick={handleStartNewSession}
            className="finops-press inline-flex h-9 items-center gap-1.5 rounded-md border border-border-strong bg-surface px-3 text-xs font-medium text-slate-200 hover:border-accent-cyan/50 hover:text-white cursor-pointer disabled:cursor-not-allowed disabled:opacity-55"
          >
            <MessageSquarePlus className="h-3.5 w-3.5 text-accent-cyan" aria-hidden="true" />
            <span>Nueva sesión</span>
          </button>
        </div>
      </header>

      {/* Consola Split */}
      <section
        aria-label="Espacio de trabajo del Copiloto IA"
        className="finops-strip grid h-[calc(100vh-11.5rem)] min-h-[540px] grid-cols-1 xl:grid-cols-[minmax(0,1fr)_300px]"
      >
        {/* Columna izquierda: Hilo + Composer */}
        <div className="flex min-h-0 flex-col">
          {historyError ? (
            <div className="border-b border-border-subtle px-5 pt-4 pb-3">
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-status-warn/40 bg-status-warn/10 px-4 py-3 text-xs text-amber-100"
              >
                <div className="flex items-start gap-2">
                  <AlertTriangle
                    className="mt-0.5 h-4 w-4 shrink-0 text-status-warn"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="font-semibold text-amber-300">
                      No se pudo cargar el historial de esta sesión
                    </p>
                    <p className="mt-0.5 text-slate-200">{historyError}</p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={reloadHistory}
                  disabled={isLoadingHistory}
                  className="finops-press inline-flex items-center gap-1.5 rounded-md border border-status-warn/45 bg-surface px-3 py-1.5 font-semibold text-amber-200 cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Reintentar</span>
                </button>
              </div>
            </div>
          ) : null}

          <div
            ref={messagesContainerRef}
            role="log"
            aria-live="polite"
            aria-label="Historial de conversación con el Copiloto IA"
            className="min-h-0 flex-1 overflow-y-auto bg-canvas/35 px-4 py-5 sm:px-6"
          >
            <div className="mx-auto w-full max-w-3xl space-y-6">
              {isLoadingHistory && messages.length === 0 ? (
                <div className="flex min-h-[300px] flex-col items-center justify-center gap-3 text-center">
                  <Loader2 className="h-6 w-6 animate-spin text-accent-cyan" aria-hidden="true" />
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-slate-200">
                      Sincronizando historial desde AWS AppSync...
                    </p>
                    <p className="font-mono-nums text-xs text-slate-400">
                      Sesión {formatShortHash(sessionId, 12)}
                    </p>
                  </div>
                </div>
              ) : messages.length === 0 ? (
                <div className="py-4">
                  <div className="flex items-center gap-2 text-xs font-medium text-accent-cyan">
                    <Sparkles className="h-4 w-4" aria-hidden="true" />
                    <span>Amazon Bedrock · Amazon Nova Pro</span>
                  </div>
                  <h2 className="mt-2 text-base font-semibold text-slate-50">
                    Pregunta sobre sobrecobros, duplicados o cláusulas de tu cartera
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-slate-400 sm:text-sm">
                    Cada respuesta incluye fuentes documentales clicables que abren directamente el
                    Inspector Split-Screen.
                  </p>

                  <div className="mt-5 grid grid-cols-1 gap-px overflow-hidden rounded-lg border border-border-subtle bg-border-subtle sm:grid-cols-2">
                    {COPILOT_QUICK_PROMPTS.map((prompt) => (
                      <button
                        key={prompt.id}
                        type="button"
                        disabled={isSending}
                        onClick={() => handleQuickPromptClick(prompt.question)}
                        className="finops-row-hover group flex flex-col justify-between gap-2 bg-surface p-4 text-left cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-accent-cyan">
                            {prompt.label}
                          </span>
                          <ArrowUpRight
                            className="h-3.5 w-3.5 shrink-0 text-slate-400 group-hover:text-accent-cyan"
                            aria-hidden="true"
                          />
                        </div>
                        <p className="text-xs leading-relaxed text-slate-300">{prompt.question}</p>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <>
                  {messages.map((message) => renderMessageItem(message))}

                  {isSending ? (
                    <div className="flex items-center gap-3 py-2 text-xs text-slate-300">
                      <Loader2
                        className="h-4 w-4 shrink-0 animate-spin text-accent-cyan"
                        aria-hidden="true"
                      />
                      <div>
                        <p className="font-medium text-slate-100">
                          Consultando Amazon Bedrock (Amazon Nova Pro)...
                        </p>
                        <p className="text-xs text-slate-400">
                          Cruzando documentos, hallazgos y referencias exactas en tu cartera.
                        </p>
                      </div>
                    </div>
                  ) : null}
                </>
              )}
            </div>
          </div>

          {/* Composer unificado */}
          <footer className="shrink-0 border-t border-border-subtle bg-surface px-4 py-3 sm:px-6">
            <div className="mx-auto w-full max-w-3xl space-y-2.5">
              {sendError ? (
                <div
                  role="alert"
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-status-critical/40 bg-status-critical/10 px-3.5 py-2.5 text-xs text-rose-100"
                >
                  <div className="flex items-start gap-2">
                    <AlertTriangle
                      className="mt-0.5 h-4 w-4 shrink-0 text-status-critical"
                      aria-hidden="true"
                    />
                    <span>{sendError}</span>
                  </div>

                  {trimmedDraftLength > 0 || lastFailedAttempt !== null ? (
                    <button
                      type="button"
                      disabled={isSending}
                      onClick={handleRetrySend}
                      className="finops-press inline-flex items-center gap-1.5 rounded-md border border-status-critical/45 bg-surface px-2.5 py-1 text-xs font-semibold text-rose-200 cursor-pointer disabled:opacity-55"
                    >
                      <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Reintentar</span>
                    </button>
                  ) : null}
                </div>
              ) : null}

              {/* Barra de foco activo */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                {activeFocusDocument ? (
                  <div className="flex min-w-0 items-center gap-2 rounded-md border border-accent-cyan/35 bg-accent-cyan/10 px-2.5 py-1 text-sky-100">
                    <span className="truncate">
                      Foco:{' '}
                      <strong className="font-semibold">{activeFocusDocument.title}</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => onOpenDocument(activeFocusDocument.id)}
                      className="shrink-0 font-medium text-accent-cyan hover:underline cursor-pointer"
                    >
                      Ver detalle
                    </button>
                    <button
                      type="button"
                      onClick={() => setFocusDocumentId('')}
                      aria-label="Quitar documento en foco"
                      className="shrink-0 rounded p-0.5 text-sky-200 hover:text-white cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-slate-400">
                    <Hash className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                    <span>
                      Contexto: <strong className="font-medium text-slate-200">Toda la cartera</strong>{' '}
                      ({documents.length})
                    </span>
                  </span>
                )}
              </div>

              <form onSubmit={handleFormSubmit}>
                <label htmlFor={questionInputId} className="sr-only">
                  Escribe tu consulta para el Copiloto Financiero y Contractual
                </label>

                <div className="rounded-lg border border-border-strong bg-canvas p-2 transition-colors focus-within:border-accent-cyan/70">
                  <textarea
                    id={questionInputId}
                    rows={2}
                    value={draft}
                    disabled={isSending}
                    onChange={(event) => {
                      setDraft(event.target.value);
                      if (sendError) {
                        clearSendError();
                      }
                    }}
                    onKeyDown={handleTextareaKeyDown}
                    placeholder="Pregunta sobre sobrecobros, duplicados SHA-256, vencimientos o cláusulas..."
                    className="min-h-[48px] max-h-36 w-full resize-y rounded bg-transparent px-2 py-1 text-sm text-slate-100 placeholder:text-slate-400 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
                  />

                  <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle px-2 pt-2">
                    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
                      <span>
                        <kbd className="rounded border border-border-strong bg-surface-elevated px-1.5 py-0.5 font-mono text-[11px] text-slate-300">
                          Enter
                        </kbd>{' '}
                        envía ·{' '}
                        <kbd className="rounded border border-border-strong bg-surface-elevated px-1.5 py-0.5 font-mono text-[11px] text-slate-300">
                          Shift+Enter
                        </kbd>{' '}
                        salto
                      </span>

                      {showCharCounter ? (
                        <span
                          className={`font-mono-nums ${
                            isOverLimit
                              ? 'font-semibold text-rose-300'
                              : isNearLimit
                                ? 'text-amber-300'
                                : 'text-slate-400'
                          }`}
                        >
                          {formatTokenCount(trimmedDraftLength)} /{' '}
                          {formatTokenCount(MAX_COPILOT_QUESTION_CHARS)}
                        </span>
                      ) : null}
                    </div>

                    <button
                      type="submit"
                      disabled={isSending || trimmedDraftLength === 0}
                      className="finops-press inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-md bg-accent-indigo px-3.5 text-xs font-semibold text-white hover:bg-indigo-500 cursor-pointer disabled:cursor-not-allowed disabled:bg-surface-elevated disabled:text-slate-400"
                    >
                      {isSending ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          <span>Consultando...</span>
                        </>
                      ) : (
                        <>
                          <Send className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Enviar</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </form>
            </div>
          </footer>
        </div>

        {/* Rail derecho de cartera en xl+ */}
        <aside
          aria-label="Contexto documental de cartera"
          className="hidden min-h-0 flex-col border-l border-border-subtle bg-canvas/45 xl:flex"
        >
          {renderPortfolioRailContent(false)}
        </aside>
      </section>

      {/* Drawer de cartera en < xl */}
      {isMobileRailOpen ? (
        <div className="fixed inset-0 z-50 flex justify-end xl:hidden">
          <div
            aria-hidden="true"
            onClick={() => setIsMobileRailOpen(false)}
            className="fixed inset-0 bg-canvas/80"
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Contexto de cartera"
            className="drawer-sheet relative z-10 h-full w-80 max-w-[85vw] border-l border-border-strong bg-surface"
          >
            {renderPortfolioRailContent(true)}
          </aside>
        </div>
      ) : null}
    </div>
  );
}
