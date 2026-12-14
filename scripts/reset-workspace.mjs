import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const DEFAULT_REGION = 'us-east-1';
const DEFAULT_TARGET = 'sandbox';
const DYNAMO_BATCH_LIMIT = 25;
const MANAGED_S3_PREFIX = 'documents/';
const TARGET_MODELS = [
  'AuditFinding',
  'AuditEvent',
  'CopilotMessage',
  'TelemetryMetric',
  'Document',
];

function printHelp() {
  console.log(`Uso: node scripts/reset-workspace.mjs [opciones]

Limpia las 5 tablas DynamoDB de AppSync (Document, AuditFinding, AuditEvent, CopilotMessage,
TelemetryMetric) y los objetos bajo 'documents/' en Amazon S3 sin afectar Cognito, SNS ni stacks CDK.

Opciones:
  --target <entorno>   Objetivo a limpiar: sandbox | prod | all (default: sandbox)
  --profile <nombre>   Perfil AWS CLI (default: AWS_PROFILE o docops-dev)
  --region <region>    Region AWS (default: AWS_REGION o us-east-1)
  --dry-run            Solo inspecciona recursos y conteos actuales sin eliminar datos
  --help, -h           Muestra esta ayuda y termina

Ejemplos en Windows PowerShell 5.1:
  node scripts/reset-workspace.mjs --target all --profile docops-dev --dry-run
  node scripts/reset-workspace.mjs --target all --profile docops-dev
  npm run reset:workspace -- --target sandbox --profile docops-dev
`);
}

function parseCliArgs(argv) {
  let target = DEFAULT_TARGET;
  let profile = process.env.AWS_PROFILE?.trim() || 'docops-dev';
  let region = process.env.AWS_REGION?.trim() || DEFAULT_REGION;
  let dryRun = false;
  let help = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      help = true;
      continue;
    }
    if (arg === '--dry-run') {
      dryRun = true;
      continue;
    }
    if (arg === '--target' || arg.startsWith('--target=')) {
      const value = arg.includes('=') ? arg.slice('--target='.length) : argv[++i];
      if (!value) {
        throw new Error('Falta valor para --target (usa sandbox, prod o all).');
      }
      target = value.trim().toLowerCase();
      continue;
    }
    if (arg === '--profile' || arg.startsWith('--profile=')) {
      const value = arg.includes('=') ? arg.slice('--profile='.length) : argv[++i];
      if (!value) {
        throw new Error('Falta valor para --profile.');
      }
      profile = value.trim();
      continue;
    }
    if (arg === '--region' || arg.startsWith('--region=')) {
      const value = arg.includes('=') ? arg.slice('--region='.length) : argv[++i];
      if (!value) {
        throw new Error('Falta valor para --region.');
      }
      region = value.trim();
      continue;
    }

    throw new Error(`Argumento no reconocido: ${arg}. Usa --help para ver opciones.`);
  }

  if (target !== 'sandbox' && target !== 'prod' && target !== 'all') {
    throw new Error(`Valor invalido para --target: "${target}". Valores validos: sandbox, prod, all.`);
  }

  return { target, profile, region, dryRun, help };
}

function runAwsCli(args, { profile, region, expectJson = true }) {
  const fullArgs = [...args];
  if (profile) {
    fullArgs.push('--profile', profile);
  }
  if (region) {
    fullArgs.push('--region', region);
  }
  if (expectJson) {
    fullArgs.push('--output', 'json');
  }

  const stdout = execFileSync('aws', fullArgs, {
    encoding: 'utf8',
    maxBuffer: 50 * 1024 * 1024,
  });

  if (!expectJson) {
    return stdout;
  }

  const trimmed = stdout.trim();
  return trimmed ? JSON.parse(trimmed) : {};
}

