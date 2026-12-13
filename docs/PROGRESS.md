# Progreso y Bitácora de Sesiones — DocOps Copilot

Este archivo es la **memoria viva entre conversaciones**. Cada sesión debe leerlo al comenzar y actualizarlo al terminar su bloque.

---

## 1. Estado General del Proyecto

| Campo | Valor actual |
| :--- | :--- |
| **Proyecto** | DocOps Copilot (Hackathon AWS Amplify + Código Facilito) |
| **Vertical** | Copilotos inteligentes (Financiero y Contractual para PyMEs) |
| **Bloque activo** | **Bloque 2 en progreso — Lote 2A (puntos 2.1 y 2.5) completado; siguiente: Lote 2B (punto 2.2: `process-document/handler.ts`)** |
| **Estado actual** | Bloque 1 desplegado en `us-east-1` y **Bloque 2 Lote 2A** completado el 2026-12-12: capa pura compartida en `amplify/functions/shared/` (`6` módulos nuevos + `runtimeConfig.ts`), configuración Vitest 5 + TypeScript estricto para tests y `6` suites unitarias puras (`62/62` pruebas sin mocks AWS) con `npm run test` y `npm run build` en verde; listo para iniciar el **Lote 2B** (`process-document/handler.ts`) |
| **Región AWS objetivo** | `us-east-1` |
| **Perfil AWS CLI local** | `docops-dev` |
| **Modelos Bedrock** | Rápido: `us.amazon.nova-lite-v1:0` · Razonamiento: `us.amazon.nova-pro-v1:0` |
| **URL Producción (Amplify)** | *(Pendiente — Bloque 4)* |

---

## 2. Checklist de Configuración Manual AWS (`docs/AWS_SETUP.md`)

- [x] AWS CLI v2 instalada en Windows (`aws --version`) — `aws-cli/2.43.7`
- [x] Presupuesto de seguridad creado en AWS Budgets (\$5 USD)
- [x] Usuario IAM `docops-dev` creado con Access Keys locales
- [x] Perfil `docops-dev` configurado en `us-east-1` (`aws sts get-caller-identity --profile docops-dev`)
- [x] Invocación de prueba Bedrock verificada (`us.amazon.nova-lite-v1:0` y `us.amazon.nova-pro-v1:0`) — ambos respondieron `OK` en `us-east-1` (`Nova Lite`: 295 ms, `Nova Pro`: 530 ms)
- [x] Disponibilidad de Amazon Textract verificada en `us-east-1` (Paso 6) — `GetDocumentTextDetection` y `GetExpenseAnalysis` activos tras habilitar cuenta de pago (sin `SubscriptionRequiredException`)
- [x] CDK Bootstrap completado en `us-east-1` (stack `CDKToolkit`)
- [x] Primer `npx ampx sandbox --profile docops-dev` completado (Bloque 1)
- [x] Suscripción SNS `DocOpsAlertsTopic` confirmada en email (Bloque 1)
- [ ] `.env.local` creado y usuarios demo sembrados en Cognito sandbox (Bloque 2)
- [ ] App conectada en AWS Amplify Hosting `us-east-1` y usuarios sembrados en prod (Bloque 4)

---

## 3. Resumen por Bloques

| Bloque | Nombre | Estado | Fecha | `npm run build` | `npm run test` | Validación AWS real | Notas |
| :---: | :--- | :--- | :--- | :---: | :---: | :---: | :--- |
| **0** | Ideación y Documentación Base | **Completado** | 2026-12-12 | N/A | N/A | N/A | `AGENTS.md` + 4 docs creados |
| **1** | Scaffolding + Backend Core Amplify Gen 2 | **Completado** | 2026-12-12 | OK | — | Sandbox `us-east-1` OK (11/11 + smoke test `S3→EB→Lambda→CW`) | Lotes 1A, 1B y 1C (1.1–1.11) completados; `auth`, `storage`, `data`, 4 Lambdas Node 22, SNS y EventBridge desplegados sin ciclos |
| **2** | Pipeline IA Serverless + Lambdas + Tests Puros | **En progreso (Lote 2A)** | 2026-12-12 | OK | OK (`62/62`) | *(Pendiente — Lote 2C / 2.7)* | Puntos 2.1 y 2.5 completados (`6` módulos nuevos en `shared/` + `6` suites Vitest sin mocks AWS); sigue 2.2 (`process-document/handler.ts`) |
| **3** | Frontend Dark Cloud/FinOps 100% Español | Pendiente | — | — | — | — | — |
| **4** | Producción Amplify Hosting + Entregables | Pendiente | — | — | — | — | — |

