import type { Schema } from '../../data/resource';
import { logStructured, resolveBedrockModels } from '../shared/runtimeConfig';

/**
 * Esqueleto inicial de la mutacion askCopilot; el motor Bedrock con citas se implementa en el Bloque 2.
 */
export const handler: Schema['askCopilot']['functionHandler'] = async (event) => {
  const startedAt = Date.now();
  const sessionId = event.arguments.sessionId.trim();
  const question = event.arguments.question.trim();
  const focusDocumentId = event.arguments.focusDocumentId?.trim();

  if (!sessionId || !question) {
    throw new Error('Los campos sessionId y question son obligatorios para consultar al Copiloto.');
  }

  const { reasoningModelId } = resolveBedrockModels(process.env);

  logStructured('INFO', {
    function: 'copilot-chat',
    stage: 'PENDING_BLOCK_2',
    sessionId,
    hasFocusDocument: Boolean(focusDocumentId),
    reasoningModelId,
    latencyMs: Date.now() - startedAt,
  });

  throw new Error('PENDING_BLOCK_2: El motor conversacional copilot-chat con Amazon Bedrock se implementa en el Bloque 2.');
};
