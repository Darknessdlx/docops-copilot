import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AdminAddUserToGroupCommand,
  AdminCreateUserCommand,
  AdminGetUserCommand,
  AdminSetUserPasswordCommand,
  AdminUpdateUserAttributesCommand,
  CognitoIdentityProviderClient,
} from '@aws-sdk/client-cognito-identity-provider';

const REQUIRED_ENV_KEYS = [
  'VITE_DEMO_OPERATOR_EMAIL',
  'VITE_DEMO_OPERATOR_PASSWORD',
  'VITE_DEMO_FINANCE_EMAIL',
  'VITE_DEMO_FINANCE_PASSWORD',
];

function printHelp() {
  console.log(`Uso: node scripts/seed-demo-users.mjs [opciones]

Siembra o actualiza las 2 cuentas demo RBAC (OPERATOR y FINANCE_APPROVER) en Amazon Cognito.

Opciones:
  --profile <nombre>   Perfil de AWS CLI (por defecto: AWS_PROFILE)
  --outputs <ruta>     Ruta a amplify_outputs.json (por defecto: amplify_outputs.json)
  --env <ruta>         Ruta al archivo de entorno (por defecto: .env.local)
  --help, -h           Muestra esta ayuda y termina

Variables de entorno requeridas (en entorno o archivo .env.local):
  VITE_DEMO_OPERATOR_EMAIL
  VITE_DEMO_OPERATOR_PASSWORD
  VITE_DEMO_FINANCE_EMAIL
  VITE_DEMO_FINANCE_PASSWORD
`);
}

function parseCliArgs(argv) {
  const options = {
    profile: process.env.AWS_PROFILE?.trim() || undefined,
    outputs: 'amplify_outputs.json',
    env: '.env.local',
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];

    if (arg === '--help' || arg === '-h') {
      options.help = true;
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
      if (!nextValue || nextValue.startsWith('--')) {
        throw new Error(`La opcion ${flagName} requiere un valor.`);
      }
      i += 1;
      return nextValue.trim();
    };

    if (arg === '--profile' || arg.startsWith('--profile=')) {
      options.profile = readFlagValue('--profile');
    } else if (arg === '--outputs' || arg.startsWith('--outputs=')) {
      options.outputs = readFlagValue('--outputs');
    } else if (arg === '--env' || arg.startsWith('--env=')) {
      options.env = readFlagValue('--env');
    } else {
      throw new Error(`Argumento desconocido: ${arg}. Usa --help para ver opciones.`);
    }
  }

  return options;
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

function loadEnvFileIfExists(envFilePath) {
  if (!fs.existsSync(envFilePath)) {
    return false;
  }

  const content = fs.readFileSync(envFilePath, 'utf8');
  const lines = content.split(/\r?\n/);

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

    if (process.env[key] !== undefined) {
      continue;
    }

    const rawValue = withoutExport.slice(eqIndex + 1).trim();
    process.env[key] = stripSurroundingQuotes(rawValue);
  }

  return true;
}

function readAmplifyAuthConfig(outputsPath) {
  if (!fs.existsSync(outputsPath)) {
    throw new Error(
      `No se encontro '${outputsPath}'. Ejecuta primero 'npx ampx sandbox --profile docops-dev' en tu terminal antes de sembrar usuarios demo.`,
    );
  }

  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(outputsPath, 'utf8'));
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`No se pudo parsear '${outputsPath}' como JSON valido: ${detail}`);
  }

  const userPoolId =
    typeof parsed?.auth?.user_pool_id === 'string' ? parsed.auth.user_pool_id.trim() : '';
  if (!userPoolId) {
    throw new Error(
      `El archivo '${outputsPath}' no contiene 'auth.user_pool_id'. Verifica que el despliegue de Amplify Gen 2 haya finalizado correctamente.`,
    );
  }

  const region =
    (typeof parsed?.auth?.aws_region === 'string' && parsed.auth.aws_region.trim()) ||
    process.env.AWS_REGION?.trim() ||
    'us-east-1';

  return { userPoolId, region };
}