---

## 4. Registro Detallado por Bloque

### Bloque 0 — Ideación y Documentación Base
- **Estado:** Completado el 2026-12-12.
- **Archivos creados:**
  - `AGENTS.md`
  - `docs/ARCHITECTURE.md`
  - `docs/PLAN.md`
  - `docs/AWS_SETUP.md`
  - `docs/PROGRESS.md`
- **Ajuste pre-Bloque 1 (2026-12-12):** Se resolvieron 2 alertas técnicas en los 5 documentos base antes de iniciar el Bloque 1: (1) estandarización en **Tailwind CSS v4 + `@tailwindcss/vite`** con tokens `@theme` en `src/index.css` (eliminando `tailwind.config.js` y `postcss.config.js` y completando dependencias del Bloque 1.3); (2) adopción proactiva de `.npmrc` con `node-linker=hoisted` versionado en Git junto con compatibilidad `pnpm v10` (`packageManager: "pnpm@10.17.1"`, `pnpm.onlyBuiltDependencies`, `corepack enable` en `amplify.yml` y limpieza del residuo `npx` en 4.1).
- **Próximo paso exacto:** Usuario revisa estos 5 archivos y ejecuta los pasos *"Antes del Bloque 1"* en `docs/AWS_SETUP.md`; en una nueva conversación se inicia el **Bloque 1**.

---

### Bloque 1 — Scaffolding + Backend Core en Amplify Gen 2
- **Estado:** Completado el 2026-12-12 (Lotes 1A, 1B y 1C / puntos 1.1–1.11)
- **Archivos creados/modificados:**
  - Configuración raíz y scripts (Lote 1A + Lote 1B): `package.json` (scripts actualizados: `typecheck:app`, `typecheck:backend`, `typecheck`, `build`, `test`), `package-lock.json`, `.gitignore`, `.env.example`, `tsconfig.json`, `tsconfig.app.json`, `tsconfig.node.json`, `vite.config.ts`, `index.html`, `amplify/tsconfig.json`
  - Shell frontend (`src/`, Lote 1A): `src/vite-env.d.ts`, `src/index.css`, `src/main.tsx`, `src/App.tsx` (sin cambios en Lote 1B)
  - Backend Auth (`amplify/auth/`, Lote 1B): `amplify/auth/resource.ts`, `amplify/auth/post-confirmation/resource.ts`, `amplify/auth/post-confirmation/handler.ts`
  - Backend Storage (`amplify/storage/`, Lote 1B): `amplify/storage/resource.ts`
  - Backend Lambdas (`amplify/functions/`, Lote 1B): `amplify/functions/shared/runtimeConfig.ts`, `amplify/functions/process-document/resource.ts`, `amplify/functions/process-document/handler.ts`, `amplify/functions/copilot-chat/resource.ts`, `amplify/functions/copilot-chat/handler.ts`, `amplify/functions/approval-action/resource.ts`, `amplify/functions/approval-action/handler.ts`
  - Backend Data y Ensamblaje CDK (Lote 1B): `amplify/data/resource.ts`, `amplify/backend.ts`
  - Documentación: `AGENTS.md`, `docs/ARCHITECTURE.md`, `docs/AWS_SETUP.md`, `docs/PLAN.md`, `docs/PROGRESS.md`
