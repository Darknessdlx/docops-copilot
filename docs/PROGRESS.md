# Progreso y Bitácora de Sesiones — DocOps Copilot

Este archivo es la **memoria viva entre conversaciones**. Cada sesión debe leerlo al comenzar y actualizarlo al terminar su bloque.

---

## 1. Estado General del Proyecto

| Campo | Valor actual |
| :--- | :--- |
| **Proyecto** | DocOps Copilot (Hackathon AWS Amplify + Código Facilito) |
| **Vertical** | Copilotos inteligentes (Financiero y Contractual para PyMEs) |
| **Bloque activo** | **Post-Bloque 4 — Reinicio de Entorno (`reset-workspace`), Creador PNG Interactivo y Entornos AWS Limpios (`2026-12-14`)** |
| **Estado actual** | **Producción y Sandbox limpios en cero (`0` registros en 5 tablas DynamoDB y `0` objetos S3 en `documents/`)** para que los jueces inicien la prueba desde cero. Se agregaron: (1) Lambda `reset-workspace` + mutación `resetDemoWorkspace` (`OPERATOR` y `FINANCE_APPROVER`) + UI `Reiniciar entorno` / `Reiniciar y ejecutar desde cero` + CLI `scripts/reset-workspace.mjs`; y (2) Creador interactivo de facturas/contratos PNG reales vía HTML5 `<canvas>` en `UploadModal` (`3` plantillas rápidas, chips de proveedores en bandeja, cálculo IVA `16%`, descarga `.png` y envío directo a S3 → Textract → Bedrock). `23/23` suites Vitest (`231/231`), `npm run build` (`3783` módulos, `20.18s`) y `node --check scripts/reset-workspace.mjs` en verde. Pendiente únicamente `git push` a `main` para desplegar la nueva Lambda/UI en Amplify Hosting (`npx ampx sandbox --profile docops-dev` si se prueba localmente). |
| **Región AWS objetivo** | `us-east-1` |
| **Perfil AWS CLI local** | `docops-dev` |
| **Modelos Bedrock** | Rápido: `us.amazon.nova-lite-v1:0` · Razonamiento: `us.amazon.nova-pro-v1:0` |
| **URL Producción (Amplify)** | `https://main.d2t6gx5jglrwdx.amplifyapp.com` |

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
- [x] `.env.local` creado y usuarios demo sembrados en Cognito sandbox (Bloque 2)
- [x] App conectada en AWS Amplify Hosting `us-east-1` y usuarios sembrados en prod (Bloque 4)

---

## 3. Resumen por Bloques

