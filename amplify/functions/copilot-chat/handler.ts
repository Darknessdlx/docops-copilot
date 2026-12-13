import { BedrockRuntimeClient, ConverseCommand } from '@aws-sdk/client-bedrock-runtime';
import type { Schema } from '../../data/resource';
import { getAppSyncClient, type AppSyncDataClient } from '../shared/appsyncClient';
import { parseCopilotResponse } from '../shared/bedrockParser';
import { calculateBedrockCallCostUsd } from '../shared/costCalculator';
import { DEFAULT_AWS_REGION, logStructured, resolveBedrockModels } from '../shared/runtimeConfig';
import {
  MAX_PORTFOLIO_DOCUMENTS,
  MAX_PORTFOLIO_FINDINGS,
  MAX_SESSION_HISTORY_MESSAGES,
  buildCopilotSystemPrompt,
  buildCopilotUserPrompt,
  buildPortfolioContext,
  ensureMonotonicIsoTimestamps,
  extractConverseOutputText,
  extractConverseUsage,
  orderSessionHistory,
  type CopilotDocumentRecord,
  type CopilotFindingRecord,
  type CopilotHistoryRecord,
} from './copilotHelpers';

interface GraphQLErrorItem {
  readonly message?: string;
  readonly errorType?: string;
}

const BEDROCK_CONVERSE_TIMEOUT_MS = 45_000;
const FOCUS_FINDINGS_FALLBACK_LIMIT = 20;
const MAX_FINDING_FALLBACK_PAGES = 5;
const BEDROCK_INFERENCE_CONFIG = {
  maxTokens: 2048,
  temperature: 0.1,
  topP: 0.9,
} as const;

const awsRegion = process.env.AWS_REGION?.trim() || DEFAULT_AWS_REGION;
const bedrockClient = new BedrockRuntimeClient({ region: awsRegion, maxAttempts: 2 });

function assertNoGraphQLErrors(
  errors: readonly GraphQLErrorItem[] | undefined,
  operation: string,
): void {
  if (!errors || errors.length === 0) {
    return;
  }

  const details = errors
    .map((err) => err.message?.trim() || err.errorType?.trim() || 'Error GraphQL desconocido')
    .join('; ');
  throw new Error(`Error GraphQL en ${operation}: ${details}`);
}

async function fetchSessionHistory(
  client: AppSyncDataClient,
  sessionId: string,
): Promise<readonly CopilotHistoryRecord[]> {
  const result = await client.models.CopilotMessage.listCopilotMessagesBySession(
    { sessionId },
    { sortDirection: 'DESC', limit: MAX_SESSION_HISTORY_MESSAGES },
  );
  assertNoGraphQLErrors(result.errors, 'CopilotMessage.listCopilotMessagesBySession');
  return result.data;
}

async function fetchFocusDocument(
  client: AppSyncDataClient,
  focusDocumentId: string | undefined,
): Promise<CopilotDocumentRecord | null> {
  if (!focusDocumentId) {
    return null;
  }
  const result = await client.models.Document.get({ id: focusDocumentId });
  assertNoGraphQLErrors(result.errors, 'Document.get(focusDocumentId)');
  return result.data;
}

async function fetchPortfolioDocuments(
  client: AppSyncDataClient,
): Promise<readonly CopilotDocumentRecord[]> {
  const result = await client.models.Document.list({ limit: MAX_PORTFOLIO_DOCUMENTS });
  assertNoGraphQLErrors(result.errors, 'Document.list');
  return result.data;
}

async function fetchPortfolioFindings(
  client: AppSyncDataClient,
  focusDocumentId: string | undefined,
): Promise<readonly CopilotFindingRecord[]> {
  const result = await client.models.AuditFinding.list({ limit: MAX_PORTFOLIO_FINDINGS });
  assertNoGraphQLErrors(result.errors, 'AuditFinding.list');
  const combined: CopilotFindingRecord[] = [...result.data];

  if (focusDocumentId && (Boolean(result.nextToken) || result.data.length >= MAX_PORTFOLIO_FINDINGS)) {
    let nextToken: string | null | undefined;
    let collectedFocusCount = 0;

    for (let page = 0; page < MAX_FINDING_FALLBACK_PAGES; page += 1) {
      const focusFindingsResult = await client.models.AuditFinding.list({
        filter: { documentId: { eq: focusDocumentId } },
        limit: FOCUS_FINDINGS_FALLBACK_LIMIT,
        ...(nextToken ? { nextToken } : {}),
      });
      assertNoGraphQLErrors(focusFindingsResult.errors, 'AuditFinding.list(focusDocumentId)');
      combined.push(...focusFindingsResult.data);
      collectedFocusCount += focusFindingsResult.data.length;
      nextToken = focusFindingsResult.nextToken;
      if (!nextToken || collectedFocusCount >= FOCUS_FINDINGS_FALLBACK_LIMIT) {
        break;
      }
    }
  }

  return combined;
}