- **Versiones instaladas verificadas:**
  - `Node v24.8.0`, `npm 11.12.0`, `typescript 5.8.3`, `vite 8.4.2`, `vitest 5.1.2`, `tailwindcss 4.3.5`, `@aws-amplify/backend 1.25.1`, `ampx 1.10.1` (`@aws-amplify/backend-cli 1.10.1`), `react 19.3.1`, `aws-amplify 6.22.2`, `lucide-react 1.91.0`, `recharts 3.11.3`.
- **Resultados de verificación:**
  - Punto 1.1 (entorno local y AWS `us-east-1`): `aws-cli/2.43.7`; perfil `docops-dev` (`us-east-1`, identidad `user/docops-dev`) OK; Bedrock Converse OK (`us.amazon.nova-lite-v1:0` en 295 ms y `us.amazon.nova-pro-v1:0` en 530 ms); Amazon Textract activo (`GetDocumentTextDetection` y `GetExpenseAnalysis` en `us-east-1`, sin bloqueo de suscripción); Amplify, Cognito, S3, EventBridge, Lambda, AppSync, DynamoDB, SNS, CloudWatch Logs y CloudFormation OK (**11/11 servicios verificados**).
  - Lote 1A (tras migración a `npm`):
    - `npm run typecheck` (`tsc -b`): salida `0` sin errores de TypeScript estricto.
    - `npm run build` (`tsc -b && vite build`): salida `0` (2214 módulos, 1.55 s; `dist/index.html` 0.91 kB, `dist/assets/index-BGEGkKQA.css` 16.11 kB, `dist/assets/index-CdoHupUp.js` 233.88 kB); tokens `@theme` Dark Cloud/FinOps confirmados en el CSS emitido (`#0b1120`, `#111827`, `#161f33`, `#10b981`, `#f59e0b`, `#f43f5e`, `#38bdf8`, `#6366f1`, `bg-canvas`, `bg-surface`, `font-mono`, `tabular-nums`).
    - `npx ampx --version`: `1.10.1` (salida `0` nativa en Windows).
    - Higiene Git (`git check-ignore -v`): `package-lock.json` sin ignorar (versionado); `.env.local`, `amplify_outputs.json`, `node_modules` y `dist` ignorados.
  - Lote 1B (tras completar `amplify/`):
    - `npm run typecheck` (`tsc -b && tsc -p amplify/tsconfig.json --noEmit`): `TYPECHECK_EXIT=0` sin errores de TypeScript estricto ni en `src/` ni en `amplify/`.
    - `npm run build` (`npm run typecheck && vite build`): `BUILD_EXIT=0` (`vite v8.4.2` compiló `2214` módulos en `17.07s`: `dist/index.html` `0.91 kB`, `dist/assets/index-BGEGkKQA.css` `16.11 kB`, `dist/assets/index-CdoHupUp.js` `233.88 kB`).
    - `git status --short` (previo a actualizar `docs/`): únicamente `M package.json` (solo bloque `scripts`) y `?? amplify/` (14 archivos), con `src/` intacto y cero archivos prohibidos (`.env`, `.env.local`, `amplify_outputs.json`, `pnpm-lock.yaml`, `yarn.lock`).
    - Auditoría de seguridad y calidad Lote 1B: cero `any`, `@ts-ignore`, `@ts-expect-error`, mocks AWS, credenciales/ARNs hardcodeados, imports `$amplify/env/*`, `backend.addOutput(...)` ni emojis; `runtime: 22` y logging JSON (`format: 'json'`, `level: 'info'`, `retention: '2 weeks'`) en las 4 Lambdas; políticas IAM Bedrock (`foundation-model/*` + `inference-profile/*`), SNS, S3 (`GetObject`), Textract (`AnalyzeExpense`, `DetectDocumentText`) y regla `docops-events` verificadas.
  - Lote 1C (pre-flight local, fix `@auth` y Punto 1.11 en `us-east-1`):
    - **Pre-flight local y fix `@auth` disjunto (commit `026f9e5`):** La síntesis CDK local detectó grupos estáticos repetidos en `Document` (`amplify/data/resource.ts`); se aplicaron reglas disjuntas (`allow.group('OPERATOR')` y `allow.group('FINANCE_APPROVER')`), tras lo cual `npm run typecheck` (`exit 0`), `npm run build` (`exit 0`, `2214` módulos en `1.87s`) y la síntesis CDK local aprobaron 7/7 comprobaciones con DAG sin ciclos (`auth`, `docops-alerts` → `storage` → `data` → `docops-events`, más los 8 sub-stacks de `data`) y limpieza de `.amplify\preflight`.
    - **Despliegue manual Sandbox (`us-east-1`):** CDK Bootstrap (`CDKToolkit` en `CREATE_COMPLETE`), `npx ampx sandbox --profile docops-dev` completado en `414.343s`, `amplify_outputs.json` generado (ignorado en Git) y suscripción Email confirmada en `DocOpsAlertsTopic`.
    - **Verificación AWS CLI read-only (11/11 criterios en verde):** CloudFormation (`CDKToolkit`, stack raíz `amplify-docopscopilot-...` y nested stacks `auth`, `docops-alerts`, `storage`, `data`, `docops-events` + 8 sub-stacks de `data` en `CREATE_COMPLETE` sin rollbacks), `amplify_outputs.json` (`us-east-1`, grupos `OPERATOR` y `FINANCE_APPROVER`, `AMAZON_COGNITO_USER_POOLS`), Cognito (grupos + trigger `PostConfirmation`), AppSync (`AMAZON_COGNITO_USER_POOLS` + `AWS_IAM`), DynamoDB (5 tablas `ACTIVE` y GSIs `ACTIVE`: `documentsByFileHash`, `documentsByVendorNormalized`, `copilotMessagesBySessionIdAndCreatedAt`, `gsi-Document.findings`, `gsi-Document.auditEvents`), 4 Lambdas (`nodejs22.x`, logs JSON, retención 14 días en CloudWatch Logs, `BEDROCK_*`/`ALERT_TOPIC_ARN` e IAM de mínimo privilegio), S3 (`EventBridgeConfiguration` activo), EventBridge (`DocOpsS3UploadRule` `ENABLED` hacia `process-document`), SNS (`DocOpsAlertsTopic`, `Protocol=email, Status=Confirmed`) e higiene Git limpia.
    - **Smoke test vivo `S3 → EventBridge → process-document → CloudWatch` (con limpieza):** Carga de prueba UTF-8 (`20` bytes) en `documents/preflight-smoke/smoke.txt`, evento JSON `SKELETON_EVENT_RECEIVED` verificado en CloudWatch Logs (`documentId: "preflight-smoke"`, `fileName: "smoke.txt"`, `alertTopicConfigured: true`, `fastModelId: "us.amazon.nova-lite-v1:0"`, `reasoningModelId: "us.amazon.nova-pro-v1:0"`, `latencyMs: 1`) y limpieza inmediata confirmada (`s3 rm` + `list-objects-v2` con `KeyCount: 0`).