function withTempJsonFile(payload, callback) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'docops-reset-'));
  const filePath = path.join(tmpDir, 'payload.json');
  try {
    fs.writeFileSync(filePath, JSON.stringify(payload), 'utf8');
    return callback(`file://${filePath}`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function findRootStacks(allStacks, target) {
  const rootCandidates = allStacks.filter(
    (stack) => typeof stack.StackName === 'string' && !stack.ParentId,
  );

  const discovered = [];

  if (target === 'prod' || target === 'all') {
    const prodStacks = rootCandidates.filter((stack) =>
      /^amplify-[a-z0-9]+-main-branch-[a-z0-9]+$/i.test(stack.StackName),
    );
    for (const stack of prodStacks) {
      discovered.push({ envLabel: 'prod', stackName: stack.StackName });
    }
  }

  if (target === 'sandbox' || target === 'all') {
    const sandboxStacks = rootCandidates.filter((stack) =>
      /^amplify-docopscopilot-.*-sandbox-[a-z0-9]+$/i.test(stack.StackName),
    );
    for (const stack of sandboxStacks) {
      discovered.push({ envLabel: 'sandbox', stackName: stack.StackName });
    }
  }

  return discovered;
}

function discoverEnvironmentResources(rootStackName, allTableNames, awsOpts) {
  const rootResources = runAwsCli(
    ['cloudformation', 'list-stack-resources', '--stack-name', rootStackName],
    awsOpts,
  );
  const summaries = rootResources.StackResourceSummaries ?? [];

  const storageStack = summaries.find(
    (item) =>
      item.ResourceType === 'AWS::CloudFormation::Stack' &&
      typeof item.LogicalResourceId === 'string' &&
      item.LogicalResourceId.startsWith('storage'),
  );
  const dataStack = summaries.find(
    (item) =>
      item.ResourceType === 'AWS::CloudFormation::Stack' &&
      typeof item.LogicalResourceId === 'string' &&
      item.LogicalResourceId.startsWith('data'),
  );

  let bucketName = null;
  if (storageStack?.PhysicalResourceId) {
    const storageResources = runAwsCli(
      ['cloudformation', 'list-stack-resources', '--stack-name', storageStack.PhysicalResourceId],
      awsOpts,
    );
    const bucketSummary = (storageResources.StackResourceSummaries ?? []).find(
      (item) =>
        item.ResourceType === 'AWS::S3::Bucket' &&
        typeof item.LogicalResourceId === 'string' &&
        item.LogicalResourceId.toLowerCase().includes('docopsdocumentsbucket'),
    );
    bucketName = bucketSummary?.PhysicalResourceId ?? null;
  }

  let apiId = null;
  if (dataStack?.PhysicalResourceId) {
    const dataResources = runAwsCli(
      ['cloudformation', 'list-stack-resources', '--stack-name', dataStack.PhysicalResourceId],
      awsOpts,
    );
    const apiSummary = (dataResources.StackResourceSummaries ?? []).find(
      (item) => item.ResourceType === 'AWS::AppSync::GraphQLApi',
    );
    if (typeof apiSummary?.PhysicalResourceId === 'string') {
      const parts = apiSummary.PhysicalResourceId.split('/');
      apiId = parts[parts.length - 1] ?? null;
    }
  }

  const tables = [];
  if (apiId) {
    for (const modelName of TARGET_MODELS) {
      const expectedTableName = `${modelName}-${apiId}-NONE`;
      if (allTableNames.has(expectedTableName)) {
        tables.push({ modelName, tableName: expectedTableName });
      }
    }
  }

  return { bucketName, apiId, tables };
}

function scanAllTableIds(tableName, awsOpts) {
  return withTempJsonFile({ '#id': 'id' }, (exprFileUri) => {
    const response = runAwsCli(
      [
        'dynamodb',
        'scan',
        '--table-name',
        tableName,
        '--projection-expression',
        '#id',
        '--expression-attribute-names',
        exprFileUri,
      ],
      awsOpts,
    );

    const items = response.Items ?? [];
    const ids = [];
    for (const item of items) {
      const rawId = item?.id?.S;
      if (typeof rawId === 'string' && rawId.length > 0) {
        ids.push(rawId);
      }
    }
    return ids;
  });
}

function deleteDynamoIdsInBatches(tableName, ids, awsOpts) {
  let deleted = 0;

  for (let idx = 0; idx < ids.length; idx += DYNAMO_BATCH_LIMIT) {
    const batch = ids.slice(idx, idx + DYNAMO_BATCH_LIMIT);
    const requestPayload = {
      [tableName]: batch.map((id) => ({
        DeleteRequest: {
          Key: { id: { S: id } },
        },
      })),
    };

    withTempJsonFile(requestPayload, (requestFileUri) => {
      let pendingPayload = requestPayload;
      let attempt = 0;

      while (attempt < 5) {
        const result =
          attempt === 0
            ? runAwsCli(
                ['dynamodb', 'batch-write-item', '--request-items', requestFileUri],
                awsOpts,
              )
            : withTempJsonFile(pendingPayload, (retryUri) =>
                runAwsCli(
                  ['dynamodb', 'batch-write-item', '--request-items', retryUri],
                  awsOpts,
                ),
              );

        const unprocessed = result.UnprocessedItems?.[tableName] ?? [];
        if (unprocessed.length === 0) {
          deleted += batch.length;
          return;
        }

        pendingPayload = { [tableName]: unprocessed };
        attempt += 1;
      }

      const remaining = pendingPayload[tableName]?.length ?? 0;
      deleted += batch.length - remaining;
      if (remaining > 0) {
        throw new Error(
          `Quedaron ${remaining} elementos sin eliminar tras reintentos en ${tableName}.`,
        );
      }
    });
  }

  return deleted;
}

function countManagedS3Objects(bucketName, awsOpts) {
  const response = runAwsCli(
    [
      's3api',
      'list-objects-v2',
      '--bucket',
      bucketName,
      '--prefix',
      MANAGED_S3_PREFIX,
    ],
    awsOpts,
  );
  const contents = response.Contents ?? [];
  return contents.filter(
    (item) => typeof item.Key === 'string' && item.Key.length > MANAGED_S3_PREFIX.length,
  ).length;
}

function clearManagedS3Objects(bucketName, awsOpts) {
  runAwsCli(
    ['s3', 'rm', `s3://${bucketName}/${MANAGED_S3_PREFIX}`, '--recursive'],
    { ...awsOpts, expectJson: false },
  );
}

function main() {
  const options = parseCliArgs(process.argv.slice(2));
  if (options.help) {
    printHelp();
    return;
  }

  const awsOpts = { profile: options.profile, region: options.region };

  console.log(
    `[DocOps Reset] target=${options.target} | region=${options.region} | profile=${options.profile} | dryRun=${options.dryRun}`,
  );

  const stackListResp = runAwsCli(
    [
      'cloudformation',
      'list-stacks',
      '--stack-status-filter',
      'CREATE_COMPLETE',
      'UPDATE_COMPLETE',
    ],
    awsOpts,
  );
  const targetEnvs = findRootStacks(stackListResp.StackSummaries ?? [], options.target);

  if (targetEnvs.length === 0) {
    throw new Error(
      `No se encontraron stacks activos de DocOps Copilot para --target=${options.target} en ${options.region}.`,
    );
  }

  const tableListResp = runAwsCli(['dynamodb', 'list-tables'], awsOpts);
  const allTableNames = new Set(tableListResp.TableNames ?? []);

  for (const envTarget of targetEnvs) {
    console.log(`\n=== Entorno: ${envTarget.envLabel.toUpperCase()} (${envTarget.stackName}) ===`);
    const resources = discoverEnvironmentResources(
      envTarget.stackName,
      allTableNames,
      awsOpts,
    );

    if (!resources.apiId || resources.tables.length === 0) {
      throw new Error(
        `No se pudieron descubrir las tablas DynamoDB del stack ${envTarget.stackName}.`,
      );
    }
    if (!resources.bucketName) {
      throw new Error(
        `No se pudo descubrir el bucket S3 docopsDocuments del stack ${envTarget.stackName}.`,
      );
    }

    console.log(`AppSync API ID: ${resources.apiId}`);
    console.log(`Bucket S3: ${resources.bucketName}`);

    for (const table of resources.tables) {
      const ids = scanAllTableIds(table.tableName, awsOpts);
      if (options.dryRun) {
        console.log(`  [DRY-RUN] ${table.tableName}: ${ids.length} registro(s)`);
        continue;
      }

      if (ids.length === 0) {
        console.log(`  [OK] ${table.tableName}: ya estaba vacia (0)`);
        continue;
      }

      const deleted = deleteDynamoIdsInBatches(table.tableName, ids, awsOpts);
      const remaining = scanAllTableIds(table.tableName, awsOpts).length;
      console.log(
        `  [LIMPIO] ${table.tableName}: ${deleted} eliminado(s), restantes=${remaining}`,
      );
      if (remaining > 0) {
        throw new Error(`La tabla ${table.tableName} conservo ${remaining} registro(s).`);
      }
    }

    const s3CountBefore = countManagedS3Objects(resources.bucketName, awsOpts);
    if (options.dryRun) {
      console.log(
        `  [DRY-RUN] s3://${resources.bucketName}/${MANAGED_S3_PREFIX}: ${s3CountBefore} objeto(s)`,
      );
    } else if (s3CountBefore === 0) {
      console.log(
        `  [OK] s3://${resources.bucketName}/${MANAGED_S3_PREFIX}: ya estaba vacio (0)`,
      );
    } else {
      clearManagedS3Objects(resources.bucketName, awsOpts);
      const s3CountAfter = countManagedS3Objects(resources.bucketName, awsOpts);
      console.log(
        `  [LIMPIO] s3://${resources.bucketName}/${MANAGED_S3_PREFIX}: ${s3CountBefore} eliminado(s), restantes=${s3CountAfter}`,
      );
      if (s3CountAfter > 0) {
        throw new Error(
          `El bucket ${resources.bucketName} conservo ${s3CountAfter} objeto(s) en ${MANAGED_S3_PREFIX}.`,
        );
      }
    }
  }

  console.log(
    options.dryRun
      ? '\n[DRY-RUN COMPLETADO] No se elimino ningun dato.'
      : '\n[RESET COMPLETADO] Entornos limpios en 0 registros y 0 archivos S3.',
  );
}

main();
