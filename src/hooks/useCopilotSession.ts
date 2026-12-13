import { useCallback, useEffect, useRef, useState } from 'react';
import { getDataClient } from '../lib/amplifyClient';
import {
  mapCopilotErrorToSpanish,
  parseCopilotCitations,
  sortCopilotMessagesChronologically,
  validateCopilotQuestion,
  type CopilotChatMessage,
} from '../lib/copilotHelpers';

export interface CopilotSessionState {
  readonly sessionId: string;
  readonly messages: readonly CopilotChatMessage[];
  readonly isLoadingHistory: boolean;
  readonly isSending: boolean;
  readonly historyError: string | null;
  readonly sendError: string | null;
  readonly sendQuestion: (question: string, focusDocumentId?: string | null) => Promise<boolean>;
  readonly startNewSession: () => void;
  readonly reloadHistory: () => void;
  readonly clearSendError: () => void;
}

interface GraphQLErrorItem {
  readonly message?: string;
  readonly errorType?: string;
}

interface RawCopilotMessageRecord {
  readonly id: string;
  readonly sessionId?: string | null;
  readonly role?: string | null;
  readonly content?: string | null;
  readonly citationsJson?: unknown;
  readonly modelUsed?: string | null;
  readonly latencyMs?: number | null;
  readonly tokensUsed?: number | null;
  readonly createdAt?: string | null;
}

interface CopilotMessageQuerySource {
  listCopilotMessagesBySession: (
    key: { readonly sessionId: string },
    options?: {
      readonly sortDirection?: 'ASC' | 'DESC';
      readonly limit?: number;
      readonly nextToken?: string | null;
    },
  ) => Promise<{
    readonly data: readonly RawCopilotMessageRecord[];
    readonly nextToken?: string | null;
    readonly errors?: readonly GraphQLErrorItem[];
  }>;
}

interface RawCopilotCitation {
  readonly documentId: string;
  readonly title: string;
  readonly excerpt: string;
}

interface RawCopilotResponse {
  readonly answer: string;
  readonly citations?: readonly (RawCopilotCitation | null | undefined)[] | null;
  readonly modelUsed: string;
  readonly latencyMs: number;
  readonly inputTokens?: number | null;
  readonly outputTokens?: number | null;
  readonly messageId?: string | null;
}

interface CopilotMutationSource {
  readonly askCopilot: (input: {
    readonly sessionId: string;
    readonly question: string;
    readonly focusDocumentId?: string | null;
  }) => Promise<{
    readonly data?: RawCopilotResponse | null;
    readonly errors?: readonly GraphQLErrorItem[];
  }>;
}

const SESSION_STORAGE_PREFIX = 'docops_copilot_session_id:';
const HISTORY_PAGE_LIMIT = 100;
const MAX_HISTORY_PAGES = 5;

function buildStorageKey(userId: string): string {
  const normalizedUserId = userId.trim();
  return `${SESSION_STORAGE_PREFIX}${normalizedUserId || 'anonymous'}`;
}

function readOrCreateSessionId(userId: string): string {
  const storageKey = buildStorageKey(userId);

  try {
    const existing = window.localStorage.getItem(storageKey);
    if (existing && existing.trim().length > 0) {
      return existing.trim();
    }
  } catch {
    // Si localStorage no está disponible (modo privado o políticas del navegador), se usa sesión en memoria.
  }

  const generated = globalThis.crypto.randomUUID();
  try {
    window.localStorage.setItem(storageKey, generated);
  } catch {
    // Ignorar errores de almacenamiento persistente sin interrumpir el flujo del Copiloto.
  }

  return generated;
}

function persistSessionId(userId: string, sessionId: string): void {
  const storageKey = buildStorageKey(userId);
  try {
    window.localStorage.setItem(storageKey, sessionId);
  } catch {
    // Ignorar errores de escritura en localStorage.
  }
}

function assertNoGraphQLErrors(errors: readonly GraphQLErrorItem[] | undefined): void {
  if (!errors || errors.length === 0) {
    return;
  }

  const details = errors
    .map((err) => err.message?.trim() || err.errorType?.trim() || 'Error GraphQL desconocido')
    .join('; ');
  throw new Error(details);
}

function sanitizeOptionalFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function mapRawRecordToChatMessage(record: RawCopilotMessageRecord): CopilotChatMessage | null {
  const content = typeof record.content === 'string' ? record.content.trim() : '';
  if (!content) {
    return null;
  }

  const normalizedRole = record.role?.trim().toUpperCase();
  if (normalizedRole !== 'USER' && normalizedRole !== 'ASSISTANT') {
    return null;
  }

  return {
    id: record.id,
    role: normalizedRole,
    content,
    citations: normalizedRole === 'ASSISTANT' ? parseCopilotCitations(record.citationsJson) : [],
    modelUsed: record.modelUsed ?? null,
    latencyMs: sanitizeOptionalFiniteNumber(record.latencyMs),
    tokensUsed: sanitizeOptionalFiniteNumber(record.tokensUsed),
    inputTokens: null,
    outputTokens: null,
    createdAt: record.createdAt ?? null,
    pending: false,
  };
}

function createMonotonicAssistantIso(userIso: string): string {
  const userMs = Date.parse(userIso);
  const nowMs = Date.now();
  const safeMs = Number.isFinite(userMs) ? Math.max(nowMs, userMs + 1) : nowMs;
  return new Date(safeMs).toISOString();
}

/**
 * Administra la sesión persistente del Copiloto IA, la carga histórica en AppSync
 * y el envío optimista de preguntas hacia la mutación `askCopilot` (Amazon Bedrock).
 */