- **Ajustes / bloqueos / pendientes para Bloque 2:**
  - **Migración `pnpm` → `npm` en Lote 1A:** `@aws-amplify/cli-core@2.2.7` lanzó `UnsupportedPackageManagerError: Amplify does not support PNPM on Windows.` al ejecutar `ampx --version` bajo `pnpm`. Se migró el proyecto a `npm 11.12.0` + `package-lock.json` (eliminando `.npmrc` y `pnpm-lock.yaml`) con `"engines"` y `"overrides"` acotado para `@aws-amplify/codegen-ui-react` (`react: "$react"`, `react-dom: "$react-dom"`) para React 19, validando `npm install` sin errores `ERESOLVE` y `npx ampx --version` con código `0`.
  - **Adaptaciones CDK y de esquema verificadas en Lote 1B (alineadas con `@aws-amplify/backend 1.25.1`):**
    1. **Reglas disjuntas en `StorageAccessBuilder` (`amplify/storage/resource.ts`):** El builder de acceso de Amplify Storage no expone `allow.group(...)` y rechaza repetir un grupo sobre el mismo prefijo `documents/*`; se aplicaron dos reglas disjuntas (`allow.groups(['OPERATOR']).to(['read', 'write'])` y `allow.groups(['FINANCE_APPROVER']).to(['read', 'write', 'delete'])`) sin `triggers` en `defineStorage`.
    2. **Tipos personalizados tipados, GSI de chat y reglas `@auth` disjuntas en `defineData` (`amplify/data/resource.ts`):** Las custom mutations `askCopilot` y `decideDocumentApproval` usan definiciones explícitas de esquema (`ApprovalDecision`, `CopilotCitation`, `CopilotResponse`, `ApprovalResponse`) con `.returns(a.ref('CopilotResponse'))`, `decision: a.ref('ApprovalDecision').required()` y `.returns(a.ref('ApprovalResponse'))`; `CopilotMessage` añade `createdAt: a.datetime()` y el GSI `listCopilotMessagesBySession` (sortKey `createdAt`); y `Document` usa reglas `.authorization()` disjuntas (`allow.group('OPERATOR').to(['create', 'read', 'update'])` y `allow.group('FINANCE_APPROVER').to(['create', 'read', 'update', 'delete'])`) porque el transformador de autorización GraphQL de Amplify rechaza grupos estáticos repetidos entre reglas del mismo modelo.
    3. **Permisos de `postConfirmation`, configuración compartida sin `$amplify/env/*` y DAG `backend.ts`:** `amplify/auth/resource.ts` concede `['addUserToGroup', 'listGroupsForUser']` a `postConfirmation` para verificar `PostConfirmation_ConfirmSignUp` y `AdminListGroupsForUserCommand` antes de asignar `OPERATOR`; las funciones bajo `amplify/functions/` evitan importar `$amplify/env/*` (inexistente antes del primer sandbox) leyendo `process.env` vía `amplify/functions/shared/runtimeConfig.ts` con `amplify/tsconfig.json` estricto (`verbatimModuleSyntax`, `erasableSyntaxOnly`); y `amplify/backend.ts` conecta `docops-alerts`, `storage` (`eventBridgeEnabled: true`), `data` y `docops-events` sin llamadas `backend.addOutput(...)`.
  - Sin bloqueos de cuenta AWS (Amazon Textract quedó activo al migrar la cuenta nueva al plan de pago).
  - **Windows PATH:** AWS CLI v2 está en `%LOCALAPPDATA%\Programs\Amazon\AWSCLIV2\` (ya en el `Path` de usuario); si una terminal abierta no reconoce `aws`, basta abrir una nueva sesión o reiniciar el IDE.
  - **Próximo paso exacto:** **Bloque 2 — Pipeline IA Serverless + Lambdas + Pruebas Puras:** crear `.env.local` desde `.env.example`, implementar la capa pura compartida en `amplify/functions/shared/` con pruebas unitarias en `tests/unit/` (sin mocks de AWS SDK), completar los handlers reales (`process-document`, `copilot-chat`, `approval-action`), generar los documentos PNG demo en `public/demo-docs/` y sembrar las cuentas demo RBAC con `scripts/seed-demo-users.mjs`.

---

### Bloque 2 — Pipeline IA Serverless + Lambdas + Pruebas Puras
- **Estado:** En progreso — **Lote 2A (puntos 2.1 y 2.5)** completado el 2026-12-12 (pendientes puntos 2.2, 2.3, 2.4, 2.6 y 2.7)
- **Archivos creados/modificados (Lote 2A):**
  - Capa compartida (`amplify/functions/shared/`): `amplify/functions/shared/hashUtils.ts`, `amplify/functions/shared/vendorNormalizer.ts`, `amplify/functions/shared/costCalculator.ts`, `amplify/functions/shared/bedrockParser.ts`, `amplify/functions/shared/crossCheck.ts`, `amplify/functions/shared/appsyncClient.ts` (`runtimeConfig.ts` del Bloque 1 sin cambios).
  - Pruebas unitarias puras (`tests/unit/`): `tests/unit/hashUtils.test.ts`, `tests/unit/vendorNormalizer.test.ts`, `tests/unit/costCalculator.test.ts`, `tests/unit/bedrockParser.test.ts`, `tests/unit/crossCheck.test.ts`, `tests/unit/appsyncClient.test.ts`.
  - Configuración Vitest y TypeScript estricto: `vitest.config.ts`, `tsconfig.test.json`, `tsconfig.node.json` (incluye `vitest.config.ts`), `package.json` (agrega `"typecheck:tests": "tsc -p tsconfig.test.json --noEmit"` e incluye `npm run typecheck:tests` en `"typecheck"`).
  - Documentación: `docs/ARCHITECTURE.md`, `docs/PLAN.md`, `docs/PROGRESS.md`.
- **Resultados de verificación (Lote 2A):**
  - `npm run test` (`TEST_EXIT=0`, `1.93s`): `6` archivos pasaron (`6/6`), `62` pruebas pasaron (`62/62`, `0` fallos, `0` skipped) sin mocks de AWS SDK (`vendorNormalizer.test.ts`: 7, `costCalculator.test.ts`: 9, `hashUtils.test.ts`: 10, `bedrockParser.test.ts`: 19, `crossCheck.test.ts`: 10, `appsyncClient.test.ts`: 7).
  - `npm run build` (`BUILD_EXIT=0`): `typecheck:app` (`tsc -b`), `typecheck:backend` (`tsc -p amplify/tsconfig.json --noEmit`), `typecheck:tests` (`tsc -p tsconfig.test.json --noEmit`) y `vite build` (`vite v8.4.2`, `2214` módulos en `802ms` → `dist/index.html` `0.91 kB`, CSS `16.16 kB`, JS `233.88 kB`) con salida `0`.
  - Auditoría `AGENTS.md`: cero `any`, `@ts-ignore`, `@ts-expect-error`, imports de `$amplify/env/*`, `vi.mock` ni credenciales/ARNs/emails hardcodeados; `import type { Schema }` verificado en `appsyncClient.ts`.
  - Prueba real `S3 → EventBridge → Lambda → Textract → Bedrock → AppSync → SNS`: *(pendiente — punto 2.7 tras implementar los handlers reales en 2.2–2.4)*.
- **Notas técnicas y ajustes del Lote 2A:**
  - `appsyncClient.ts` evita importar `$amplify/env/*`: valida `process.env` vía `resolveAmplifyDataClientEnv()`, deriva `DataClientEnv` desde `Parameters<typeof getAmplifyDataClientConfig>[0]` (dado que `@aws-amplify/backend/function/runtime` solo reexporta `getAmplifyDataClientConfig`), usa `import type { Schema }` para no empaquetar CDK en Lambda, cachea la promesa singleton únicamente cuando `env === process.env` (limpiando la caché si falla) y lee credenciales vivas en `getCredentialsAndIdentityId`.
  - `vitest.config.ts` (`environment: 'node'`, `globals: false`, `include: ['tests/unit/**/*.test.ts']`) y `tsconfig.test.json` (mismos flags estrictos de `amplify/tsconfig.json`: `strict`, `verbatimModuleSyntax`, `erasableSyntaxOnly`, `noUnusedLocals`, `noUnusedParameters`, `noFallthroughCasesInSwitch`) quedaron integrados en `npm run typecheck` y `npm run build`.
  - Se armonizó `cacheSavedUsd` en `docs/ARCHITECTURE.md` (§4.4 ↔ §5.3) con `costCalculator.ts` (`0.012` USD para `INVOICE` / `DEFAULT_CACHE_SAVED_USD` y `0.0035` USD para `CONTRACT`), y se añadieron variantes societarias con puntos parciales (`b v`, `n v`, `l l p`, etc.) en `vendorNormalizer.ts`.
