/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_DEMO_OPERATOR_EMAIL?: string | undefined;
  readonly VITE_DEMO_OPERATOR_PASSWORD?: string | undefined;
  readonly VITE_DEMO_FINANCE_EMAIL?: string | undefined;
  readonly VITE_DEMO_FINANCE_PASSWORD?: string | undefined;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
