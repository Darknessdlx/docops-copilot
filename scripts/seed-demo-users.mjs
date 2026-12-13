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
import {
  DEFAULT_ENV_PATH,
  parseCliFlags,
  parseEnvFileContent,
  resolveDemoAccountsFromEnv,
  resolveSeedRuntimeOptions,
  resolveTargetCognitoConfig,
} from './seedDemoUsersConfig.mjs';

function printHelp() {
  console.log(`Uso: node scripts/seed-demo-users.mjs [opciones]

Siembra o actualiza las 2 cuentas demo RBAC (OPERATOR y FINANCE_APPROVER) en Amazon Cognito.

Opciones:
  --user-pool-id <id>  ID del User Pool objetivo (default: COGNITO_USER_POOL_ID; omite leer amplify_outputs.json)
  --region <region>    Region AWS de Cognito (default: AWS_REGION, region del User Pool o us-east-1)
  --outputs <ruta>     Ruta a amplify_outputs*.json (default: AMPLIFY_OUTPUTS_PATH o amplify_outputs.json)
  --env <ruta>         Ruta al archivo de entorno (default: SEED_ENV_FILE o .env.local)
  --profile <nombre>   Perfil de AWS CLI (default: AWS_PROFILE)
  --help, -h           Muestra esta ayuda y termina

Variables de entorno requeridas (en entorno o archivo .env):
  VITE_DEMO_OPERATOR_EMAIL
  VITE_DEMO_OPERATOR_PASSWORD
  VITE_DEMO_FINANCE_EMAIL
  VITE_DEMO_FINANCE_PASSWORD

Variables opcionales de destino:
  COGNITO_USER_POOL_ID   Apunta directo al User Pool de produccion sin tocar amplify_outputs.json
  AWS_REGION             Region AWS de respaldo
  AMPLIFY_OUTPUTS_PATH   Ruta alterna a amplify_outputs.prod.json
  SEED_ENV_FILE          Ruta alterna a .env.prod.local
  AWS_PROFILE            Perfil AWS CLI (ej. docops-dev)

Ejemplos en Windows PowerShell 5.1 (produccion sin tocar amplify_outputs.json):
  $env:AWS_PROFILE = "docops-dev"
  $env:COGNITO_USER_POOL_ID = "us-east-1_<PROD_POOL_ID>"
  npm run seed:demo-users

  node scripts/seed-demo-users.mjs --user-pool-id "us-east-1_<PROD_POOL_ID>" --region us-east-1 --profile docops-dev
  node scripts/seed-demo-users.mjs --outputs amplify_outputs.prod.json --profile docops-dev
`);
}

function loadEnvFileIfExists(envFilePath) {
  if (!fs.existsSync(envFilePath)) {
    return false;
  }

  const content = fs.readFileSync(envFilePath, 'utf8');
  const parsed = parseEnvFileContent(content);

  for (const [key, value] of Object.entries(parsed)) {
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }

  return true;
}

function readAmplifyOutputsJson(outputsPath, outputsExplicit) {
  if (!fs.existsSync(outputsPath)) {
    if (outputsExplicit) {
      throw new Error(
        `No se encontro el archivo de salidas '${outputsPath}'. Verifica la ruta o pasa '--user-pool-id <ID>' / 'COGNITO_USER_POOL_ID' para apuntar directo a Cognito.`,
      );
    }
    throw new Error(
      `No se encontro '${outputsPath}'. Ejecuta 'npx ampx sandbox --profile docops-dev' para sandbox local, o pasa '--user-pool-id <ID>' / 'COGNITO_USER_POOL_ID' / '--outputs amplify_outputs.prod.json' para produccion.`,
    );
  }

  try {
    return JSON.parse(fs.readFileSync(outputsPath, 'utf8'));
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`No se pudo parsear '${outputsPath}' como JSON valido: ${detail}`);
  }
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
  const cliFlags = parseCliFlags(process.argv.slice(2));
  if (cliFlags.help) {
    printHelp();
    return;
  }

  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const repoRoot = path.resolve(scriptDir, '..');

  const explicitEnvSetting = cliFlags.env || process.env.SEED_ENV_FILE?.trim() || undefined;
  const requestedEnvFile = explicitEnvSetting || DEFAULT_ENV_PATH;
  const envPath = path.resolve(process.cwd(), requestedEnvFile);

  const envLoaded = loadEnvFileIfExists(envPath);
  if (explicitEnvSetting && !envLoaded) {
    throw new Error(`No se encontro el archivo de entorno especificado '${envPath}'.`);
  }
  if (!envLoaded && !explicitEnvSetting && requestedEnvFile === DEFAULT_ENV_PATH) {
    const fallbackEnvPath = path.join(repoRoot, DEFAULT_ENV_PATH);
    loadEnvFileIfExists(fallbackEnvPath);
  }

  const options = resolveSeedRuntimeOptions(cliFlags, process.env);
  const outputsPath = path.resolve(process.cwd(), options.outputs);
  const outputsJson = options.userPoolId
    ? undefined
    : readAmplifyOutputsJson(outputsPath, options.outputsExplicit);

  const { userPoolId, region, source } = resolveTargetCognitoConfig({
    options,
    outputsJson,
    resolvedOutputsPath: outputsPath,
  });
  const accounts = resolveDemoAccountsFromEnv(process.env);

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
    console.log(`  source: ${source}`);
    if (options.profile) {
      console.log(`  profile: ${options.profile}`);
    }
    for (const item of results) {
      console.log(`  [${item.status}] email=${item.email} | group=${item.group}`);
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
  const errMessage = error instanceof Error ? error.message : String(error);
  console.error(`[ERROR] (${errName}) ${errMessage}`);
  process.exitCode = 1;
});
