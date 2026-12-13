import { describe, expect, it } from 'vitest';
import {
  DEFAULT_AWS_REGION,
  DEFAULT_ENV_PATH,
  DEFAULT_OUTPUTS_PATH,
  extractRegionFromUserPoolId,
  isValidCognitoUserPoolId,
  parseCliFlags,
  parseEnvFileContent,
  resolveDemoAccountsFromEnv,
  resolveSeedRuntimeOptions,
  resolveTargetCognitoConfig,
} from '../../scripts/seedDemoUsersConfig.mjs';

describe('seedDemoUsersConfig — validacion de Cognito User Pool ID', () => {
  it('acepta formatos validos de Cognito User Pool ID y extrae la region', () => {
    expect(isValidCognitoUserPoolId('us-east-1_AbCdEf123')).toBe(true);
    expect(isValidCognitoUserPoolId('  eu-west-1_99ZxyA  ')).toBe(true);
    expect(extractRegionFromUserPoolId('us-east-1_AbCdEf123')).toBe('us-east-1');
    expect(extractRegionFromUserPoolId('eu-west-1_99ZxyA')).toBe('eu-west-1');
  });

  it('rechaza identificadores invalidos o incompletos', () => {
    expect(isValidCognitoUserPoolId('')).toBe(false);
    expect(isValidCognitoUserPoolId('bad-id')).toBe(false);
    expect(isValidCognitoUserPoolId('us-east-1_')).toBe(false);
    expect(isValidCognitoUserPoolId(undefined)).toBe(false);
    expect(extractRegionFromUserPoolId('invalid')).toBeUndefined();
  });
});

describe('seedDemoUsersConfig — parseCliFlags', () => {
  it('soporta banderas con espacio y con signo igual', () => {
    const parsed = parseCliFlags([
      '--user-pool-id',
      'us-east-1_ProdPool99',
      '--region=us-east-1',
      '--outputs',
      'amplify_outputs.prod.json',
      '--env=.env.prod.local',
      '--profile',
      'docops-dev',
    ]);

    expect(parsed).toEqual({
      profile: 'docops-dev',
      userPoolId: 'us-east-1_ProdPool99',
      region: 'us-east-1',
      outputs: 'amplify_outputs.prod.json',
      env: '.env.prod.local',
      help: false,
    });
  });

  it('reconoce --help y -h', () => {
    expect(parseCliFlags(['--help']).help).toBe(true);
    expect(parseCliFlags(['-h']).help).toBe(true);
  });

  it('falla ante valores vacios o banderas desconocidas', () => {
    expect(() => parseCliFlags(['--user-pool-id='])).toThrow(/valor no vacio/i);
    expect(() => parseCliFlags(['--user-pool-id', '--region', 'us-east-1'])).toThrow(
      /requiere un valor/i,
    );
    expect(() => parseCliFlags(['--unknown-flag'])).toThrow(/Argumento desconocido/i);
  });
});

describe('seedDemoUsersConfig — parseEnvFileContent', () => {
  it('parsea comentarios, prefijo export, comillas y saltos CRLF', () => {
    const content = [
      '# Comentario inicial',
      '',
      'VITE_DEMO_OPERATOR_EMAIL="operador@demo.local"',
      "export VITE_DEMO_OPERATOR_PASSWORD='Secreta!123'",
      'COGNITO_USER_POOL_ID=us-east-1_ProdPool99',
      'INVALID_LINE_WITHOUT_EQ',
    ].join('\r\n');

    expect(parseEnvFileContent(content)).toEqual({
      VITE_DEMO_OPERATOR_EMAIL: 'operador@demo.local',
      VITE_DEMO_OPERATOR_PASSWORD: 'Secreta!123',
      COGNITO_USER_POOL_ID: 'us-east-1_ProdPool99',
    });
  });
});