| Bloque | Nombre | Estado | Fecha | `npm run build` | `npm run test` | Validación AWS real | Notas |
| :---: | :--- | :--- | :--- | :---: | :---: | :---: | :--- |
| **0** | Ideación y Documentación Base | **Completado** | 2026-12-12 | N/A | N/A | N/A | `AGENTS.md` + 4 docs creados |
| **1** | Scaffolding + Backend Core Amplify Gen 2 | **Completado** | 2026-12-12 | OK | — | Sandbox `us-east-1` OK (11/11 + smoke test `S3→EB→Lambda→CW`) | Lotes 1A, 1B y 1C (1.1–1.11) completados; `auth`, `storage`, `data`, 4 Lambdas Node 22, SNS y EventBridge desplegados sin ciclos |
| **2** | Pipeline IA Serverless + Lambdas + Tests Puros | **Completado** | 2026-12-12 | OK | OK (`102/102`) | E2E real `us-east-1` OK (Contract +\$350 Overcharge + Dedup \$0 + Copilot + RBAC + SNS + CW) | Puntos 2.1–2.7 completados; 3 Lambdas + 9 suites Vitest + PNGs demo + validación integral sobre `ampx sandbox` |
| **3** | Frontend Dark Cloud/FinOps 100% Español | **Completado** | 2026-12-13 | OK | OK (`181/181`) | E2E navegador real OK (`OPERATOR` + Kit Demo + Copiloto + Telemetría + RBAC `FINANCE_APPROVER`) | Puntos 3.1–3.7 (Lotes 3A–3C) + pulido visual integral en 11 archivos UI; `8` nuevas suites Vitest (`79` pruebas frontend puras) |
| **4** | Producción Amplify Hosting + Entregables | **Completado** | 2026-12-13 | OK | OK (`214/214`) | Prod Amplify Hosting `us-east-1` OK (`14/14` stacks, E2E + `4` alertas SNS) | Puntos 4.1–4.5 completados (Lotes 4A, 4B y 4C): `amplify.yml`, URL pública productiva, `README.md`, 7 capturas reales y guion de 3:00 min |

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
- **Estado:** Completado el 2026-12-12 (Lotes 2A, 2B, 2C y 2D / puntos 2.1–2.7)
- **Archivos creados/modificados:**
  - **Lote 2A — Capa compartida (`amplify/functions/shared/`):** `amplify/functions/shared/hashUtils.ts`, `amplify/functions/shared/vendorNormalizer.ts`, `amplify/functions/shared/costCalculator.ts`, `amplify/functions/shared/bedrockParser.ts`, `amplify/functions/shared/crossCheck.ts`, `amplify/functions/shared/appsyncClient.ts` (`runtimeConfig.ts` del Bloque 1 sin cambios).
  - **Lote 2A — Configuración Vitest y TypeScript estricto:** `vitest.config.ts`, `tsconfig.test.json`, `tsconfig.node.json` (incluye `vitest.config.ts`), `package.json` (agrega `"typecheck:tests": "tsc -p tsconfig.test.json --noEmit"` e incluye `npm run typecheck:tests` en `"typecheck"`).
  - **Lote 2B — Pipeline `process-document` (`amplify/functions/process-document/`):** `amplify/functions/process-document/pipelineHelpers.ts` (nuevo) y `amplify/functions/process-document/handler.ts` (modificado — pipeline completo EventBridge → S3 → SHA-256 → Dedup → Textract / Fallback PDF → Bedrock Model Routing → Cruce Contrato vs. Factura → AppSync + SNS).
  - **Lote 2C — Copiloto IA `copilot-chat` (`amplify/functions/copilot-chat/`):** `amplify/functions/copilot-chat/copilotHelpers.ts` (nuevo) y `amplify/functions/copilot-chat/handler.ts` (modificado — recuperación paralela de historial/cartera en AppSync, Amazon Bedrock `ConverseCommand`, grounding estricto con `knownDocuments` y persistencia de `CopilotMessage` y `TelemetryMetric`).
  - **Lote 2C — Aprobaciones RBAC `approval-action` (`amplify/functions/approval-action/`):** `amplify/functions/approval-action/approvalHelpers.ts` (nuevo) y `amplify/functions/approval-action/handler.ts` (modificado — validación `FINANCE_APPROVER`, control de transiciones, actualización `Document`, `AuditEvent` y publicación no fatal en Amazon SNS).
  - **Lote 2C — Scripts operativos y documentos demo (`scripts/`, `public/demo-docs/`, `package.json`):** `scripts/generate-demo-docs.mjs` (nuevo), `scripts/seed-demo-users.mjs` (nuevo), `package.json` (scripts `"generate:demo-docs"` y `"seed:demo-users"` agregados), `public/demo-docs/contrato-cloudhosting-latam.png`, `public/demo-docs/factura-cloudhosting-sobrecobro.png` y `public/demo-docs/factura-cloudhosting-duplicada.png`.
  - **Pruebas unitarias puras (`tests/unit/`):** `tests/unit/hashUtils.test.ts`, `tests/unit/vendorNormalizer.test.ts`, `tests/unit/costCalculator.test.ts`, `tests/unit/bedrockParser.test.ts`, `tests/unit/crossCheck.test.ts`, `tests/unit/appsyncClient.test.ts` (Lote 2A), `tests/unit/processDocumentHelpers.test.ts` (Lote 2B, `19` pruebas), `tests/unit/copilotHelpers.test.ts` (Lote 2C, `10` pruebas) y `tests/unit/approvalHelpers.test.ts` (Lote 2C, `11` pruebas).
  - **Documentación:** `docs/ARCHITECTURE.md`, `docs/PLAN.md`, `docs/PROGRESS.md`.
