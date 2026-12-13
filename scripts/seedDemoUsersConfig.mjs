export const DEFAULT_AWS_REGION = 'us-east-1';
export const DEFAULT_OUTPUTS_PATH = 'amplify_outputs.json';
export const DEFAULT_ENV_PATH = '.env.local';

export const REQUIRED_DEMO_ENV_KEYS = [
  'VITE_DEMO_OPERATOR_EMAIL',
  'VITE_DEMO_OPERATOR_PASSWORD',
  'VITE_DEMO_FINANCE_EMAIL',
  'VITE_DEMO_FINANCE_PASSWORD',
];

const COGNITO_USER_POOL_ID_REGEX = /^[a-z]{2}-[a-z]+-\d_[A-Za-z0-9]+$/;

function readTrimmed(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function stripSurroundingQuotes(rawValue) {
  if (rawValue.length >= 2) {
    const first = rawValue[0];
    const last = rawValue[rawValue.length - 1];
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      return rawValue.slice(1, -1);
    }
  }
  return rawValue;
}

/**
 * Valida que el identificador de User Pool de Cognito cumpla el formato `<region>_<id>`.
 */
export function isValidCognitoUserPoolId(value) {
  const trimmed = readTrimmed(value);
  return trimmed.length > 0 && COGNITO_USER_POOL_ID_REGEX.test(trimmed);
}

/**
 * Extrae el prefijo de region AWS de un User Pool ID valido de Amazon Cognito.
 */
export function extractRegionFromUserPoolId(userPoolId) {
  if (!isValidCognitoUserPoolId(userPoolId)) {
    return undefined;
  }
  const trimmed = userPoolId.trim();
  const separatorIdx = trimmed.indexOf('_');
  return separatorIdx > 0 ? trimmed.slice(0, separatorIdx) : undefined;
}

/**
 * Parsea exclusivamente banderas CLI de `seed-demo-users.mjs` sin consultar `process.env`.
 */
export function parseCliFlags(argv) {
  const flags = {
    profile: undefined,
    userPoolId: undefined,
    region: undefined,
    outputs: undefined,
    env: undefined,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];

    if (arg === '--help' || arg === '-h') {
      flags.help = true;
      continue;
    }

    const readFlagValue = (flagName) => {
      if (arg.includes('=')) {
        const idx = arg.indexOf('=');
        const value = arg.slice(idx + 1).trim();
        if (!value) {
          throw new Error(`La opcion ${flagName} requiere un valor no vacio.`);
        }
        return value;
      }
      const nextValue = argv[i + 1];
      if (!nextValue || nextValue.startsWith('--') || nextValue === '-h') {
        throw new Error(`La opcion ${flagName} requiere un valor.`);
      }
      i += 1;
      const trimmedNext = nextValue.trim();
      if (!trimmedNext) {
        throw new Error(`La opcion ${flagName} requiere un valor no vacio.`);
      }
      return trimmedNext;
    };

    if (arg === '--profile' || arg.startsWith('--profile=')) {
      flags.profile = readFlagValue('--profile');
    } else if (arg === '--user-pool-id' || arg.startsWith('--user-pool-id=')) {
      flags.userPoolId = readFlagValue('--user-pool-id');
    } else if (arg === '--region' || arg.startsWith('--region=')) {
      flags.region = readFlagValue('--region');
    } else if (arg === '--outputs' || arg.startsWith('--outputs=')) {
      flags.outputs = readFlagValue('--outputs');
    } else if (arg === '--env' || arg.startsWith('--env=')) {
      flags.env = readFlagValue('--env');
    } else {
      throw new Error(`Argumento desconocido: ${arg}. Usa --help para ver opciones.`);
    }
  }

  return flags;
}

/**
 * Parsea el contenido de un archivo `.env` respetando comentarios, prefijo `export` y comillas.
 */
export function parseEnvFileContent(content) {
  const parsed = {};
  const lines = String(content).split(/\r?\n/);

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }

    const withoutExport = trimmed.startsWith('export ')
      ? trimmed.slice('export '.length).trim()
      : trimmed;

    const eqIndex = withoutExport.indexOf('=');
    if (eqIndex <= 0) {
      continue;
    }

    const key = withoutExport.slice(0, eqIndex).trim();
    if (!key) {
      continue;
    }

    const rawValue = withoutExport.slice(eqIndex + 1).trim();
    parsed[key] = stripSurroundingQuotes(rawValue);
  }

  return parsed;
}

/**
 * Resuelve las opciones de ejecucion aplicando precedencia estricta `CLI > env > defaults`.
 */
export function resolveSeedRuntimeOptions(cliFlags, env = {}) {
  const cliProfile = readTrimmed(cliFlags?.profile);
  const envProfile = readTrimmed(env.AWS_PROFILE);

  const cliUserPoolId = readTrimmed(cliFlags?.userPoolId);
  const envUserPoolId = readTrimmed(env.COGNITO_USER_POOL_ID);

  const cliRegion = readTrimmed(cliFlags?.region);
  const envRegion = readTrimmed(env.AWS_REGION);

  const cliOutputs = readTrimmed(cliFlags?.outputs);
  const envOutputs = readTrimmed(env.AMPLIFY_OUTPUTS_PATH);

  const cliEnvFile = readTrimmed(cliFlags?.env);
  const envSeedFile = readTrimmed(env.SEED_ENV_FILE);

  return {
    profile: cliProfile || envProfile || undefined,
    userPoolId: cliUserPoolId || envUserPoolId || undefined,
    userPoolIdSource: cliUserPoolId ? 'cli' : envUserPoolId ? 'env' : undefined,
    region: cliRegion || envRegion || undefined,
    regionSource: cliRegion ? 'cli' : envRegion ? 'env' : undefined,
    outputs: cliOutputs || envOutputs || DEFAULT_OUTPUTS_PATH,
    outputsExplicit: Boolean(cliOutputs || envOutputs),
    env: cliEnvFile || envSeedFile || DEFAULT_ENV_PATH,
    envExplicit: Boolean(cliEnvFile || envSeedFile),
    help: Boolean(cliFlags?.help),
  };
}