- **Próximo paso exacto para continuar Bloque 2:**
  - **Lote 2B — punto 2.2: implementar `amplify/functions/process-document/handler.ts`** (SHA-256, deduplicación `FLAGGED_DUPLICATE` en AppSync, extracción Textract con fallback multimodal PDF en Bedrock Converse, Model Routing Nova Lite/Pro + `crossCheckInvoiceAgainstContracts`, telemetría y alertas SNS), seguido de `copilot-chat` (2.3), `approval-action` (2.4) y scripts demo/validación real en AWS (2.6–2.7).

---

### Bloque 3 — Frontend Dark Cloud/FinOps 100% Español
- **Estado:** Pendiente
- **Archivos creados/modificados:**
  - *(Por llenar al completar Bloque 3)*
- **Resultados de verificación:**
  - `npm run test` / `npm run build`: *(pendiente)*
  - Pruebas E2E navegador (`OPERATOR`, Kit Demo, `FINANCE_APPROVER`, Copiloto, Telemetría): *(pendiente)*
- **Ajustes / bloqueos / pendientes para Bloque 4:**
  - *(Por llenar al completar Bloque 3)*

---

### Bloque 4 — Producción en Amplify Hosting + Pulido + Entregables
- **Estado:** Pendiente
- **Archivos creados/modificados:**
  - *(Por llenar al completar Bloque 4)*