- **Resultados de verificación:**
  - **Lote 2A (`2026-12-12`):** `npm run test` (`TEST_EXIT=0`, `1.93s`, `6/6` archivos, `62/62` pruebas) y `npm run build` (`BUILD_EXIT=0`, `typecheck:app`, `typecheck:backend`, `typecheck:tests` y `vite build` `2214` módulos en `802ms`) en verde.
  - **Lote 2B (`2026-12-12`):** `npm run test` (`TEST_EXIT=0`, `2.44s`, `7/7` archivos, `81/81` pruebas en verde) y `npm run build` (`BUILD_EXIT=0`, `vite build` `2214` módulos en `977ms`) en verde.
  - **Lote 2C (`2026-12-12`):**
    - `npm run test` (`TEST_EXIT=0`, `3.34s`): `9/9` archivos, `102/102` pruebas en verde (`0` fallos, `0` skipped, `0` `vi.mock`), incluyendo `tests/unit/copilotHelpers.test.ts` (`10` pruebas) y `tests/unit/approvalHelpers.test.ts` (`11` pruebas).
    - `npm run build` (`BUILD_EXIT=0`): `typecheck:app`, `typecheck:backend`, `typecheck:tests` y `vite build` (`vite v8.4.2`, `2214` módulos en `1.04s` → `dist/index.html` `0.91 kB`, `index-DlpXRbg9.css` `17.95 kB`, `index-CgSWnYfw.js` `233.88 kB`) con salida `0`.
    - Scripts y documentos PNG en `public/demo-docs/`: `node --check` en `scripts/generate-demo-docs.mjs` y `scripts/seed-demo-users.mjs` (`0`) y `node scripts/seed-demo-users.mjs --help` (`0`). Verificación de hashes SHA-256 y tamaños:
      - `contrato-cloudhosting-latam.png`: `42979` bytes | SHA-256 `32A42FCCF0F56B59E17E83EAE3810F31F9E58F9D0CD598B21366BF7C228D9C41`
      - `factura-cloudhosting-sobrecobro.png`: `38207` bytes | SHA-256 `07EC748E1A3637F95DBD9DD6A1E9ECB1D773F9750F853A5ED0C872468A2B3546`
      - `factura-cloudhosting-duplicada.png`: `38207` bytes | SHA-256 `07EC748E1A3637F95DBD9DD6A1E9ECB1D773F9750F853A5ED0C872468A2B3546` (idéntico byte a byte a `factura-cloudhosting-sobrecobro.png` y distinto al contrato).
    - Inspección visual directa (`read_file`) de `contrato-cloudhosting-latam.png` y `factura-cloudhosting-sobrecobro.png`: fondo blanco `#FFFFFF`, texto oscuro de alta legibilidad para Textract, cifras `$1,200.00`, `$1,336.21`, `$213.79` y `$1,550.00` nítidas sin defectos tipográficos ni cortes.
    - Auditoría `AGENTS.md` + `aws-sdk-js-v3-usage`: `0` `any`, `@ts-ignore`, `@ts-expect-error`, `$amplify/env`, `vi.mock`, emojis ni credenciales/contraseñas/ARNs/emails reales hardcodeados en `copilot-chat/`, `approval-action/`, `scripts/` y `tests/unit/`.
  - **Lote 2D — Validación real en AWS (`2026-12-12`, punto 2.7 sobre `ampx sandbox` en `us-east-1`):**
    - `.env.local` creado (ignorado por Git) y cuentas demo sembradas en Cognito User Pool `us-east-1_<sandbox-pool>` mediante `$env:AWS_PROFILE = "docops-dev"; npm run seed:demo-users` (`OPERATOR` y `FINANCE_APPROVER` creados con `Permanent: true`).
    - **Contrato (`contrato-cloudhosting-latam.png`):** `TEXTRACT_DETECT_TEXT` + `Nova Lite/Pro`, `vendorNormalized: "cloudhosting latam"`, `contractMonthlyCap: 1200`, `renewalDate: "2027-01-15"`, `riskLevel: "HIGH"` (`75`), costo `0.004054` USD, `SNS_ALERT_PUBLISHED`, `6655 ms` en CloudWatch.
    - **Factura con sobrecobro (`factura-cloudhosting-sobrecobro.png`):** `TEXTRACT_ANALYZE_EXPENSE` + `Nova Lite/Pro`, `totalAmount: 1550`, `taxAmount: 213.79`, `riskLevel: "CRITICAL"` (`90`), `CONTRACT_OVERCHARGE` con `estimatedImpactUsd: 350` (`+$350.00 USD / +29.17%`), costo `0.014007` USD, `SNS_ALERT_PUBLISHED`, `7744 ms` en CloudWatch.
    - **Factura duplicada (`factura-cloudhosting-duplicada.png`):** `FLAGGED_DUPLICATE`, `cacheHit: true`, `estimatedAiCostUsd: 0`, `extractionEngine: "SHA256_CACHE"`, `cacheSavedUsd: 0.012`, `SNS_ALERT_PUBLISHED`, `302 ms` en CloudWatch.
    - **Copiloto IA (`askCopilot`):** `us.amazon.nova-pro-v1:0` (`2309 ms`, `3261` in / `258` out tokens, `0.003434` USD), respuesta grounded con 2 citas reales (`contrato` y `factura`).
    - **RBAC + Aprobación (`decideDocumentApproval`):** `OPERATOR` rechazado en AppSync (`Not Authorized to access decideDocumentApproval on type Mutation`); `FINANCE_APPROVER` ejecutó `REJECTED` con comentario, registró `AuditEvent` y publicó en SNS (`2590 ms`). Limpieza posterior de los 3 documentos de prueba en S3/AppSync (`TelemetryMetric` = `6` registros).
