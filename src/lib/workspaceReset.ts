import { getDataClient } from './amplifyClient';

export interface ResetWorkspaceSummary {
  readonly documentsDeleted: number;
  readonly findingsDeleted: number;
  readonly auditEventsDeleted: number;
  readonly copilotMessagesDeleted: number;
  readonly telemetryMetricsDeleted: number;
  readonly s3ObjectsDeleted: number;
  readonly resetByEmail: string;
  readonly resetAt: string;
}

interface GraphQLErrorItem {
  readonly message?: string;
  readonly errorType?: string;
}

interface ResetMutationsClient {
  readonly resetDemoWorkspace: () => Promise<{
    readonly data?: ResetWorkspaceSummary | null;
    readonly errors?: readonly GraphQLErrorItem[];
  }>;
}

function mapResetErrorToSpanish(rawMessage: string): string {
  const normalized = rawMessage.trim();
  const lower = normalized.toLowerCase();

  if (
    lower.includes('unauthorized') ||
    lower.includes('not authorized') ||
    lower.includes('acceso denegado')
  ) {
    return 'No tienes permisos en Cognito para reiniciar el entorno. Inicia sesión como Operador o Aprobador de Finanzas.';
  }

  if (lower.includes('network') || lower.includes('failed to fetch') || lower.includes('timeout')) {
    return 'No se pudo conectar con AWS AppSync para reiniciar el entorno. Verifica tu conexión e inténtalo de nuevo.';
  }

  return normalized || 'Error inesperado al reiniciar el entorno en AWS.';
}

function extractMutationError(
  errors: readonly GraphQLErrorItem[] | undefined,
  error: unknown,
): string {
  if (errors && errors.length > 0) {
    const firstMsg = errors
      .map((err) => err.message?.trim() || err.errorType?.trim() || '')
      .find((msg) => msg.length > 0);
    if (firstMsg) {
      return mapResetErrorToSpanish(firstMsg);
    }
  }

  if (error instanceof Error) {
    return mapResetErrorToSpanish(error.message);
  }
  if (typeof error === 'string') {
    return mapResetErrorToSpanish(error);
  }

  return 'No se pudo completar el reinicio del entorno en AWS.';
}

/**
 * Formatea un resumen compacto en español con los registros eliminados tras reiniciar el entorno.
 */
export function formatResetSummaryMessage(summary: ResetWorkspaceSummary): string {
  const totalAuxRecords =
    summary.findingsDeleted +
    summary.auditEventsDeleted +
    summary.copilotMessagesDeleted +
    summary.telemetryMetricsDeleted;

  return `Entorno reiniciado desde cero: ${summary.documentsDeleted} documento(s), ${summary.s3ObjectsDeleted} archivo(s) S3 y ${totalAuxRecords} registro(s) de auditoría, Copiloto y telemetría eliminados.`;
}

/**
 * Ejecuta la mutación real `resetDemoWorkspace` en AWS AppSync (DynamoDB + Amazon S3).
 */
export async function executeWorkspaceReset(): Promise<ResetWorkspaceSummary> {
  try {
    const client = getDataClient();
    const mutations: ResetMutationsClient = client.mutations;
    const response = await mutations.resetDemoWorkspace();

    if (response.errors && response.errors.length > 0) {
      throw new Error(extractMutationError(response.errors, null));
    }

    if (!response.data) {
      throw new Error(
        'AWS AppSync no devolvió confirmación del reinicio de entorno.',
      );
    }

    return response.data;
  } catch (error: unknown) {
    throw new Error(extractMutationError(undefined, error), { cause: error });
  }
}