export function useCopilotSession(userId: string): CopilotSessionState {
  const [sessionId, setSessionId] = useState<string>(() => readOrCreateSessionId(userId));
  const [messages, setMessages] = useState<CopilotChatMessage[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState<boolean>(true);
  const [isSending, setIsSending] = useState<boolean>(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [reloadCounter, setReloadCounter] = useState<number>(0);

  const isMountedRef = useRef<boolean>(true);
  const sendingLockRef = useRef<boolean>(false);
  const previousUserIdRef = useRef<string>(userId);
  const activeSessionIdRef = useRef<string>(sessionId);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Si cambia el usuario autenticado, resuelve su sesión propia en localStorage y limpia la vista previa.
  useEffect(() => {
    if (previousUserIdRef.current === userId) {
      return;
    }

    previousUserIdRef.current = userId;
    const nextSessionId = readOrCreateSessionId(userId);
    activeSessionIdRef.current = nextSessionId;
    setSessionId(nextSessionId);
    setMessages([]);
    setHistoryError(null);
    setSendError(null);
  }, [userId]);

  useEffect(() => {
    activeSessionIdRef.current = sessionId;
    let active = true;
    const targetSessionId = sessionId;

    setIsLoadingHistory(true);
    setHistoryError(null);

    const loadHistory = async (): Promise<void> => {
      try {
        const client = getDataClient();
        const copilotMessageModel: CopilotMessageQuerySource = client.models.CopilotMessage;
        const collected: CopilotChatMessage[] = [];
        let nextToken: string | null | undefined;

        for (let page = 0; page < MAX_HISTORY_PAGES; page += 1) {
          const response = await copilotMessageModel.listCopilotMessagesBySession(
            { sessionId: targetSessionId },
            {
              sortDirection: 'ASC',
              limit: HISTORY_PAGE_LIMIT,
              ...(nextToken ? { nextToken } : {}),
            },
          );

          if (!active || activeSessionIdRef.current !== targetSessionId) {
            return;
          }

          assertNoGraphQLErrors(response.errors);

          for (const item of response.data) {
            const mapped = mapRawRecordToChatMessage(item);
            if (mapped) {
              collected.push(mapped);
            }
          }

          nextToken = response.nextToken;
          if (!nextToken) {
            break;
          }
        }

        if (!active || activeSessionIdRef.current !== targetSessionId) {
          return;
        }

        setMessages(sortCopilotMessagesChronologically(collected));
        setHistoryError(null);
        setIsLoadingHistory(false);
      } catch (error: unknown) {
        if (!active || activeSessionIdRef.current !== targetSessionId) {
          return;
        }

        setHistoryError(mapCopilotErrorToSpanish(error));
        setIsLoadingHistory(false);
      }
    };

    void loadHistory();

    return () => {
      active = false;
    };
  }, [sessionId, reloadCounter]);

  const reloadHistory = useCallback(() => {
    setReloadCounter((prev) => prev + 1);
  }, []);

  const clearSendError = useCallback(() => {
    setSendError(null);
  }, []);

  const startNewSession = useCallback(() => {
    if (sendingLockRef.current) {
      return;
    }

    const freshSessionId = globalThis.crypto.randomUUID();
    persistSessionId(userId, freshSessionId);
    activeSessionIdRef.current = freshSessionId;
    setSessionId(freshSessionId);
    setMessages([]);
    setHistoryError(null);
    setSendError(null);
  }, [userId]);

  const sendQuestion = useCallback(
    async (question: string, focusDocumentId?: string | null): Promise<boolean> => {
      if (sendingLockRef.current) {
        return false;
      }

      const validation = validateCopilotQuestion(question);
      if (!validation.ok) {
        setSendError(validation.reason);
        return false;
      }

      const validQuestion = validation.value;
      const targetSessionId = activeSessionIdRef.current;
      const normalizedFocusId = focusDocumentId?.trim() || undefined;
      const optimisticId = `optimistic-user-${globalThis.crypto.randomUUID()}`;
      const optimisticCreatedAt = new Date().toISOString();

      const optimisticUserMessage: CopilotChatMessage = {
        id: optimisticId,
        role: 'USER',
        content: validQuestion,
        citations: [],
        createdAt: optimisticCreatedAt,
        pending: true,
      };

      sendingLockRef.current = true;
      setIsSending(true);
      setSendError(null);
      setMessages((prev) => sortCopilotMessagesChronologically([...prev, optimisticUserMessage]));

      try {
        const client = getDataClient();
        const mutations: CopilotMutationSource = client.mutations;
        const response = await mutations.askCopilot({
          sessionId: targetSessionId,
          question: validQuestion,
          ...(normalizedFocusId ? { focusDocumentId: normalizedFocusId } : {}),
        });

        if (!isMountedRef.current || activeSessionIdRef.current !== targetSessionId) {
          return false;
        }

        assertNoGraphQLErrors(response.errors);

        const payload = response.data;
        if (!payload || typeof payload.answer !== 'string' || payload.answer.trim().length === 0) {
          throw new Error('AWS AppSync no devolvió una respuesta válida del Copiloto IA.');
        }

        const inputTokens = sanitizeOptionalFiniteNumber(payload.inputTokens);
        const outputTokens = sanitizeOptionalFiniteNumber(payload.outputTokens);
        const tokensUsed = (inputTokens ?? 0) + (outputTokens ?? 0);
        const citations = parseCopilotCitations(payload.citations ?? []);
        const assistantMessageId =
          payload.messageId && payload.messageId.trim().length > 0
            ? payload.messageId.trim()
            : `assistant-${globalThis.crypto.randomUUID()}`;

        const assistantMessage: CopilotChatMessage = {
          id: assistantMessageId,
          role: 'ASSISTANT',
          content: payload.answer.trim(),
          citations,
          modelUsed: payload.modelUsed,
          latencyMs: sanitizeOptionalFiniteNumber(payload.latencyMs),
          tokensUsed,
          inputTokens,
          outputTokens,
          createdAt: createMonotonicAssistantIso(optimisticCreatedAt),
          pending: false,
        };

        setMessages((prev) => {
          const confirmed = prev.map((item) =>
            item.id === optimisticId ? { ...item, pending: false } : item,
          );
          return sortCopilotMessagesChronologically([...confirmed, assistantMessage]);
        });

        return true;
      } catch (error: unknown) {
        if (!isMountedRef.current || activeSessionIdRef.current !== targetSessionId) {
          return false;
        }

        setMessages((prev) => prev.filter((item) => item.id !== optimisticId));
        setSendError(mapCopilotErrorToSpanish(error));
        return false;
      } finally {
        sendingLockRef.current = false;
        if (isMountedRef.current) {
          setIsSending(false);
        }
      }
    },
    [],
  );

  return {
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
  };
}