describe('seedDemoUsersConfig — resolveSeedRuntimeOptions y precedencia de destino', () => {
  it('aplica precedencia estricta CLI > env > defaults', () => {
    const cliFlags = parseCliFlags([
      '--user-pool-id',
      'us-east-1_CliPool12',
      '--outputs',
      'custom.json',
    ]);

    const options = resolveSeedRuntimeOptions(cliFlags, {
      AWS_PROFILE: 'docops-dev',
      COGNITO_USER_POOL_ID: 'us-east-1_EnvPool34',
      AWS_REGION: 'us-west-2',
      AMPLIFY_OUTPUTS_PATH: 'env-outputs.json',
      SEED_ENV_FILE: '.env.prod.local',
    });

    expect(options).toEqual({
      profile: 'docops-dev',
      userPoolId: 'us-east-1_CliPool12',
      userPoolIdSource: 'cli',
      region: 'us-west-2',
      regionSource: 'env',
      outputs: 'custom.json',
      outputsExplicit: true,
      env: '.env.prod.local',
      envExplicit: true,
      help: false,
    });
  });

  it('usa valores por defecto cuando no hay CLI ni variables de destino', () => {
    const options = resolveSeedRuntimeOptions(parseCliFlags([]), {});
    expect(options.outputs).toBe(DEFAULT_OUTPUTS_PATH);
    expect(options.outputsExplicit).toBe(false);
    expect(options.env).toBe(DEFAULT_ENV_PATH);
    expect(options.envExplicit).toBe(false);
    expect(options.userPoolId).toBeUndefined();
  });

  it('apunta directo a produccion con --user-pool-id sin requerir amplify_outputs.json', () => {
    const options = resolveSeedRuntimeOptions(
      parseCliFlags(['--user-pool-id', 'us-east-1_ProdPool77']),
      { AWS_REGION: 'eu-central-1' },
    );

    const resolved = resolveTargetCognitoConfig({
      options,
      outputsJson: undefined,
      resolvedOutputsPath: 'amplify_outputs.json',
    });

    expect(resolved).toEqual({
      userPoolId: 'us-east-1_ProdPool77',
      region: 'us-east-1',
      source: '--user-pool-id',
    });
  });

  it('apunta directo a produccion usando COGNITO_USER_POOL_ID e ignora sandbox local', () => {
    const options = resolveSeedRuntimeOptions(parseCliFlags([]), {
      COGNITO_USER_POOL_ID: 'us-east-1_ProdEnv88',
    });

    const resolved = resolveTargetCognitoConfig({
      options,
      outputsJson: {
        auth: {
          user_pool_id: 'us-east-1_SandboxIgnore01',
          aws_region: 'us-east-1',
        },
      },
      resolvedOutputsPath: 'amplify_outputs.json',
    });

    expect(resolved).toEqual({
      userPoolId: 'us-east-1_ProdEnv88',
      region: 'us-east-1',
      source: 'COGNITO_USER_POOL_ID',
    });
  });

  it('prioriza --user-pool-id CLI sobre COGNITO_USER_POOL_ID y outputsJson', () => {
    const options = resolveSeedRuntimeOptions(
      parseCliFlags(['--user-pool-id', 'us-east-1_CliWins01']),
      { COGNITO_USER_POOL_ID: 'us-east-1_EnvLoses02' },
    );

    const resolved = resolveTargetCognitoConfig({
      options,
      outputsJson: { auth: { user_pool_id: 'us-east-1_OutputsLoses03' } },
      resolvedOutputsPath: 'amplify_outputs.prod.json',
    });

    expect(resolved.userPoolId).toBe('us-east-1_CliWins01');
    expect(resolved.source).toBe('--user-pool-id');
  });

  it('rechaza formato invalido o conflicto explicito entre --region y el prefijo del User Pool', () => {
    const malformedOptions = resolveSeedRuntimeOptions(
      parseCliFlags(['--user-pool-id', 'pool-sin-region']),
      {},
    );
    expect(() => resolveTargetCognitoConfig({ options: malformedOptions })).toThrow(
      /formato esperado/i,
    );

    const mismatchOptions = resolveSeedRuntimeOptions(
      parseCliFlags(['--user-pool-id', 'us-east-1_ProdPool77', '--region', 'us-west-2']),
      {},
    );
    expect(() => resolveTargetCognitoConfig({ options: mismatchOptions })).toThrow(
      /Conflicto de region/i,
    );
  });

  it('usa outputsJson cuando no se pasa User Pool directo y falla si falta auth.user_pool_id', () => {
    const options = resolveSeedRuntimeOptions(
      parseCliFlags(['--outputs', 'amplify_outputs.prod.json']),
      {},
    );

    const resolved = resolveTargetCognitoConfig({
      options,
      outputsJson: {
        auth: {
          user_pool_id: 'us-east-1_FromFile55',
          aws_region: 'us-east-1',
        },
      },
      resolvedOutputsPath: 'C:/repo/amplify_outputs.prod.json',
    });

    expect(resolved).toEqual({
      userPoolId: 'us-east-1_FromFile55',
      region: DEFAULT_AWS_REGION,
      source: 'C:/repo/amplify_outputs.prod.json',
    });

    expect(() =>
      resolveTargetCognitoConfig({
        options,
        outputsJson: {},
        resolvedOutputsPath: 'C:/repo/amplify_outputs.prod.json',
      }),
    ).toThrow(/auth\.user_pool_id/i);
  });
});

describe('seedDemoUsersConfig — resolveDemoAccountsFromEnv', () => {
  it('retorna las cuentas OPERATOR y FINANCE_APPROVER con variables validas', () => {
    const accounts = resolveDemoAccountsFromEnv({
      VITE_DEMO_OPERATOR_EMAIL: '  operador@empresa.local  ',
      VITE_DEMO_OPERATOR_PASSWORD: 'OpPassword!2026',
      VITE_DEMO_FINANCE_EMAIL: 'finanzas@empresa.local',
      VITE_DEMO_FINANCE_PASSWORD: 'FinPassword!2026',
    });

    expect(accounts).toEqual([
      {
        groupName: 'OPERATOR',
        email: 'operador@empresa.local',
        password: 'OpPassword!2026',
      },
      {
        groupName: 'FINANCE_APPROVER',
        email: 'finanzas@empresa.local',
        password: 'FinPassword!2026',
      },
    ]);
  });

  it('rechaza variables faltantes o correos repetidos sin distinguir mayusculas', () => {
    expect(() =>
      resolveDemoAccountsFromEnv({
        VITE_DEMO_OPERATOR_EMAIL: 'operador@empresa.local',
      }),
    ).toThrow(/Faltan variables de entorno requeridas/i);

    expect(() =>
      resolveDemoAccountsFromEnv({
        VITE_DEMO_OPERATOR_EMAIL: 'mismo@empresa.local',
        VITE_DEMO_OPERATOR_PASSWORD: 'Password!1',
        VITE_DEMO_FINANCE_EMAIL: 'MISMO@empresa.local',
        VITE_DEMO_FINANCE_PASSWORD: 'Password!2',
      }),
    ).toThrow(/correos distintos/i);
  });
});