function validateRequiredDemoEnv() {
  const missing = [];
  for (const key of REQUIRED_ENV_KEYS) {
    const val = process.env[key];
    if (typeof val !== 'string' || val.trim().length === 0) {
      missing.push(key);
    }
  }

  if (missing.length > 0) {
    throw new Error(
      `Faltan variables de entorno requeridas o estan vacias: ${missing.join(', ')}. Configuralas en '.env.local' (basado en '.env.example') o en tu shell.`,
    );
  }

  const operatorEmail = process.env.VITE_DEMO_OPERATOR_EMAIL.trim();
  const operatorPassword = process.env.VITE_DEMO_OPERATOR_PASSWORD;
  const financeEmail = process.env.VITE_DEMO_FINANCE_EMAIL.trim();
  const financePassword = process.env.VITE_DEMO_FINANCE_PASSWORD;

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

function isUserNotFoundError(error) {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    error.name === 'UserNotFoundException'
  );
}

async function ensureDemoUser(client, userPoolId, account) {
  const { email, password, groupName } = account;
  let status = 'updated';

  try {
    await client.send(
      new AdminGetUserCommand({
        UserPoolId: userPoolId,
        Username: email,
      }),
    );

    await client.send(
      new AdminUpdateUserAttributesCommand({
        UserPoolId: userPoolId,
        Username: email,
        UserAttributes: [{ Name: 'email_verified', Value: 'true' }],
      }),
    );
  } catch (error) {
    if (!isUserNotFoundError(error)) {
      throw error;
    }

    await client.send(
      new AdminCreateUserCommand({
        UserPoolId: userPoolId,
        Username: email,
        MessageAction: 'SUPPRESS',
        UserAttributes: [
          { Name: 'email', Value: email },
          { Name: 'email_verified', Value: 'true' },
        ],
      }),
    );
    status = 'created';
  }

  await client.send(
    new AdminSetUserPasswordCommand({
      UserPoolId: userPoolId,
      Username: email,
      Password: password,
      Permanent: true,
    }),
  );

  await client.send(
    new AdminAddUserToGroupCommand({
      UserPoolId: userPoolId,
      Username: email,
      GroupName: groupName,
    }),
  );

  return {
    email,
    group: groupName,
    status,
  };
}

async function main() {
  const options = parseCliArgs(process.argv.slice(2));
  if (options.help) {
    printHelp();
    return;
  }

  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const repoRoot = path.resolve(scriptDir, '..');
  const envPath = path.resolve(process.cwd(), options.env);
  const outputsPath = path.resolve(process.cwd(), options.outputs);

  const envLoaded = loadEnvFileIfExists(envPath);
  if (!envLoaded && options.env === '.env.local') {
    const fallbackEnvPath = path.join(repoRoot, '.env.local');
    loadEnvFileIfExists(fallbackEnvPath);
  }

  const { userPoolId, region } = readAmplifyAuthConfig(outputsPath);
  const accounts = validateRequiredDemoEnv();

  const client = new CognitoIdentityProviderClient({
    region,
    ...(options.profile ? { profile: options.profile } : {}),
  });

  try {
    const results = [];
    for (const account of accounts) {
      const result = await ensureDemoUser(client, userPoolId, account);
      results.push(result);
    }

    console.log('Resumen de siembra de cuentas demo Cognito:');
    console.log(`  userPoolId: ${userPoolId}`);
    console.log(`  region: ${region}`);
    if (options.profile) {
      console.log(`  profile: ${options.profile}`);
    }
    for (const item of results) {
      console.log(
        `  [${item.status}] email=${item.email} | group=${item.group}`,
      );
    }
  } finally {
    client.destroy();
  }
}

main().catch((error) => {
  const errName =
    typeof error === 'object' && error !== null && 'name' in error
      ? String(error.name)
      : 'Error';
  const errMessage =
    error instanceof Error ? error.message : String(error);
  console.error(`[ERROR] (${errName}) ${errMessage}`);
  process.exitCode = 1;
});
