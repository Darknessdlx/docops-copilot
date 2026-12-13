export declare const DEFAULT_AWS_REGION = 'us-east-1';
export declare const DEFAULT_OUTPUTS_PATH = 'amplify_outputs.json';
export declare const DEFAULT_ENV_PATH = '.env.local';

export declare const REQUIRED_DEMO_ENV_KEYS: readonly [
  'VITE_DEMO_OPERATOR_EMAIL',
  'VITE_DEMO_OPERATOR_PASSWORD',
  'VITE_DEMO_FINANCE_EMAIL',
  'VITE_DEMO_FINANCE_PASSWORD',
];

export interface SeedCliFlags {
  readonly profile: string | undefined;
  readonly userPoolId: string | undefined;
  readonly region: string | undefined;
  readonly outputs: string | undefined;
  readonly env: string | undefined;
  readonly help: boolean;
}

export interface SeedRuntimeOptions {
  readonly profile: string | undefined;
  readonly userPoolId: string | undefined;
  readonly userPoolIdSource: 'cli' | 'env' | undefined;
  readonly region: string | undefined;
  readonly regionSource: 'cli' | 'env' | undefined;
  readonly outputs: string;
  readonly outputsExplicit: boolean;
  readonly env: string;
  readonly envExplicit: boolean;
  readonly help: boolean;
}

export interface AmplifyOutputsAuthShape {
  readonly auth?: {
    readonly user_pool_id?: string;
    readonly aws_region?: string;
  };
}

export interface ResolveTargetCognitoInput {
  readonly options: SeedRuntimeOptions;
  readonly outputsJson?: AmplifyOutputsAuthShape;
  readonly resolvedOutputsPath?: string;
}

export interface TargetCognitoConfig {
  readonly userPoolId: string;
  readonly region: string;
  readonly source: string;
}

export interface DemoAccountSeedTarget {
  readonly groupName: 'OPERATOR' | 'FINANCE_APPROVER';
  readonly email: string;
  readonly password: string;
}

export function isValidCognitoUserPoolId(value: string | undefined): boolean;
export function extractRegionFromUserPoolId(userPoolId: string | undefined): string | undefined;
export function parseCliFlags(argv: readonly string[]): SeedCliFlags;
export function parseEnvFileContent(content: string): Record<string, string>;
export function resolveSeedRuntimeOptions(
  cliFlags: Partial<SeedCliFlags>,
  env?: Readonly<Record<string, string | undefined>>,
): SeedRuntimeOptions;
export function resolveTargetCognitoConfig(input: ResolveTargetCognitoInput): TargetCognitoConfig;
export function resolveDemoAccountsFromEnv(
  env?: Readonly<Record<string, string | undefined>>,
): readonly DemoAccountSeedTarget[];