/**
 * Resuelve el User Pool ID y la region AWS objetivo priorizando configuracion directa de produccion
 * sobre el archivo `amplify_outputs.json` local del sandbox.
 */
export function resolveTargetCognitoConfig({
  options,
  outputsJson,
  resolvedOutputsPath = DEFAULT_OUTPUTS_PATH,
}) {
  const cliRegion = options.regionSource === 'cli' ? readTrimmed(options.region) : '';
  const envRegion = options.regionSource === 'env' ? readTrimmed(options.region) : '';
  const directUserPoolId = readTrimmed(options.userPoolId);

  if (directUserPoolId) {
    if (!isValidCognitoUserPoolId(directUserPoolId)) {
      throw new Error(
        `El User Pool ID '${directUserPoolId}' no tiene el formato esperado '<region>_<id>' (ejemplo: 'us-east-1_AbCdEf123').`,
      );
    }

    const poolRegion = extractRegionFromUserPoolId(directUserPoolId);
    if (cliRegion && poolRegion && cliRegion !== poolRegion) {
      throw new Error(
        `Conflicto de region: --region '${cliRegion}' no coincide con el prefijo '${poolRegion}' del User Pool '${directUserPoolId}'.`,
      );
    }

    const region = cliRegion || poolRegion || envRegion || DEFAULT_AWS_REGION;
    const source =
      options.userPoolIdSource === 'cli' ? '--user-pool-id' : 'COGNITO_USER_POOL_ID';

    return {
      userPoolId: directUserPoolId,
      region,
      source,
    };
  }

  const authSection =
    typeof outputsJson === 'object' && outputsJson !== null ? outputsJson.auth : undefined;
  const outputsPoolId =
    typeof authSection === 'object' && authSection !== null
      ? readTrimmed(authSection.user_pool_id)
      : '';

  if (!outputsPoolId) {
    throw new Error(
      `El archivo '${resolvedOutputsPath}' no contiene 'auth.user_pool_id'. Verifica el despliegue o pasa '--user-pool-id' / 'COGNITO_USER_POOL_ID' para apuntar al User Pool de produccion.`,
    );
  }

  if (!isValidCognitoUserPoolId(outputsPoolId)) {
    throw new Error(
      `El campo 'auth.user_pool_id' ('${outputsPoolId}') en '${resolvedOutputsPath}' no tiene el formato esperado '<region>_<id>'.`,
    );
  }

  const poolRegion = extractRegionFromUserPoolId(outputsPoolId);
  if (cliRegion && poolRegion && cliRegion !== poolRegion) {
    throw new Error(
      `Conflicto de region: --region '${cliRegion}' no coincide con el prefijo '${poolRegion}' del User Pool '${outputsPoolId}'.`,
    );
  }

  const outputsRegion =
    typeof authSection === 'object' && authSection !== null
      ? readTrimmed(authSection.aws_region)
      : '';

  const region =
    cliRegion || outputsRegion || envRegion || poolRegion || DEFAULT_AWS_REGION;

  return {
    userPoolId: outputsPoolId,
    region,
    source: resolvedOutputsPath,
  };
}

/**
 * Valida las credenciales `VITE_DEMO_*` requeridas y retorna las dos cuentas RBAC a sembrar.
 */
export function resolveDemoAccountsFromEnv(env = {}) {
  const missing = [];
  for (const key of REQUIRED_DEMO_ENV_KEYS) {
    const val = env[key];
    if (typeof val !== 'string' || val.trim().length === 0) {
      missing.push(key);
    }
  }

  if (missing.length > 0) {
    throw new Error(
      `Faltan variables de entorno requeridas o estan vacias: ${missing.join(', ')}. Configuralas en '.env.local' (basado en '.env.example') o en tu shell.`,
    );
  }

  const operatorEmail = env.VITE_DEMO_OPERATOR_EMAIL.trim();
  const operatorPassword = env.VITE_DEMO_OPERATOR_PASSWORD;
  const financeEmail = env.VITE_DEMO_FINANCE_EMAIL.trim();
  const financePassword = env.VITE_DEMO_FINANCE_PASSWORD;

  if (operatorEmail.toLowerCase() === financeEmail.toLowerCase()) {
    throw new Error(
      'VITE_DEMO_OPERATOR_EMAIL y VITE_DEMO_FINANCE_EMAIL deben corresponder a correos distintos para validar RBAC.',
    );
  }

  return [
    {
      groupName: 'OPERATOR',
      email: operatorEmail,
      password: operatorPassword,
    },
    {
      groupName: 'FINANCE_APPROVER',
      email: financeEmail,
      password: financePassword,
    },
  ];
}
