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
  Hash,
  Loader2,
  MessageSquarePlus,
  RefreshCw,
  Send,
  Sparkles,
  User,
} from 'lucide-react';
import { useCopilotSession } from '../../hooks/useCopilotSession';
import {
  COPILOT_QUICK_PROMPTS,
  MAX_COPILOT_QUESTION_CHARS,
  formatBedrockModelLabel,
  type CopilotChatMessage,
} from '../../lib/copilotHelpers';
import {
  formatDateTimeEs,
  formatLatencyMs,
  formatShortHash,
  formatTokenCount,
  getDocumentTypeLabel,
} from '../../lib/formatters';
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

function buildDocumentOptionLabel(doc: DocOpsDocument): string {
  const title = doc.title.trim() || doc.fileName.trim() || doc.id;
  const typeLabel = getDocumentTypeLabel(doc.documentType);
  const vendor = doc.vendorName?.trim();
  return vendor ? `${title} · ${typeLabel} · ${vendor}` : `${title} · ${typeLabel}`;
}

/**
 * Panel conversacional del Copiloto Financiero y Contractual conectado en vivo a AWS AppSync y Amazon Bedrock.
 */
export function CopilotPanel({
  userId,
  documents,
  onOpenDocument,
}: CopilotPanelProps): ReactElement {
  const focusSelectId = useId();
  const questionInputId = useId();
  const messagesContainerRef = useRef<HTMLDivElement | null>(null);

  const [focusDocumentId, setFocusDocumentId] = useState<string>('');
  const [draft, setDraft] = useState<string>('');
  const [lastFailedAttempt, setLastFailedAttempt] = useState<FailedQuestionAttempt | null>(null);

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

  const activeFocusDocumentId =
    focusDocumentId && documentsById.has(focusDocumentId) ? focusDocumentId : '';
  const activeFocusDocument = activeFocusDocumentId
    ? documentsById.get(activeFocusDocumentId) ?? null
    : null;

  // Desplaza suavemente al último turno cuando llegan respuestas, historial o cambia el estado de envío.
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

  const renderMessageBubble = (message: CopilotChatMessage): ReactElement => {
    const isUser = message.role === 'USER';
    const hasTokenBreakdown =
      (typeof message.inputTokens === 'number' && Number.isFinite(message.inputTokens)) ||
      (typeof message.outputTokens === 'number' && Number.isFinite(message.outputTokens));

    if (isUser) {
      return (
        <div key={message.id} className="flex justify-end">
          <article className="max-w-3xl rounded-2xl rounded-br-sm border border-accent-indigo/35 bg-accent-indigo/15 px-4 py-3 text-slate-100 shadow-sm">
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-3 text-[11px] text-indigo-200/90">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <User className="h-3.5 w-3.5 text-accent-indigo" aria-hidden="true" />
                Usuario
              </span>
              <span className="flex items-center gap-2 font-mono tabular-nums text-slate-300">
                {message.pending ? (
                  <span className="inline-flex items-center gap-1 text-accent-cyan">
                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                    Enviando...
                  </span>
                ) : message.createdAt ? (
                  <span>{formatDateTimeEs(message.createdAt)}</span>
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
        <article className="finops-card-elevated max-w-4xl rounded-2xl rounded-bl-sm px-4 py-3.5 text-slate-100">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-3 text-[11px] text-slate-400">
            <span className="inline-flex items-center gap-1.5 font-semibold text-accent-cyan">
              <Bot className="h-3.5 w-3.5 text-accent-cyan" aria-hidden="true" />
              Copiloto IA
            </span>
            {message.createdAt ? (
              <span className="font-mono tabular-nums text-slate-400">
                {formatDateTimeEs(message.createdAt)}
              </span>
            ) : null}
          </div>

          <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-100">
            {message.content}
          </p>

          {message.citations.length > 0 ? (
            <div className="mt-3.5 space-y-2 border-t border-border-subtle pt-3">
              <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                <FileSearch className="h-3.5 w-3.5 text-accent-cyan" aria-hidden="true" />
                Fuentes documentales citadas (
                <span className="font-mono tabular-nums text-slate-200">
                  {message.citations.length}
                </span>
                )
              </p>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {message.citations.map((citation) => {
                  const targetDocument = documentsById.get(citation.documentId);
                  if (targetDocument) {
                    return (
                      <button
                        key={citation.documentId}
                        type="button"
                        onClick={() => onOpenDocument(citation.documentId)}
                        aria-label={`Abrir documento citado: ${citation.title}`}
                        className="group flex flex-col items-start gap-1 rounded-xl border border-accent-cyan/30 bg-accent-cyan/10 px-3 py-2 text-left transition-colors hover:border-accent-cyan/60 hover:bg-accent-cyan/15 cursor-pointer"
                      >
                        <div className="flex w-full items-center justify-between gap-2">
                          <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-semibold text-sky-100">
                            <FileText
                              className="h-3.5 w-3.5 shrink-0 text-accent-cyan"
                              aria-hidden="true"
                            />
                            <span className="truncate">{citation.title}</span>
                          </span>
                          <ExternalLink
                            className="h-3.5 w-3.5 shrink-0 text-accent-cyan transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                            aria-hidden="true"
                          />
                        </div>
                        {citation.excerpt ? (
                          <p className="line-clamp-2 text-[11px] leading-snug text-slate-300">
                            {citation.excerpt}
                          </p>
                        ) : null}
                      </button>
                    );
                  }

                  return (
                    <div
                      key={citation.documentId}
                      className="flex flex-col items-start gap-1 rounded-xl border border-border-subtle bg-surface/80 px-3 py-2 text-left opacity-80"
                    >
                      <div className="flex w-full items-center justify-between gap-2">
                        <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-medium text-slate-300">
                          <FileText
                            className="h-3.5 w-3.5 shrink-0 text-slate-500"
                            aria-hidden="true"
                          />
                          <span className="truncate">{citation.title}</span>
                        </span>
                        <span className="badge-neutral shrink-0 px-2 py-0 text-[10px]">
                          Documento no disponible
                        </span>
                      </div>
                      {citation.excerpt ? (
                        <p className="line-clamp-2 text-[11px] leading-snug text-slate-400">
                          {citation.excerpt}
                        </p>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}

          <footer className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-border-subtle pt-2.5 font-mono text-[11px] tabular-nums text-slate-400">
            <span className="inline-flex items-center gap-1.5 text-slate-300">
              <Cpu className="h-3.5 w-3.5 text-accent-indigo" aria-hidden="true" />
              {formatBedrockModelLabel(message.modelUsed)}
            </span>

            <span className="inline-flex items-center gap-1">
              <Clock className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
              {formatLatencyMs(message.latencyMs)}
            </span>

            <span className="inline-flex items-center gap-1">
              <span>Tokens:</span>
              <span className="text-slate-200">{formatTokenCount(message.tokensUsed)}</span>
            </span>

            {hasTokenBreakdown ? (
              <span className="text-slate-400">
                In: <span className="text-slate-200">{formatTokenCount(message.inputTokens)}</span>
                {' · '}
                Out: <span className="text-slate-200">{formatTokenCount(message.outputTokens)}</span>
              </span>
            ) : null}
          </footer>
        </article>
      </div>
    );
  };

  return (
    <section
      aria-labelledby="copilot-panel-heading"
      className="finops-card flex flex-col overflow-hidden"
    >
      {/* Cabecera ejecutiva */}
      <header className="border-b border-border-subtle bg-surface/95 px-5 py-4 sm:px-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-accent-indigo/35 bg-accent-indigo/15">
              <Bot className="h-5 w-5 text-accent-indigo" aria-hidden="true" />
            </div>

            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1
                  id="copilot-panel-heading"
                  className="text-base font-semibold text-slate-50"
                >
                  Copiloto Financiero y Contractual
                </h1>
                <span className="badge-indigo font-mono tabular-nums">
                  Amazon Nova Pro · us-east-1
                </span>
              </div>

              <p className="text-xs text-slate-400">
                Consultas en lenguaje natural con grounding estricto sobre contratos, facturas y hallazgos en AppSync.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-end gap-2.5">
            <div className="min-w-[220px] flex-1 sm:flex-initial">
              <label
                htmlFor={focusSelectId}
                className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-slate-400"
              >
                Documento en foco
              </label>
              <select
                id={focusSelectId}
                value={activeFocusDocumentId}
                disabled={isSending}
                onChange={(event) => setFocusDocumentId(event.target.value)}
                className="w-full rounded-lg border border-border-strong bg-canvas px-3 py-1.5 text-xs text-slate-100 transition-colors hover:border-slate-500 disabled:cursor-not-allowed disabled:opacity-60 sm:max-w-xs"
              >
                <option value="">
                  {`Toda la cartera (${documents.length} documentos)`}
                </option>
                {documents.map((doc) => (
                  <option key={doc.id} value={doc.id}>
                    {buildDocumentOptionLabel(doc)}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2">
              <span
                className="badge-neutral h-8 font-mono tabular-nums"
                title={`Sesión activa en AppSync: ${sessionId}`}
              >
                <Hash className="h-3 w-3 text-slate-400" aria-hidden="true" />
                Sesión {formatShortHash(sessionId, 8)}
              </span>

              <button
                type="button"
                disabled={isSending}
                onClick={handleStartNewSession}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border-strong bg-surface-elevated px-3 text-xs font-medium text-slate-200 transition-colors hover:border-accent-cyan/50 hover:text-white disabled:cursor-not-allowed disabled:opacity-55 cursor-pointer"
              >
                <MessageSquarePlus className="h-3.5 w-3.5 text-accent-cyan" aria-hidden="true" />
                Nueva sesión
              </button>
            </div>
          </div>
        </div>

        {activeFocusDocument ? (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-accent-cyan/25 bg-accent-cyan/10 px-3 py-1.5 text-xs text-sky-100">
            <span className="truncate">
              Foco activo:{' '}
              <strong className="font-semibold">
                {activeFocusDocument.title || activeFocusDocument.fileName}
              </strong>
            </span>
            <button
              type="button"
              onClick={() => onOpenDocument(activeFocusDocument.id)}
              className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-accent-cyan hover:underline cursor-pointer"
            >
              Ver detalle
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>
        ) : null}
      </header>

      {/* Banner de error al cargar historial */}
      {historyError ? (
        <div
          role="alert"
          className="mx-5 mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-status-warn/40 bg-status-warn/10 px-4 py-3 text-xs text-amber-100 sm:mx-6"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0 text-status-warn"
              aria-hidden="true"
            />
            <div>
              <p className="font-semibold text-status-warn">
                No se pudo cargar el historial de esta sesión
              </p>
              <p className="mt-0.5 text-slate-200">{historyError}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={reloadHistory}
            disabled={isLoadingHistory}
            className="inline-flex items-center gap-1.5 rounded-lg border border-status-warn/45 bg-surface px-3 py-1.5 font-semibold text-status-warn transition-colors hover:bg-surface-elevated disabled:opacity-60 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Reintentar
          </button>
        </div>
      ) : null}

      {/* Área de conversación */}
      <div
        ref={messagesContainerRef}
        role="log"
        aria-live="polite"
        aria-label="Historial de conversación con el Copiloto IA"
        className="flex-1 space-y-4 overflow-y-auto bg-canvas/50 px-5 py-5 min-h-[340px] max-h-[56vh] sm:px-6"
      >
        {isLoadingHistory && messages.length === 0 ? (
          <div className="flex h-full min-h-[260px] flex-col items-center justify-center gap-3 text-center">
            <Loader2 className="h-7 w-7 animate-spin text-accent-cyan" aria-hidden="true" />
            <div className="space-y-1">
              <p className="text-sm font-medium text-slate-200">
                Sincronizando historial del Copiloto desde AWS AppSync...
              </p>
              <p className="font-mono text-xs tabular-nums text-slate-400">
                Sesión {formatShortHash(sessionId, 12)}
              </p>
            </div>
          </div>
        ) : messages.length === 0 ? (
          <div className="mx-auto flex max-w-3xl flex-col items-center justify-center py-4 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-accent-indigo/35 bg-accent-indigo/15">
              <Sparkles className="h-6 w-6 text-accent-indigo" aria-hidden="true" />
            </div>

            <h2 className="mt-3 text-base font-semibold text-slate-100">
              Consulta inteligente sobre tu cartera auditada
            </h2>
            <p className="mt-1 max-w-xl text-xs leading-relaxed text-slate-400">
              Amazon Nova Pro analiza tus contratos, facturas y hallazgos en AppSync para responder con cifras verificables y citas directas hacia el panel de detalle.
            </p>

            <div className="mt-5 grid w-full grid-cols-1 gap-3 text-left sm:grid-cols-2">
              {COPILOT_QUICK_PROMPTS.map((prompt) => (
                <button
                  key={prompt.id}
                  type="button"
                  disabled={isSending}
                  onClick={() => handleQuickPromptClick(prompt.question)}
                  className="finops-card-elevated group flex flex-col justify-between gap-2 p-3.5 text-left transition-colors hover:border-accent-cyan/50 hover:bg-slate-800/70 disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-accent-cyan">
                      {prompt.label}
                    </span>
                    <ArrowUpRight
                      className="h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-accent-cyan"
                      aria-hidden="true"
                    />
                  </div>
                  <p className="text-xs leading-relaxed text-slate-300">
                    {prompt.question}
                  </p>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {messages.map((message) => renderMessageBubble(message))}

            {isSending ? (
              <div className="flex justify-start">
                <div className="finops-card-elevated flex items-center gap-3 rounded-2xl rounded-bl-sm px-4 py-3 text-xs text-slate-200">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-accent-cyan/35 bg-accent-cyan/10">
                    <Loader2
                      className="h-4 w-4 animate-spin text-accent-cyan"
                      aria-hidden="true"
                    />
                  </span>
                  <div className="space-y-0.5">
                    <p className="font-medium text-slate-100">
                      Consultando Amazon Bedrock (Amazon Nova Pro)...
                    </p>
                    <p className="text-[11px] text-slate-400">
                      Verificando documentos, hallazgos y referencias exactas en tu cartera.
                    </p>
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        )}
      </div>

      {/* Pie con errores de envío y formulario de consulta */}
      <footer className="border-t border-border-subtle bg-surface px-5 py-4 sm:px-6">
        {sendError ? (
          <div
            role="alert"
            className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-status-critical/40 bg-status-critical/10 px-3.5 py-2.5 text-xs text-rose-100"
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
                className="inline-flex items-center gap-1.5 rounded-lg border border-status-critical/45 bg-surface px-2.5 py-1 text-xs font-semibold text-rose-200 transition-colors hover:bg-surface-elevated disabled:opacity-55 cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Reintentar
              </button>
            ) : null}
          </div>
        ) : null}

        <form onSubmit={handleFormSubmit} className="space-y-2">
          <label htmlFor={questionInputId} className="sr-only">
            Escribe tu consulta para el Copiloto Financiero y Contractual
          </label>

          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-end">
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
              placeholder="Pregunta sobre sobrecobros, duplicados SHA-256, vencimientos o cláusulas contractuales..."
              className="min-h-[60px] max-h-36 flex-1 resize-y rounded-xl border border-border-strong bg-canvas px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 transition-colors focus:border-accent-cyan/60 disabled:cursor-not-allowed disabled:opacity-60"
            />

            <button
              type="submit"
              disabled={isSending || trimmedDraftLength === 0}
              className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl border border-accent-indigo/50 bg-accent-indigo px-4 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-indigo-500 disabled:cursor-not-allowed disabled:border-border-subtle disabled:bg-surface-elevated disabled:text-slate-500 cursor-pointer"
            >
              {isSending ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Consultando...</span>
                </>
              ) : (
                <>
                  <Send className="h-4 w-4" aria-hidden="true" />
                  <span>Enviar consulta</span>
                </>
              )}
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
            <span>
              <kbd className="rounded border border-border-strong bg-surface-elevated px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                Enter
              </kbd>{' '}
              envía ·{' '}
              <kbd className="rounded border border-border-strong bg-surface-elevated px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                Shift+Enter
              </kbd>{' '}
              inserta salto de línea
            </span>

            {showCharCounter ? (
              <span
                className={`font-mono tabular-nums ${
                  isOverLimit
                    ? 'font-semibold text-status-critical'
                    : isNearLimit
                      ? 'text-status-warn'
                      : 'text-slate-400'
                }`}
              >
                {formatTokenCount(trimmedDraftLength)} / {formatTokenCount(MAX_COPILOT_QUESTION_CHARS)}{' '}
                caracteres
              </span>
            ) : null}
          </div>
        </form>
      </footer>
    </section>
  );
}