- **Notas técnicas y ajustes del Bloque 2:**
  - *(Lote 2A)* `appsyncClient.ts` evita importar `$amplify/env/*`: valida `process.env` vía `resolveAmplifyDataClientEnv()`, deriva `DataClientEnv` desde `Parameters<typeof getAmplifyDataClientConfig>[0]`, usa `import type { Schema }` para no empaquetar CDK en Lambda, cachea la promesa singleton únicamente cuando `env === process.env` (limpiando la caché si falla) y lee credenciales vivas en `getCredentialsAndIdentityId`.
  - *(Lote 2A)* `vitest.config.ts` (`environment: 'node'`, `globals: false`, `include: ['tests/unit/**/*.test.ts']`) y `tsconfig.test.json` (mismos flags estrictos de `amplify/tsconfig.json`) quedaron integrados en `npm run typecheck` y `npm run build`. Se armonizó `cacheSavedUsd` en `docs/ARCHITECTURE.md` (§4.4 ↔ §5.3) con `costCalculator.ts` (`0.012` USD `INVOICE` / `0.0035` USD `CONTRACT`), y se añadieron variantes societarias con puntos parciales en `vendorNormalizer.ts`.
  - *(Lote 2B)* **Resolución `TS2589` en `handler.ts`:** se reemplazó el alias derivado `ReturnType<AppSyncDataClient['models']['Document']['get']>` por una interfaz explícita ligera `DocumentRecord` con los campos leídos de `Document`, evitando la instanciación recursiva profunda en `typecheck:backend`.
  - *(Lote 2B)* **Bootstrap e idempotencia en `handler.ts`:** consulta `Document.get` con 1 reintento tras `500 ms` y auto-creación mediante `inferDocumentBootstrapMetadata()` si el registro aún no existe; omite reprocesamiento cuando el documento ya está en estado terminal (`APPROVED`, `REJECTED` o `FLAGGED_DUPLICATE`).
  - *(Lote 2B)* **Fallback PDF multimodal validado:** ante `UnsupportedDocumentException` de Textract, verifica cabecera mágica `%PDF-` y tamaño `<= 4,500,000` bytes (`4.5 MB`) antes de invocar `ConverseCommand` (`AbortSignal.timeout(90_000)`) con `document.format: 'pdf'` y nombre sanitizado.
  - *(Lote 2B)* **Telemetría granular sin doble conteo y catch sin bucles:** cada etapa registra su propio `TelemetryMetric` (`CACHE_DEDUP`, `PDF_MULTIMODAL_EXTRACT`, `DOCUMENT_NORMALIZE` con degradación segura `FAST_NORMALIZATION_DEGRADED`, y `DOCUMENT_AUDIT` únicamente con el costo de Nova Pro + Textract), mientras `Document.estimatedAiCostUsd` almacena el total acumulado; el `catch` global actualiza `Document` a `status: 'FAILED'`, inserta `AuditEvent` (`PIPELINE_FAILED`) y retorna `void` sin relanzar para evitar bucles de reintentos en EventBridge.
  - *(Lote 2C)* **`copilot-chat` (`copilotHelpers.ts` + `handler.ts`):** usa interfaces explícitas (`CopilotDocumentRecord`, `CopilotFindingRecord`, `CopilotHistoryRecord`) para evitar `TS2589`, convierte el historial `DESC` del GSI `listCopilotMessagesBySession` a orden ascendente (`DESC -> ASC`), carga contexto en paralelo con respaldo filtrado por `focusDocumentId`, filtra estrictamente `citations` contra `knownDocuments` devolviendo `[]` si no hay citas válidas y garantiza timestamps ISO monotónicos al guardar `CopilotMessage` y `TelemetryMetric` (`COPILOT_CHAT`).
  - *(Lote 2C)* **`approval-action` (`approvalHelpers.ts` + `handler.ts`):** valida en servidor el grupo Cognito `FINANCE_APPROVER` (`claims.email` con fallback a `username`), evita `TS2589` mediante `ApprovalDocumentRecord`, aplica `validateApprovalTransition()` (`PENDING_APPROVAL` y `FLAGGED_DUPLICATE` admiten `APPROVED`/`REJECTED`; `FAILED` solo admite `REJECTED`; estados en proceso o ya finalizados quedan bloqueados), registra `AuditEvent` y publica en SNS (`Subject <= 100` caracteres sin emojis) sin revertir la decisión ante fallos de SNS o ausencia de `ALERT_TOPIC_ARN`.
  - *(Lote 2C)* **Scripts operativos sin dependencias nativas ni secretos:** `scripts/generate-demo-docs.mjs` genera PNGs de `1240 x 1650` px en Node puro (`node:zlib`) verificando por SHA-256 la duplicación exacta en bytes; `scripts/seed-demo-users.mjs` siembra idempotente en Cognito con `Permanent: true`, banderas `--profile`/`--outputs`/`--env` y cierre explícito `client.destroy()`.
  - *(Lote 2D)* **Token de acceso Cognito en `approval-action` y PowerShell `--` en `npm`:** en AppSync con `userPool`, el Access Token enviado por `generateClient()` incluye `sub` en `username` y omite `email` en `claims`, por lo que `extractApproverIdentity` registra el `sub` UUID como fallback en `reviewedByEmail`; en Windows PowerShell 5.1, pasar flags a `seed-demo-users.mjs` vía `$env:AWS_PROFILE = "docops-dev"; npm run seed:demo-users` evita que PowerShell interprete `--`.
