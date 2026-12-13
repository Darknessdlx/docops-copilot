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

  // Desplaza al último turno cuando llegan respuestas, historial o cambia el estado de envío.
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
          <article className="max-w-2xl rounded-2xl rounded-br-sm border border-accent-indigo/30 bg-accent-indigo/12 px-4 py-3 text-slate-100">
            <div className="mb-1 flex flex-wrap items-center justify-between gap-3 text-[11px] text-indigo-200">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <User className="h-3.5 w-3.5 text-accent-indigo" aria-hidden="true" />
                Usuario
              </span>
              <span className="flex items-center gap-2 font-mono tabular-nums text-slate-300">
                {message.pending ? (
                  <span className="inline-flex items-center gap-1 text-accent-cyan">
                    <Loader2
                      className="h-3 w-3 motion-safe:animate-spin"
                      aria-hidden="true"
                    />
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
        <article className="w-full space-y-3 border-b border-border-subtle/70 pb-5 last:border-b-0 last:pb-0">
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
            <span className="inline-flex items-center gap-2 font-semibold text-accent-cyan">
              <Bot className="h-4 w-4 text-accent-cyan" aria-hidden="true" />
              <span>Copiloto IA</span>
            </span>
            {message.createdAt ? (
              <span className="font-mono text-[11px] tabular-nums text-slate-400">
                {formatDateTimeEs(message.createdAt)}
              </span>
            ) : null}
          </div>

          <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-100">
            {message.content}
          </p>

          {message.citations.length > 0 ? (
            <div className="space-y-2 pt-1">
              <p className="flex items-center gap-1.5 text-xs font-medium text-slate-400">
                <FileSearch className="h-3.5 w-3.5 text-accent-cyan" aria-hidden="true" />
                <span>
                  Fuentes documentales (
                  <span className="font-mono tabular-nums text-slate-200">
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
                        className="group inline-flex max-w-full items-center gap-2 rounded-lg border border-accent-cyan/30 bg-accent-cyan/10 px-3 py-1.5 text-left transition-colors hover:border-accent-cyan/60 hover:bg-accent-cyan/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/70 cursor-pointer"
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
                            <span className="block max-w-xs truncate text-[11px] text-slate-300">
                              {citation.excerpt}
                            </span>
                          ) : null}
                        </span>
                        <ExternalLink
                          className="h-3 w-3 shrink-0 text-accent-cyan transition-transform motion-reduce:transition-none group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                          aria-hidden="true"
                        />
                      </button>
                    );
                  }

                  return (
                    <span
                      key={citation.documentId}
                      title={citation.excerpt || citation.title}
                      className="inline-flex max-w-full items-center gap-2 rounded-lg border border-border-subtle bg-surface/80 px-3 py-1.5 text-left"
                    >
                      <FileText
                        className="h-3.5 w-3.5 shrink-0 text-slate-400"
                        aria-hidden="true"
                      />
                      <span className="min-w-0">
                        <span className="block truncate text-xs font-medium text-slate-300">
                          {citation.title}
                        </span>
                        {citation.excerpt ? (
                          <span className="block max-w-xs truncate text-[11px] text-slate-400">
                            {citation.excerpt}
                          </span>
                        ) : null}
                      </span>
                      <span className="badge-neutral shrink-0 px-2 py-0 text-[10px]">
                        Documento no disponible
                      </span>
                    </span>
                  );
                })}
              </div>
            </div>
          ) : null}

          <footer className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] tabular-nums text-slate-400">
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

  return (
    <section
      aria-labelledby="copilot-panel-heading"
      className="finops-card flex h-[calc(100vh-7.5rem)] min-h-[540px] flex-col overflow-hidden"
    >
      {/* Header limpio de 1 fila en md+ */}
      <header className="shrink-0 border-b border-border-subtle bg-surface/95 px-4 py-3 sm:px-6">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-accent-indigo/35 bg-accent-indigo/15">
              <Bot className="h-4 w-4 text-accent-indigo" aria-hidden="true" />
            </span>

            <h1
              id="copilot-panel-heading"
              className="truncate text-sm font-semibold text-slate-50 sm:text-base"
            >
              Copiloto Financiero y Contractual
            </h1>

            <span className="badge-indigo shrink-0 font-mono tabular-nums">Nova Pro</span>
          </div>

          <div className="flex flex-wrap items-center gap-2 md:flex-nowrap">
            <label htmlFor={focusSelectId} className="sr-only">
              Documento en foco
            </label>
            <select
              id={focusSelectId}
              aria-label="Documento en foco"
              value={activeFocusDocumentId}
              disabled={isSending}
              onChange={(event) => setFocusDocumentId(event.target.value)}
              className="w-full max-w-[240px] truncate rounded-lg border border-border-strong bg-canvas px-2.5 py-1.5 text-xs text-slate-100 transition-colors hover:border-slate-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/70 disabled:cursor-not-allowed disabled:opacity-60 md:w-[220px]"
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

            <span
              className="badge-neutral h-8 shrink-0 whitespace-nowrap font-mono tabular-nums"
              title={`Sesión activa en AppSync: ${sessionId}`}
            >
              <Hash className="h-3 w-3 text-slate-400" aria-hidden="true" />
              Sesión {formatShortHash(sessionId, 8)}
            </span>

            <button
              type="button"
              disabled={isSending}
              onClick={handleStartNewSession}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-border-strong bg-surface-elevated px-3 text-xs font-medium text-slate-200 transition-colors hover:border-accent-cyan/50 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/70 disabled:cursor-not-allowed disabled:opacity-55 cursor-pointer"
            >
              <MessageSquarePlus className="h-3.5 w-3.5 text-accent-cyan" aria-hidden="true" />
              <span>Nueva sesión</span>
            </button>
          </div>
        </div>

        {activeFocusDocument ? (
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-accent-cyan/25 bg-accent-cyan/10 px-3 py-1.5 text-xs text-sky-100">
            <span className="truncate">
              Documento en foco:{' '}
              <strong className="font-semibold">
                {activeFocusDocument.title || activeFocusDocument.fileName}
              </strong>
            </span>
            <button
              type="button"
              onClick={() => onOpenDocument(activeFocusDocument.id)}
              className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-accent-cyan hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/70 cursor-pointer"
            >
              <span>Ver detalle</span>
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>
        ) : null}
      </header>

      {/* Banner de error al cargar historial */}
      {historyError ? (
        <div className="mx-auto w-full max-w-4xl px-4 pt-4 sm:px-6">
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-status-warn/40 bg-status-warn/10 px-4 py-3 text-xs text-amber-100"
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
              className="inline-flex items-center gap-1.5 rounded-lg border border-status-warn/45 bg-surface px-3 py-1.5 font-semibold text-status-warn transition-colors hover:bg-surface-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/70 disabled:opacity-60 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reintentar</span>
            </button>
          </div>
        </div>
      ) : null}

      {/* Hilo editorial centrado */}
      <div
        ref={messagesContainerRef}
        role="log"
        aria-live="polite"
        aria-label="Historial de conversación con el Copiloto IA"
        className="flex-1 overflow-y-auto bg-canvas/45"
      >
        <div className="mx-auto w-full max-w-4xl space-y-5 px-4 py-5 sm:px-6">
          {isLoadingHistory && messages.length === 0 ? (
            <div className="flex min-h-[300px] flex-col items-center justify-center gap-3 text-center">
              <Loader2
                className="h-6 w-6 motion-safe:animate-spin text-accent-cyan"
                aria-hidden="true"
              />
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
            <div className="flex flex-col items-center justify-center py-6 text-center">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-accent-indigo/35 bg-accent-indigo/15">
                <Sparkles className="h-5 w-5 text-accent-indigo" aria-hidden="true" />
              </div>

              <h2 className="mt-3.5 text-base font-semibold text-slate-100">
                Consulta inteligente sobre tu cartera auditada
              </h2>
              <p className="mt-1.5 max-w-xl text-xs leading-relaxed text-slate-400">
                Amazon Nova Pro analiza contratos, facturas y hallazgos registrados en AppSync para
                responder con cifras verificables y citas navegables al detalle documental.
              </p>

              {/* Cuadrícula limpia 2x2 sin tarjetas anidadas */}
              <div className="mt-6 grid w-full grid-cols-1 overflow-hidden rounded-xl border border-border-subtle bg-surface/75 text-left sm:grid-cols-2">
                {COPILOT_QUICK_PROMPTS.map((prompt) => (
                  <button
                    key={prompt.id}
                    type="button"
                    disabled={isSending}
                    onClick={() => handleQuickPromptClick(prompt.question)}
                    className="group flex flex-col justify-between gap-2 border-b border-border-subtle p-4 text-left transition-colors last:border-b-0 hover:bg-surface-elevated/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-cyan/70 disabled:cursor-not-allowed disabled:opacity-60 sm:odd:border-r sm:[&:nth-last-child(-n+2)]:border-b-0 cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-accent-cyan">
                        {prompt.label}
                      </span>
                      <ArrowUpRight
                        className="h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform motion-reduce:transition-none group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-accent-cyan"
                        aria-hidden="true"
                      />
                    </div>
                    <p className="text-xs leading-relaxed text-slate-300">{prompt.question}</p>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              {messages.map((message) => renderMessageBubble(message))}

              {isSending ? (
                <div className="flex items-center gap-3 py-2 text-xs text-slate-300">
                  <Loader2
                    className="h-4 w-4 shrink-0 motion-safe:animate-spin text-accent-cyan"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="font-medium text-slate-100">
                      Consultando Amazon Bedrock (Amazon Nova Pro)...
                    </p>
                    <p className="text-[11px] text-slate-400">
                      Verificando documentos, hallazgos y referencias exactas en tu cartera.
                    </p>
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </div>
      </div>

      {/* Composer unificado anclado al fondo */}
      <footer className="shrink-0 border-t border-border-subtle bg-surface/95 px-4 py-3.5 sm:px-6">
        <div className="mx-auto w-full max-w-4xl space-y-2.5">
          {sendError ? (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-status-critical/40 bg-status-critical/10 px-3.5 py-2.5 text-xs text-rose-100"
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
                  className="inline-flex items-center gap-1.5 rounded-lg border border-status-critical/45 bg-surface px-2.5 py-1 text-xs font-semibold text-rose-200 transition-colors hover:bg-surface-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/70 disabled:opacity-55 cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Reintentar</span>
                </button>
              ) : null}
            </div>
          ) : null}

          <form onSubmit={handleFormSubmit}>
            <label htmlFor={questionInputId} className="sr-only">
              Escribe tu consulta para el Copiloto Financiero y Contractual
            </label>

            <div className="rounded-xl border border-border-strong bg-canvas/90 p-2 transition-colors focus-within:border-accent-cyan/60">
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
                className="min-h-[52px] max-h-36 w-full resize-y rounded-lg bg-transparent px-2 py-1.5 text-sm text-slate-100 placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/70 disabled:cursor-not-allowed disabled:opacity-60"
              />

              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle/80 px-2 pt-2">
                <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
                  <span>
                    <kbd className="rounded border border-border-strong bg-surface-elevated px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                      Enter
                    </kbd>{' '}
                    envía ·{' '}
                    <kbd className="rounded border border-border-strong bg-surface-elevated px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                      Shift+Enter
                    </kbd>{' '}
                    nueva línea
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
                      {formatTokenCount(trimmedDraftLength)} /{' '}
                      {formatTokenCount(MAX_COPILOT_QUESTION_CHARS)} caracteres
                    </span>
                  ) : null}
                </div>

                <button
                  type="submit"
                  disabled={isSending || trimmedDraftLength === 0}
                  className="inline-flex h-8 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-accent-indigo/50 bg-accent-indigo px-3.5 text-xs font-semibold text-white transition-colors hover:bg-indigo-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/70 disabled:cursor-not-allowed disabled:border-border-subtle disabled:bg-surface-elevated disabled:text-slate-400 cursor-pointer"
                >
                  {isSending ? (
                    <>
                      <Loader2
                        className="h-3.5 w-3.5 motion-safe:animate-spin"
                        aria-hidden="true"
                      />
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
    </section>
  );
}
