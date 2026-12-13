import { Amplify } from 'aws-amplify';
import { generateClient } from 'aws-amplify/data';
import type { Schema } from '../../amplify/data/resource';
import outputs from '../../amplify_outputs.json';

export type DocOpsDataClient = ReturnType<typeof generateClient<Schema>>;

let amplifyConfigured = false;
let cachedDataClient: DocOpsDataClient | null = null;

/**
 * Configura Amplify Gen 2 de forma idempotente usando `amplify_outputs.json`.
 */
export function configureAmplify(): void {
  if (amplifyConfigured) {
    return;
  }

  Amplify.configure(outputs);
  amplifyConfigured = true;
}

/**
 * Retorna el cliente GraphQL tipado de AppSync como singleton tras asegurar la configuracion de Amplify.
 */
export function getDataClient(): DocOpsDataClient {
  configureAmplify();

  if (cachedDataClient === null) {
    cachedDataClient = generateClient<Schema>();
  }

  return cachedDataClient;
}

export type {
  DocOpsActiveView,
  DocOpsAuditFinding,
  DocOpsDocument,
  DocOpsDocumentStatus,
  DocOpsDocumentType,
  DocOpsFindingCategory,
  DocOpsRiskLevel,
  DocOpsRole,
  DocOpsTelemetryMetric,
  RoleExtractionResult,
} from './types';
export { extractUserRoleFromGroups } from './types';