- **Próximo paso exacto:** **Bloque 3 — Frontend Dark Cloud/FinOps 100% Español** (puntos 3.1–3.7: sistema visual Tailwind v4, `AuthContext` + `LoginView`, cabecera + KPIs FinOps, zona de carga + Kit Demo 1-clic, bandeja en vivo + drawer con cruce y RBAC, Copiloto con citas y vista de Telemetría AWS).
- **Próximo paso exacto para continuar Bloque 2:**
  - **Lote 2D — punto 2.7: sincronizar `npx ampx sandbox --profile docops-dev`, crear `.env.local`, ejecutar `npm run seed:demo-users` y validar el flujo completo en AWS real.**

---

### Bloque 3 — Frontend Dark Cloud/FinOps 100% Español
- **Estado:** Completado el 2026-12-13 (Lotes 3A, 3B, 3C + Pulido Visual Integral / puntos 3.1–3.7)
- **Archivos creados/modificados:**
  - **Lote 3A (`7d97657` — Fundación UI, Auth RBAC, Header y KPIs):** `tsconfig.app.json` (`types: ["vite/client", "node"]`), `src/index.css`, `src/main.tsx`, `src/App.tsx`, `src/lib/types.ts`, `src/lib/amplifyClient.ts`, `src/lib/formatters.ts`, `src/lib/kpiMetrics.ts`, `src/contexts/AuthContext.tsx`, `src/components/auth/LoginView.tsx`, `src/hooks/useDocOpsData.ts`, `src/components/layout/FinOpsHeader.tsx`, `src/components/dashboard/KpiStrip.tsx`.
  - **Lote 3B (`1ce6c4f` — Carga S3, Kit Demo 1-Clic, Bandeja y Drawer RBAC):** `src/lib/uploadHelpers.ts`, `src/lib/documentUpload.ts`, `src/lib/demoKit.ts`, `src/lib/demoKitRunner.ts`, `src/lib/pipelineStages.ts`, `src/lib/documentDetail.ts`, `src/hooks/useDocumentDetail.ts`, `src/components/documents/UploadZone.tsx`, `src/components/documents/DemoKitButton.tsx`, `src/components/documents/DocumentPipelineTable.tsx`, `src/components/documents/DocumentDetailDrawer.tsx`.
  - **Lote 3C (`1ce6c4f` — Copiloto Conversacional IA y Telemetría AWS):** `src/lib/copilotHelpers.ts`, `src/hooks/useCopilotSession.ts`, `src/components/copilot/CopilotPanel.tsx`, `src/lib/telemetryAnalytics.ts`, `src/components/observability/AwsTelemetryView.tsx`, `src/App.tsx`.
  - **Pulido visual integral (post-3C sobre 11 archivos UI):** `src/index.css`, `src/App.tsx`, `src/components/layout/FinOpsHeader.tsx`, `src/components/auth/LoginView.tsx`, `src/components/dashboard/KpiStrip.tsx`, `src/components/documents/UploadZone.tsx`, `src/components/documents/DemoKitButton.tsx`, `src/components/documents/DocumentPipelineTable.tsx`, `src/components/documents/DocumentDetailDrawer.tsx`, `src/components/copilot/CopilotPanel.tsx`, `src/components/observability/AwsTelemetryView.tsx`.
  - **Pruebas unitarias puras (`tests/unit/`):** `tests/unit/formatters.test.ts` (`19`), `tests/unit/kpiMetrics.test.ts` (`4`), `tests/unit/uploadHelpers.test.ts`, `tests/unit/pipelineStages.test.ts`, `tests/unit/demoKit.test.ts`, `tests/unit/documentDetail.test.ts`, `tests/unit/copilotUiHelpers.test.ts` (`8`) y `tests/unit/telemetryAnalytics.test.ts` (`10`), sumando `+79` pruebas frontend puras (`0` `vi.mock`).
  - **Documentación:** `docs/PLAN.md`, `docs/PROGRESS.md`.
