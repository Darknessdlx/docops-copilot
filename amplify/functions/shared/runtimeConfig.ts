/**
 * Configuracion de ejecucion compartida y logging estructurado JSON para las AWS Lambdas de DocOps Copilot.
 */

export const DEFAULT_AWS_REGION = 'us-east-1';
export const DEFAULT_BEDROCK_FAST_MODEL_ID = 'us.amazon.nova-lite-v1:0';
export const DEFAULT_BEDROCK_REASONING_MODEL_ID = 'us.amazon.nova-pro-v1:0';

/**
 * Configuracion resuelta de modelos Amazon Bedrock para Model Routing.
 */
export interface BedrockModelConfig {
  readonly fastModelId: string;
  readonly reasoningModelId: string;
}

/**
 * Niveles soportados para logs estructurados en Amazon CloudWatch.
 */
export type StructuredLogLevel = 'INFO' | 'WARN' | 'ERROR';

/**
 * Resuelve los IDs de modelos Amazon Bedrock desde variables de entorno con fallback deterministico.
 */
export function resolveBedrockModels(env: NodeJS.ProcessEnv = process.env): BedrockModelConfig {
  return {
    fastModelId: env.BEDROCK_FAST_MODEL_ID?.trim() || DEFAULT_BEDROCK_FAST_MODEL_ID,
    reasoningModelId: env.BEDROCK_REASONING_MODEL_ID?.trim() || DEFAULT_BEDROCK_REASONING_MODEL_ID,
  };
}

/**
 * Emite una linea JSON estructurada hacia CloudWatch Logs con timestamp ISO y nivel.
 */
export function logStructured(level: StructuredLogLevel, payload: Record<string, unknown>): void {
  const serialized = JSON.stringify({
    timestamp: new Date().toISOString(),
    level,
    ...payload,
  });

  switch (level) {
    case 'INFO':
      console.info(serialized);
      return;
    case 'WARN':
      console.warn(serialized);
      return;
    case 'ERROR':
      console.error(serialized);
      return;
  }
}
