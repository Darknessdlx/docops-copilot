import { Amplify } from 'aws-amplify';
import { generateClient, type Client } from 'aws-amplify/data';
import { getAmplifyDataClientConfig } from '@aws-amplify/backend/function/runtime';
import type { Schema } from '../../data/resource';

/**
 * Variables de entorno requeridas por getAmplifyDataClientConfig.
 * Derivado directamente de su firma porque @aws-amplify/backend/function/runtime solo reexporta la funcion.
 */
export type DataClientEnv = Parameters<typeof getAmplifyDataClientConfig>[0];

/**
 * Cliente AppSync tipado contra el esquema GraphQL de DocOps Copilot.
 */
export type AppSyncDataClient = Client<Schema>;

type AmplifyLibraryOptions = NonNullable<Parameters<typeof Amplify.configure>[1]>;

const BASE_REQUIRED_ENV_VARS = [
  'AWS_ACCESS_KEY_ID',
  'AWS_SECRET_ACCESS_KEY',
  'AWS_SESSION_TOKEN',
  'AWS_REGION',
  'AMPLIFY_DATA_DEFAULT_NAME',
] as const;

const DATA_CONFIG_KEY_SUFFIXES = [
  '_GRAPHQL_ENDPOINT',
  '_MODEL_INTROSPECTION_SCHEMA_BUCKET_NAME',
  '_MODEL_INTROSPECTION_SCHEMA_KEY',
] as const;

let cachedClientPromise: Promise<AppSyncDataClient> | null = null;

function readTrimmedEnv(env: NodeJS.ProcessEnv, key: string): string {
  const value = env[key];
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * Convierte identificadores camelCase, kebab-case o snake_case a SCREAMING_SNAKE_CASE
 * de forma deterministica y equivalente a NamingConverter.toScreamingSnakeCase.
 */
export function toScreamingSnakeCase(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) {
    return '';
  }

  const normalized = trimmed
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['\u2019]/g, '');

  const segmented = normalized
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([a-zA-Z])([0-9])/g, '$1 $2')
    .replace(/([0-9])([a-zA-Z])/g, '$1 $2');

  const words = segmented.match(/[A-Za-z0-9]+/g);
  return words ? words.join('_').toUpperCase() : '';
}

/**
 * Valida y normaliza las variables de entorno requeridas por getAmplifyDataClientConfig
 * sin importar $amplify/env/*, reportando todas las claves faltantes o en blanco.
 */
export function resolveAmplifyDataClientEnv(env: NodeJS.ProcessEnv = process.env): DataClientEnv {
  const missingVars: string[] = [];

  for (const key of BASE_REQUIRED_ENV_VARS) {
    if (!readTrimmedEnv(env, key)) {
      missingVars.push(key);
    }
  }

  const dataName = readTrimmedEnv(env, 'AMPLIFY_DATA_DEFAULT_NAME');
  const prefix = dataName ? toScreamingSnakeCase(dataName) : '';

  if (dataName && !prefix) {
    missingVars.push('AMPLIFY_DATA_DEFAULT_NAME');
  } else if (prefix) {
    for (const suffix of DATA_CONFIG_KEY_SUFFIXES) {
      const envKey = `${prefix}${suffix}`;
      if (!readTrimmedEnv(env, envKey)) {
        missingVars.push(envKey);
      }
    }
  }

  if (missingVars.length > 0) {
    throw new Error(
      `Variables de entorno requeridas faltantes o vacias para AppSync IAM: ${missingVars.join(', ')}.`
    );
  }

  const endpointKey = `${prefix}_GRAPHQL_ENDPOINT`;
  const bucketKey = `${prefix}_MODEL_INTROSPECTION_SCHEMA_BUCKET_NAME`;
  const schemaKey = `${prefix}_MODEL_INTROSPECTION_SCHEMA_KEY`;

  return {
    ...env,
    AWS_ACCESS_KEY_ID: readTrimmedEnv(env, 'AWS_ACCESS_KEY_ID'),
    AWS_SECRET_ACCESS_KEY: readTrimmedEnv(env, 'AWS_SECRET_ACCESS_KEY'),
    AWS_SESSION_TOKEN: readTrimmedEnv(env, 'AWS_SESSION_TOKEN'),
    AWS_REGION: readTrimmedEnv(env, 'AWS_REGION'),
    AMPLIFY_DATA_DEFAULT_NAME: dataName,
    [endpointKey]: readTrimmedEnv(env, endpointKey),
    [bucketKey]: readTrimmedEnv(env, bucketKey),
    [schemaKey]: readTrimmedEnv(env, schemaKey),
  };
}

async function initializeAppSyncClient(env: NodeJS.ProcessEnv): Promise<AppSyncDataClient> {
  const dataEnv = resolveAmplifyDataClientEnv(env);
  const { resourceConfig } = await getAmplifyDataClientConfig(dataEnv);

  // Lee las credenciales vivas desde env en cada firma para tolerar rotacion en invocaciones calientes.
  const liveLibraryOptions: AmplifyLibraryOptions = {
    Auth: {
      credentialsProvider: {
        getCredentialsAndIdentityId: async () => {
          const accessKeyId = readTrimmedEnv(env, 'AWS_ACCESS_KEY_ID');
          const secretAccessKey = readTrimmedEnv(env, 'AWS_SECRET_ACCESS_KEY');
          const sessionToken = readTrimmedEnv(env, 'AWS_SESSION_TOKEN');

          if (!accessKeyId || !secretAccessKey || !sessionToken) {
            throw new Error(
              'Credenciales IAM activas faltantes en el entorno Lambda (AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, AWS_SESSION_TOKEN).'
            );
          }

          return {
            credentials: {
              accessKeyId,
              secretAccessKey,
              sessionToken,
            },
          };
        },
        clearCredentialsAndIdentityId: () => {
          // No-op: en AWS Lambda las credenciales temporales provienen de process.env.
        },
      },
    },
  };

  Amplify.configure(resourceConfig, liveLibraryOptions);
  return generateClient<Schema>({ authMode: 'iam' });
}

/**
 * Obtiene el cliente GraphQL de AppSync firmado con IAM. Cuando utiliza process.env,
 * reutiliza la promesa singleton para conservar el introspection schema entre invocaciones calientes.
 */
export async function getAppSyncClient(
  env: NodeJS.ProcessEnv = process.env
): Promise<AppSyncDataClient> {
  if (env !== process.env) {
    return initializeAppSyncClient(env);
  }

  if (!cachedClientPromise) {
    const pendingClient = initializeAppSyncClient(env).catch((error: unknown) => {
      if (cachedClientPromise === pendingClient) {
        cachedClientPromise = null;
      }
      throw error;
    });
    cachedClientPromise = pendingClient;
  }

  return cachedClientPromise;
}

/**
 * Limpia la promesa singleton cacheada del cliente AppSync (util tras fallos o en pruebas).
 */
export function resetAppSyncClientCache(): void {
  cachedClientPromise = null;
}