- **Resultados de verificación:**
  - `npm run test`: salida `0` — **`17/17` suites (`181/181` pruebas en verde, `0` fallos, `0` skipped, `0` `vi.mock`)**.
  - `npm run build`: salida `0` (`typecheck:app`, `typecheck:backend`, `typecheck:tests` y `vite build` limpio en `dist/`).
  - **Validación E2E en navegador real (`ampx sandbox` `us-east-1` + `npm run dev`):**
    1. **`OPERATOR` (`operador@docops-demo.local`) + Kit Demo Real (3 PNGs en S3):** transición en vivo sin recargar hasta `Pendiente de aprobación` (Contrato CloudHosting LATAM `$1,200.00 USD` `Tope mensual`, Factura sobrecobro `$1,550.00 USD` / `Crítico 90/100` con `+$350.00 USD` / `+29.17%`) y `Duplicado detectado` (`Caché SHA-256`, `$0.0000 USD`, `510 ms`), con vista previa segura S3 (`getUrl()`) y bloqueo RBAC para `OPERATOR`.
    2. **Copiloto IA (`Amazon Nova Pro`, `2.41 s`, `2,597` tokens):** respuesta grounded sobre el sobrecobro de `$350.00 USD` con chip de cita clicable hacia `DocumentDetailDrawer`.
    3. **Telemetría AWS (`recharts`):** `12` eventos registrados, `2` caché hits SHA-256 (`36.6% ahorro`), latencia promedio `1.93 s`, `18,871` tokens (`$0.0416 USD` costo IA vs `$0.0240 USD` ahorro caché) y mapa de los `11` servicios AWS.
    4. **`FINANCE_APPROVER` (`finanzas@docops-demo.local`) + pulido visual:** validado comentario obligatorio en `Decisión Financiera RBAC`, bandeja actualizada en vivo (`Decididos 2`, `Pendientes 1`, contrato `Aprobado`, duplicado `Rechazado` y sobrecobro `Pendiente de aprobación`), header en 1 sola fila en `1280px+` y monto `Tope mensual` visible en contratos.
- **Notas técnicas y ajustes del Bloque 3:**
  - **Suscripciones y estado centralizado en `App.tsx`:** una sola llamada `useDocOpsData(true)` (`observeQuery()`) alimenta KPIs, tabla, selector `focusDocumentId` del Copiloto y gráficas `AwsTelemetryView`, evitando suscripciones duplicadas; `selectedDocumentId` abre `DocumentDetailDrawer` tanto desde filas como desde citas del Copiloto.
  - **Compatibilidad TypeScript y Tailwind v4:** `"node"` en `"types"` de `tsconfig.app.json` (eliminando `TS2580` al importar `Schema`), interfaces ligeras en `useCopilotSession` para evitar `TS2589`, `@theme` exclusivo en `src/index.css` sin `tailwind.config.js` ni `@aws-amplify/ui-react`, y altura explícita (`h-[280px] w-full` + `height={280}`) en los 3 `<ResponsiveContainer>` de Recharts.
  - **Limpieza visual (`craft-floor.md`) y datos contractuales:** en `DocumentPipelineTable`, contratos sin `totalAmount` muestran `contractMonthlyCap` (`Tope mensual`) y `Ref. CTR-...`; `DocumentDetailDrawer` incorpora header sticky compacto, barra técnica con botón funcional **Copiar SHA-256** (`navigator.clipboard.writeText` + limpieza `clearTimeout`) y eliminación de tarjetas anidadas.
- **Próximo paso exacto:** **Bloque 4 — Producción en Amplify Hosting + Pulido + Entregables** (`amplify.yml` con `npm ci` + `npx ampx pipeline-deploy`, auditoría Git, conexión en AWS Amplify Hosting `us-east-1`, siembra de cuentas demo en prod, `README.md`, `docs/video-demo-script.md` y smoke test E2E en URL pública).

---

### Bloque 4 — Producción en Amplify Hosting + Pulido + Entregables
- **Estado:** Completado el 2026-12-13 (Lotes **4A**, **4B** y **4C** / puntos **4.1–4.5**).
- **Archivos creados/modificados:**
  - **Lote 4A (`96a3a52` — CI/CD, higiene Git, siembra prod y guías):** `amplify.yml`, `.gitignore`, `scripts/seedDemoUsersConfig.mjs`, `scripts/seedDemoUsersConfig.d.mts`, `scripts/seed-demo-users.mjs`, `tests/unit/seedDemoUsersConfig.test.ts`, `docs/AWS_SETUP.md`, `docs/ARCHITECTURE.md`.
  - **Lote 4B (`584bf42` — Despliegue productivo en AWS Amplify Hosting Gen 2 `us-east-1`):** `package-lock.json` (sincronizado con `npm install --package-lock-only` para resolver `@aws-amplify/plugin-types` / `@aws-cdk/toolkit-lib` en `npm ci`) y `amplify.yml` (limpieza de `default-packages` de `nvm` para acelerar instalación de Node `v22.24.0`).
  - **Lote 4C (Entregables y cierre):** `README.md` (documentación completa en español, problema, propuesta de valor, guía para el jurado, diagrama Mermaid, tabla de los 11 servicios AWS, 7 capturas reales e instrucciones reproducibles con `npm`), `docs/video-demo-script.md` (guion cronometrado de `3:00` minutos alineado a la rúbrica), `docs/screenshots/01-login-cognito-rbac.png` .. `07-sns-email-alert.jpg`, `docs/PLAN.md` y `docs/PROGRESS.md`.
