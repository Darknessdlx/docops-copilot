# Progreso y Bitácora de Sesiones — DocOps Copilot

Este archivo es la **memoria viva entre conversaciones**. Cada sesión debe leerlo al comenzar y actualizarlo al terminar su bloque.

---

## 1. Estado General del Proyecto

| Campo | Valor actual |
| :--- | :--- |
| **Proyecto** | DocOps Copilot (Hackathon AWS Amplify + Código Facilito) |
| **Vertical** | Copilotos inteligentes (Financiero y Contractual para PyMEs) |
| **Bloque activo** | **Bloque 1 — En progreso (Puntos 1.1, 1.2, 1.3, 1.4 y 1.10 completados; listo para Lote 1B: 1.5–1.9 y 1.11)** |
| **Estado actual** | Lote 1A completado y verificado tras migración a `npm` (`npm 11.12.0`, `package-lock.json`, Tailwind CSS v4, shell `src/`) y los 11/11 servicios AWS verificados en `us-east-1`; listo para Lote 1B (`amplify/` + sandbox) |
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
- [ ] Primer `npx ampx sandbox --profile docops-dev` completado (Bloque 1)
- [ ] Suscripción SNS `DocOpsAlertsTopic` confirmada en email (Bloque 1)
- [ ] `.env.local` creado y usuarios demo sembrados en Cognito sandbox (Bloque 2)
- [ ] App conectada en AWS Amplify Hosting `us-east-1` y usuarios sembrados en prod (Bloque 4)

---

## 3. Resumen por Bloques

| Bloque | Nombre | Estado | Fecha | `npm run build` | `npm run test` | Validación AWS real | Notas |
| :---: | :--- | :--- | :--- | :---: | :---: | :---: | :--- |
| **0** | Ideación y Documentación Base | **Completado** | 2026-12-12 | N/A | N/A | N/A | `AGENTS.md` + 4 docs creados |
| **1** | Scaffolding + Backend Core Amplify Gen 2 | En progreso | 2026-12-12 | OK | — | 11/11 servicios OK | 1.1–1.4 y 1.10 completados; migrado a npm por bloqueo Amplify Windows; listo para Lote 1B: 1.5–1.9 y 1.11 |
| **2** | Pipeline IA Serverless + Lambdas + Tests Puros | Pendiente | — | — | — | — | — |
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
- **Estado:** En progreso (Lote 1A completado el 2026-12-12: puntos 1.1, 1.2, 1.3, 1.4 y 1.10)
- **Archivos creados/modificados:**
  - Configuración raíz: `package.json`, `package-lock.json`, `.gitignore`, `.env.example`, `tsconfig.json`, `tsconfig.app.json`, `tsconfig.node.json`, `vite.config.ts`, `index.html`
  - Shell frontend (`src/`): `src/vite-env.d.ts`, `src/index.css`, `src/main.tsx`, `src/App.tsx`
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
  - `npx ampx sandbox --profile docops-dev` (ejecutado por usuario): *(pendiente — punto 1.11, después de Lote 1B)*
- **Ajustes / bloqueos / pendientes para Lote 1B y Bloque 2:**
  - **Migración `pnpm` → `npm` en Lote 1A:** `@aws-amplify/cli-core@2.2.7` lanzó `UnsupportedPackageManagerError: Amplify does not support PNPM on Windows.` al ejecutar `ampx --version` bajo `pnpm`. Se migró el proyecto a `npm 11.12.0` + `package-lock.json` (eliminando `.npmrc` y `pnpm-lock.yaml`) con `"engines"` y `"overrides"` acotado para `@aws-amplify/codegen-ui-react` (`react: "$react"`, `react-dom: "$react-dom"`) para React 19, validando `npm install` sin errores `ERESOLVE` y `npx ampx --version` con código `0`.
  - Sin bloqueos de cuenta AWS (Amazon Textract quedó activo al migrar la cuenta nueva al plan de pago).
  - **Windows PATH:** AWS CLI v2 está en `%LOCALAPPDATA%\Programs\Amazon\AWSCLIV2\` (ya en el `Path` de usuario); si una terminal abierta no reconoce `aws`, basta abrir una nueva sesión o reiniciar el IDE.
  - **Próximo paso exacto:** **Lote 1B (puntos 1.5–1.9 y 1.11)** — implementar `amplify/auth/`, `amplify/storage/`, `amplify/data/`, esqueletos de Lambdas en `amplify/functions/`, ensamblar `amplify/backend.ts` y preparar el primer despliegue manual con `npx ampx sandbox --profile docops-dev`.

---

### Bloque 2 — Pipeline IA Serverless + Lambdas + Pruebas Puras
- **Estado:** Pendiente
- **Archivos creados/modificados:**
  - *(Por llenar al completar Bloque 2)*
- **Resultados de verificación:**
  - `npm run test`: *(pendiente)*
  - `npm run build`: *(pendiente)*
  - Prueba real S3 → EventBridge → Lambda → Textract → Bedrock → AppSync → SNS: *(pendiente)*
- **Ajustes / bloqueos / pendientes para Bloque 3:**
  - *(Por llenar al completar Bloque 2)*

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