- **Resultados de verificación:**
  - Deploy Amplify Hosting (`us-east-1`): *(pendiente)*
  - Smoke test E2E URL pública: *(pendiente)*
  - Entregables (`README.md`, diagrama, `docs/video-demo-script.md`, capturas): *(pendiente)*

---

## 5. Registro de Decisiones Arquitectónicas (ADR)

| ID | Decisión | Justificación |
| :--- | :--- | :--- |
| **ADR-01** | **DocOps Copilot** (Copiloto Financiero y Contractual para PyMEs) | Maximiza relevancia empresarial/tecnológica (25%) y uso orgánico de servicios AWS (35%). |
| **ADR-02** | **11 servicios AWS** en **AWS Amplify Gen 2** (`us-east-1`) | Cubre Amplify Hosting, Cognito RBAC, S3, EventBridge, Lambda, Textract, Bedrock, AppSync, DynamoDB, SNS y CloudWatch con IaC unificado en TypeScript. |
| **ADR-03** | **Gestor único `npm` (`package-lock.json`)** | `@aws-amplify/cli-core` bloquea `pnpm` en Windows nativo (`UnsupportedPackageManagerError`); se estandariza en `npm` con `package-lock.json` versionado en Git, `overrides` acotado para `@aws-amplify/codegen-ui-react` con React 19 y `npm ci` + `npx ampx pipeline-deploy` en `amplify.yml`. |
| **ADR-04** | **React + Vite + Tailwind CSS v4 (`@tailwindcss/vite`) Dark Cloud/FinOps (100% español)** | Tokens oscuros en `src/index.css` con `@theme` (sin `tailwind.config.js`/`postcss.config.js`), despliegue ágil sin fricciones SSR y máxima legibilidad financiera. |
| **ADR-05** | **Amazon Nova Lite + Nova Pro (*Model Routing*)** | Optimización costo/latencia en `us-east-1` (`us.amazon.nova-lite-v1:0` + `us.amazon.nova-pro-v1:0`), configurables vía env vars. |
| **ADR-06** | **DAG CDK con EventBridge + SNS en stacks separados** | Evita dependencias circulares CloudFormation entre `storage` y `data` al combinar triggers S3 con AppSync IAM. |
| **ADR-07** | **Cognito RBAC real + cuentas demo vía `VITE_DEMO_*`** | Permite prueba instantánea por el jurado manteniendo cero credenciales hardcodeadas y bloqueo real en servidor para `FINANCE_APPROVER`. |
| **ADR-08** | **Cero mocks AWS + `ampx sandbox` manual por el usuario** | Garantiza pruebas sobre AWS real (tests Vitest solo para dominio puro) y control total del usuario sobre despliegues y costos. |