- **Resultados de verificación en producción (`us-east-1`) y local:**
  - **Deploy Amplify Hosting Gen 2 (`d2t6gx5jglrwdx`, rama `main`):** Implementación `#2` (`584bf42`) completada en verde (`9 min 58 s`); `14/14` stacks CloudFormation en `CREATE_COMPLETE` (`auth`, `docops-alerts`, `storage`, `data` + 8 nested stacks y `docops-events`); URL pública activa en `https://main.d2t6gx5jglrwdx.amplifyapp.com`.
  - **Siembra Cognito y SNS productivo:** cuentas `OPERATOR` y `FINANCE_APPROVER` sembradas vía `node scripts/seed-demo-users.mjs --user-pool-id "us-east-1_<PROD_POOL_ID>" --region us-east-1 --profile docops-dev` (`source: --user-pool-id`); suscripción Email a `DocOpsAlertsTopic` confirmada (`Confirmed`).
  - **Smoke test E2E en URL pública (`https://main.d2t6gx5jglrwdx.amplifyapp.com`):**
    1. **`OPERATOR` + Escenario Demo Real (`3/3`):** `Contrato CloudHosting LATAM` (`$1,200.00 USD` tope, `Alto 75`, `7.45 s`, `$0.0044 USD`), `Factura CloudHosting CH-2026-0891` (`$1,550.00 USD`, sobrecobro `+$350.00 USD / +29.17%`, cargo sin OC `$136.21 USD`, `Crítico 90`, `7.46 s`, `$0.0136 USD`), y `Factura CloudHosting CH-2026-0891 (reenvío)` (`Duplicado SHA-256`, `388 ms`, `$0.0000 USD` IA, ahorro `$0.0120 USD`); bloqueo RBAC verificado en Drawer.
    2. **`FINANCE_APPROVER` + Amazon SNS + CloudWatch:** rechazo ejecutado con comentario en `Factura CloudHosting CH-2026-0891`; confirmados en CloudWatch Logs de producción `3` eventos `SNS_ALERT_PUBLISHED` (`process-document`) + `1` `SNS_NOTIFICATION_PUBLISHED` (`approval-action`) y recepción real de los 4 correos en Gmail.
    3. **Copiloto IA (`Amazon Nova Pro`):** resumen grounded en `4.96 s` (`3,097` tokens: `2,519` entrada / `578` salida) con `3` fuentes documentales clicables.
    4. **Telemetría AWS (`Recharts`):** `6` eventos registrados, latencia promedio `2.42 s`, `9,538` tokens (`$0.0218 USD` costo IA real vs. `$0.0120 USD` ahorro caché = `35.5%` ahorro), distribución `Nova Lite 33.3% / Nova Pro 50.0% / Caché SHA-256 16.7%` y `11/11` servicios AWS activos.
  - **`npm run test` y `npm run build`:** verificados en verde (`21/21` suites Vitest, `214/214` pruebas puras, `0` `vi.mock`, `typecheck` + `vite build` limpios).
- **Próximo paso exacto:** commitear y subir el **Lote 4C** a `main` en GitHub, y grabar el video demo de `3:00` minutos siguiendo `docs/video-demo-script.md`.

---

### Actualización Post-Hackathon — Reinicio de Entorno y Creador Interactivo PNG (`2026-12-14`)
- **Estado:** Completado el 2026-12-14; entornos **Producción** y **Sandbox** limpiados en cero para inicio limpio del jurado.
- **Archivos creados:**
  - Backend Amplify Gen 2: `amplify/functions/reset-workspace/resource.ts`, `amplify/functions/reset-workspace/resetHelpers.ts`, `amplify/functions/reset-workspace/handler.ts`
  - Frontend (lógica y UI): `src/lib/workspaceReset.ts`, `src/components/documents/ResetWorkspaceModal.tsx`, `src/lib/documentBuilder.ts`, `src/lib/documentCanvasRenderer.ts`
  - Script CLI operativo: `scripts/reset-workspace.mjs`
  - Pruebas unitarias puras (`0` mocks AWS): `tests/unit/resetWorkspaceHelpers.test.ts` (`9` pruebas) y `tests/unit/documentBuilder.test.ts` (`8` pruebas)