/**
 * Handler de la mutacion askCopilot: recupera cartera documental desde AppSync,
 * consulta Amazon Bedrock Converse con grounding estricto y persiste mensajes y telemetria.
 */
export const handler: Schema['askCopilot']['functionHandler'] = async (event) => {
  const startedAt = Date.now();
  const sessionId = event.arguments.sessionId.trim();
  const question = event.arguments.question.trim();
  const focusDocumentId = event.arguments.focusDocumentId?.trim() || undefined;

  if (!sessionId || !question) {
    throw new Error('Los campos sessionId y question son obligatorios para consultar al Copiloto.');
  }

  const { reasoningModelId } = resolveBedrockModels(process.env);

  try {
    const client = await getAppSyncClient();

    const [rawHistory, focusDocument, documents, findings] = await Promise.all([
      fetchSessionHistory(client, sessionId),
      fetchFocusDocument(client, focusDocumentId),
      fetchPortfolioDocuments(client),
      fetchPortfolioFindings(client, focusDocumentId),
    ]);

    const portfolio = buildPortfolioContext({
      focusDocument,
      documents,
      findings,
    });
    const history = orderSessionHistory(rawHistory, MAX_SESSION_HISTORY_MESSAGES);
    const userPrompt = buildCopilotUserPrompt({
      question,
      portfolioContext: portfolio.contextText,
      history,
      ...(focusDocumentId ? { focusDocumentId } : {}),
    });

    const converseOutput = await bedrockClient.send(
      new ConverseCommand({
        modelId: reasoningModelId,
        system: [{ text: buildCopilotSystemPrompt() }],
        messages: [
          {
            role: 'user',
            content: [{ text: userPrompt }],
          },
        ],
        inferenceConfig: BEDROCK_INFERENCE_CONFIG,
      }),
      { abortSignal: AbortSignal.timeout(BEDROCK_CONVERSE_TIMEOUT_MS) },
    );

    const rawText = extractConverseOutputText(converseOutput);
    const { inputTokens, outputTokens } = extractConverseUsage(converseOutput);
    const parsed = parseCopilotResponse(rawText, portfolio.knownDocuments);
    const citations = parsed.citations.map((citation) => ({
      documentId: citation.documentId,
      title: citation.title,
      excerpt: citation.excerpt,
    }));

    const estimatedCostUsd = calculateBedrockCallCostUsd({
      modelId: reasoningModelId,
      inputTokens,
      outputTokens,
    });
    const finishedAt = Date.now();
    const latencyMs = Math.max(0, Math.round(finishedAt - startedAt));
    const { userCreatedAt, assistantCreatedAt } = ensureMonotonicIsoTimestamps(startedAt, finishedAt);

    const [userMessageResult, assistantMessageResult, telemetryResult] = await Promise.all([
      client.models.CopilotMessage.create({
        sessionId,
        role: 'USER',
        content: question,
        createdAt: userCreatedAt,
      }),
      client.models.CopilotMessage.create({
        sessionId,
        role: 'ASSISTANT',
        content: parsed.answer,
        citationsJson: JSON.stringify(citations),
        modelUsed: reasoningModelId,
        latencyMs,
        tokensUsed: inputTokens + outputTokens,
        createdAt: assistantCreatedAt,
      }),
      client.models.TelemetryMetric.create({
        operation: 'COPILOT_CHAT',
        modelId: reasoningModelId,
        latencyMs,
        inputTokens,
        outputTokens,
        estimatedCostUsd,
        cacheSavedUsd: 0,
      }),
    ]);

    assertNoGraphQLErrors(userMessageResult.errors, 'CopilotMessage.create(USER)');
    assertNoGraphQLErrors(assistantMessageResult.errors, 'CopilotMessage.create(ASSISTANT)');
    assertNoGraphQLErrors(telemetryResult.errors, 'TelemetryMetric.create(COPILOT_CHAT)');

    logStructured('INFO', {
      function: 'copilot-chat',
      stage: 'COPILOT_CHAT_COMPLETED',
      sessionId,
      focusDocumentId: focusDocumentId ?? null,
      modelId: reasoningModelId,
      citationsCount: citations.length,
      inputTokens,
      outputTokens,
      estimatedCostUsd,
      latencyMs,
    });

    return {
      answer: parsed.answer,
      citations,
      modelUsed: reasoningModelId,
      latencyMs,
      inputTokens,
      outputTokens,
      messageId: assistantMessageResult.data?.id ?? null,
    };
  } catch (error: unknown) {
    const errorMessage =
      error instanceof Error
        ? error.message
        : typeof error === 'string'
          ? error
          : 'Error desconocido al consultar al Copiloto.';
    const errorName = error instanceof Error ? error.name : 'CopilotChatError';

    logStructured('ERROR', {
      function: 'copilot-chat',
      stage: 'COPILOT_CHAT_FAILED',
      sessionId,
      focusDocumentId: focusDocumentId ?? null,
      errorName,
      errorMessage,
      latencyMs: Math.max(0, Math.round(Date.now() - startedAt)),
    });

    throw error instanceof Error ? error : new Error(errorMessage);
  }
};
