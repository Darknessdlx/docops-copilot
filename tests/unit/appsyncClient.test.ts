import { describe, expect, it } from 'vitest';
import {
  resolveAmplifyDataClientEnv,
  toScreamingSnakeCase,
} from '../../amplify/functions/shared/appsyncClient';

function createValidEnv(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    AWS_ACCESS_KEY_ID: 'TEST_ACCESS_KEY_ID',
    AWS_SECRET_ACCESS_KEY: 'TEST_SECRET_ACCESS_KEY',
    AWS_SESSION_TOKEN: 'TEST_SESSION_TOKEN',
    AWS_REGION: 'us-east-1',
    AMPLIFY_DATA_DEFAULT_NAME: 'amplifyData',
    AMPLIFY_DATA_GRAPHQL_ENDPOINT: 'https://appsync.example.invalid/graphql',
    AMPLIFY_DATA_MODEL_INTROSPECTION_SCHEMA_BUCKET_NAME: 'test-schema-bucket',
    AMPLIFY_DATA_MODEL_INTROSPECTION_SCHEMA_KEY: 'model-introspection.json',
    ...overrides,
  };
}

describe('toScreamingSnakeCase', () => {
  it('convierte identificadores camelCase, kebab-case y mixtos igual que NamingConverter', () => {
    expect(toScreamingSnakeCase('amplifyData')).toBe('AMPLIFY_DATA');
    expect(toScreamingSnakeCase('AMPLIFY_DATA')).toBe('AMPLIFY_DATA');
    expect(toScreamingSnakeCase('my-apiName')).toBe('MY_API_NAME');
    expect(toScreamingSnakeCase('XMLParser')).toBe('XML_PARSER');
    expect(toScreamingSnakeCase('apiV2')).toBe('API_V_2');
  });

  it('retorna cadena vacia cuando la entrada esta vacia o solo contiene separadores', () => {
    expect(toScreamingSnakeCase('')).toBe('');
    expect(toScreamingSnakeCase('   ---   ')).toBe('');
  });
});

describe('resolveAmplifyDataClientEnv', () => {
  it('resuelve y recorta espacios cuando AMPLIFY_DATA_DEFAULT_NAME es amplifyData', () => {
    const resolved = resolveAmplifyDataClientEnv(
      createValidEnv({
        AWS_ACCESS_KEY_ID: '  TEST_ACCESS_KEY_ID  ',
        AWS_REGION: ' us-east-1 ',
        AMPLIFY_DATA_DEFAULT_NAME: ' amplifyData ',
        AMPLIFY_DATA_GRAPHQL_ENDPOINT: ' https://appsync.example.invalid/graphql ',
      })
    );

    expect(resolved.AWS_ACCESS_KEY_ID).toBe('TEST_ACCESS_KEY_ID');
    expect(resolved.AWS_SECRET_ACCESS_KEY).toBe('TEST_SECRET_ACCESS_KEY');
    expect(resolved.AWS_SESSION_TOKEN).toBe('TEST_SESSION_TOKEN');
    expect(resolved.AWS_REGION).toBe('us-east-1');
    expect(resolved.AMPLIFY_DATA_DEFAULT_NAME).toBe('amplifyData');
    expect(resolved.AMPLIFY_DATA_GRAPHQL_ENDPOINT).toBe('https://appsync.example.invalid/graphql');
    expect(resolved.AMPLIFY_DATA_MODEL_INTROSPECTION_SCHEMA_BUCKET_NAME).toBe('test-schema-bucket');
    expect(resolved.AMPLIFY_DATA_MODEL_INTROSPECTION_SCHEMA_KEY).toBe('model-introspection.json');
  });

  it('resuelve correctamente cuando AMPLIFY_DATA_DEFAULT_NAME es AMPLIFY_DATA o my-apiName', () => {
    const fromScreaming = resolveAmplifyDataClientEnv(
      createValidEnv({
        AMPLIFY_DATA_DEFAULT_NAME: 'AMPLIFY_DATA',
      })
    );
    expect(fromScreaming.AMPLIFY_DATA_DEFAULT_NAME).toBe('AMPLIFY_DATA');
    expect(fromScreaming.AMPLIFY_DATA_GRAPHQL_ENDPOINT).toBe('https://appsync.example.invalid/graphql');

    const fromKebabCamel = resolveAmplifyDataClientEnv({
      AWS_ACCESS_KEY_ID: 'TEST_ACCESS_KEY_ID',
      AWS_SECRET_ACCESS_KEY: 'TEST_SECRET_ACCESS_KEY',
      AWS_SESSION_TOKEN: 'TEST_SESSION_TOKEN',
      AWS_REGION: 'us-east-1',
      AMPLIFY_DATA_DEFAULT_NAME: 'my-apiName',
      MY_API_NAME_GRAPHQL_ENDPOINT: 'https://custom.example.invalid/graphql',
      MY_API_NAME_MODEL_INTROSPECTION_SCHEMA_BUCKET_NAME: 'custom-bucket',
      MY_API_NAME_MODEL_INTROSPECTION_SCHEMA_KEY: 'custom-schema.json',
    });
    expect(fromKebabCamel.MY_API_NAME_GRAPHQL_ENDPOINT).toBe('https://custom.example.invalid/graphql');
    expect(fromKebabCamel.MY_API_NAME_MODEL_INTROSPECTION_SCHEMA_BUCKET_NAME).toBe('custom-bucket');
    expect(fromKebabCamel.MY_API_NAME_MODEL_INTROSPECTION_SCHEMA_KEY).toBe('custom-schema.json');
  });

  it('lista todas las variables base faltantes cuando el entorno esta vacio', () => {
    expect(() => resolveAmplifyDataClientEnv({})).toThrowError(
      /AWS_ACCESS_KEY_ID.*AWS_SECRET_ACCESS_KEY.*AWS_SESSION_TOKEN.*AWS_REGION.*AMPLIFY_DATA_DEFAULT_NAME/
    );
  });

  it('rechaza variables AWS faltantes o en blanco junto con claves AMPLIFY_DATA_* faltantes', () => {
    const envWithGaps = createValidEnv({
      AWS_ACCESS_KEY_ID: '   ',
      AWS_SESSION_TOKEN: undefined,
      AMPLIFY_DATA_GRAPHQL_ENDPOINT: '',
      AMPLIFY_DATA_MODEL_INTROSPECTION_SCHEMA_KEY: undefined,
    });

    let caughtError: Error | undefined;
    try {
      resolveAmplifyDataClientEnv(envWithGaps);
    } catch (error: unknown) {
      if (error instanceof Error) {
        caughtError = error;
      }
    }

    expect(caughtError).toBeInstanceOf(Error);
    expect(caughtError?.message).toContain('AWS_ACCESS_KEY_ID');
    expect(caughtError?.message).toContain('AWS_SESSION_TOKEN');
    expect(caughtError?.message).toContain('AMPLIFY_DATA_GRAPHQL_ENDPOINT');
    expect(caughtError?.message).toContain('AMPLIFY_DATA_MODEL_INTROSPECTION_SCHEMA_KEY');
    expect(caughtError?.message).not.toContain('AMPLIFY_DATA_MODEL_INTROSPECTION_SCHEMA_BUCKET_NAME');
  });

  it('rechaza AMPLIFY_DATA_DEFAULT_NAME compuesto unicamente por separadores', () => {
    expect(() =>
      resolveAmplifyDataClientEnv(
        createValidEnv({
          AMPLIFY_DATA_DEFAULT_NAME: '---',
        })
      )
    ).toThrowError(/AMPLIFY_DATA_DEFAULT_NAME/);
  });
});