- **Archivos modificados:** `amplify/data/resource.ts` (`ResetWorkspaceResponse` y mutación `resetDemoWorkspace` para `OPERATOR` y `FINANCE_APPROVER`), `amplify/backend.ts` (permisos `s3:ListBucket` con condición `s3:prefix: ['documents/*']`, `s3:DeleteObject` sobre `documents/*` y `DOCUMENTS_BUCKET_NAME`), `src/hooks/useDocumentUploadQueue.ts` (`enqueueGeneratedFile`), `src/hooks/useDemoKitRunner.ts` (`confirmPreflightAfterReset`), `src/components/documents/UploadModal.tsx`, `src/components/documents/DemoKitBanner.tsx`, `src/App.tsx`, `package.json` (`reset:workspace`), `docs/ARCHITECTURE.md`, `README.md` y `docs/PROGRESS.md`.
- **Resultados de verificación:**
  - `node --check scripts/reset-workspace.mjs` y `node scripts/reset-workspace.mjs --help`: salida `0`.
  - `npm run test`: salida `0` — **`23/23` suites (`231/231` pruebas puras en verde, `0` fallos, `0` skipped, `0` `vi.mock`)**.
  - `npm run build`: salida `0` (`typecheck:app`, `typecheck:backend`, `typecheck:tests` y `vite v8.4.2` con `3783` módulos transformados en `20.18s`).
  - **Limpieza real en AWS (`node scripts/reset-workspace.mjs --target all --profile docops-dev`):**
    - **PROD (`amplify-d2t6gx5jglrwdx-main-branch-59334c08bc`):** eliminados `6` `AuditFinding`, `4` `AuditEvent`, `2` `CopilotMessage`, `6` `TelemetryMetric`, `3` `Document` y `3` objetos en S3 (`documents/*`) → **todos verificados en `0`**.
    - **SANDBOX (`amplify-docopscopilot-darkn-sandbox-5b47ebe161`):** eliminados `13` `AuditFinding`, `9` `AuditEvent`, `8` `CopilotMessage`, `14` `TelemetryMetric`, `3` `Document` y `3` objetos en S3 (`documents/*`) → **todos verificados en `0`**.
    - Cuentas Cognito (`OPERATOR` / `FINANCE_APPROVER`) y suscripciones SNS intactas.
- **Próximo paso exacto:**
  1. Hacer `git add`, `git commit` y `git push origin main` para desplegar la nueva Lambda `reset-workspace` y el Creador interactivo PNG en **AWS Amplify Hosting**.
  2. *(Opcional en desarrollo local)* Ejecutar `npx ampx sandbox --profile docops-dev` en terminal manual si se quiere probar `resetDemoWorkspace` contra el sandbox local.

---

### Rediseño Integral UX/UI (Pre-Lote 4B — `design-taste-frontend`, `ui-ux-pro-max`, `emil-design-eng`)
- **Estado:** Completado el 2026-12-13 (100% frontend; `amplify/` y contratos AWS intactos).
- **Archivos creados:** `src/components/layout/DocOpsBrandMark.tsx`, `src/components/layout/WorkspaceShell.tsx`, `src/hooks/useDemoKitRunner.ts`, `src/hooks/useDocumentUploadQueue.ts`, `src/components/documents/UploadModal.tsx`, `src/components/documents/DemoKitBanner.tsx`, `src/lib/pipelineTableHelpers.ts`, `src/lib/copilotMarkdown.ts`, `src/lib/passwordPolicy.ts`, `tests/unit/pipelineTableHelpers.test.ts` (`9` pruebas), `tests/unit/copilotMarkdown.test.ts` (`4` pruebas) y `tests/unit/passwordPolicy.test.ts` (`5` pruebas).
- **Archivos modificados:** `src/index.css` (curvas `--ease-out` / `--ease-drawer`, `.finops-strip`, `.finops-press`, hover con `@media (hover: hover) and (pointer: fine)`, eliminación de gradientes en `body`), `src/App.tsx`, `src/components/dashboard/KpiStrip.tsx`, `src/components/documents/DocumentPipelineTable.tsx`, `src/components/documents/DocumentDetailDrawer.tsx`, `src/components/copilot/CopilotPanel.tsx`, `src/components/auth/LoginView.tsx` (tarjeta centrada ultraminimalista con switcher segmentado, medidor de fuerza en vivo de 4 segmentos, verificación de coincidencia y filas clicables condicionales `VITE_DEMO_*`), `src/components/observability/AwsTelemetryView.tsx` (micro-armonización de la tira KPI `1px`, conservando 3 gráficas Recharts y los 11 servicios AWS).
- **Archivos eliminados (reemplazados):** `src/components/layout/FinOpsHeader.tsx`, `src/components/documents/UploadZone.tsx`, `src/components/documents/DemoKitButton.tsx`.
- **Resultados de verificación:**
  - `npm run typecheck` (`app`, `backend`, `tests`): salida `0`.
  - `npm run test`: salida `0` — **`21/21` suites (`214/214` pruebas en verde, `0` fallos, `0` skipped, `0` `vi.mock`)**.
  - `npm run build`: salida `0` (`dist/` limpio en Vite 8.4.2).
  - **Validación visual en navegador real (`vite preview` sobre Cognito + AppSync sandbox `us-east-1`):** verificados `Auditoría`, `UploadModal`, `DocumentDetailDrawer` (*Split-Screen* con preview S3 y footer sticky RBAC), `Copiloto IA` (*Split* con rail de cartera) y `Telemetría AWS` a `1440px`, `768px` y `390px` con `0` errores de consola y `0` overflow horizontal. Nota operativa: los valores de `.env.local` que incluyan `#` deben ir entre comillas dobles para que el parser `dotenv` de Vite no trunque la contraseña.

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
