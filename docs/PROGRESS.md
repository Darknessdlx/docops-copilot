# Progreso y Bitácora de Sesiones — DocOps Copilot

Este archivo es la **memoria viva entre conversaciones**. Cada sesión debe leerlo al comenzar y actualizarlo al terminar su bloque.

---

## 1. Estado General del Proyecto

| Campo | Valor actual |
| :--- | :--- |
| **Proyecto** | DocOps Copilot (Hackathon AWS Amplify + Código Facilito) |
| **Vertical** | Copilotos inteligentes (Financiero y Contractual para PyMEs) |
| **Bloque activo** | **Documentación base aprobada — Listo para Bloque 1** |
| **Estado actual** | Documentación base creada; esperando revisión del usuario e inicio del Bloque 1 |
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
- [ ] Invocación de prueba Bedrock verificada (`us.amazon.nova-lite-v1:0` y `us.amazon.nova-pro-v1:0`) *(Pendiente: cuenta AWS recién creada en verificación automática < 2h; S3, CloudFormation y listado de modelos Nova en `us-east-1` ya funcionan)*
- [ ] Primer `pnpm exec ampx sandbox --profile docops-dev` completado (Bloque 1)
- [ ] Suscripción SNS `DocOpsAlertsTopic` confirmada en email (Bloque 1)
- [ ] `.env.local` creado y usuarios demo sembrados en Cognito sandbox (Bloque 2)
- [ ] App conectada en AWS Amplify Hosting `us-east-1` y usuarios sembrados en prod (Bloque 4)

---

## 3. Resumen por Bloques

| Bloque | Nombre | Estado | Fecha | `pnpm run build` | `pnpm run test` | Validación AWS real | Notas |
| :---: | :--- | :--- | :--- | :---: | :---: | :---: | :--- |
| **0** | Ideación y Documentación Base | **Completado** | 2026-12-12 | N/A | N/A | N/A | `AGENTS.md` + 4 docs creados |
| **1** | Scaffolding + Backend Core Amplify Gen 2 | Pendiente | — | — | — | — | — |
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
- **Estado:** Pendiente
- **Archivos creados/modificados:**
  - *(Por llenar al completar Bloque 1)*
- **Resultados de verificación:**
  - `pnpm run build`: *(pendiente)*
  - `pnpm exec ampx sandbox --profile docops-dev` (ejecutado por usuario): *(pendiente)*
- **Ajustes / bloqueos / pendientes para Bloque 2:**
  - *(Por llenar al completar Bloque 1)*

---

### Bloque 2 — Pipeline IA Serverless + Lambdas + Pruebas Puras
- **Estado:** Pendiente
- **Archivos creados/modificados:**
  - *(Por llenar al completar Bloque 2)*
- **Resultados de verificación:**
  - `pnpm run test`: *(pendiente)*
  - `pnpm run build`: *(pendiente)*
  - Prueba real S3 → EventBridge → Lambda → Textract → Bedrock → AppSync → SNS: *(pendiente)*
- **Ajustes / bloqueos / pendientes para Bloque 3:**
  - *(Por llenar al completar Bloque 2)*

---

### Bloque 3 — Frontend Dark Cloud/FinOps 100% Español
- **Estado:** Pendiente
- **Archivos creados/modificados:**
  - *(Por llenar al completar Bloque 3)*
- **Resultados de verificación:**
  - `pnpm run test` / `pnpm run build`: *(pendiente)*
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
| **ADR-03** | **Gestor único `pnpm` (v10) + `.npmrc` `node-linker=hoisted`** | Lockfile único (`pnpm-lock.yaml`), `.npmrc` versionado en Git para evitar fallos de `aws-cdk-lib`/`esbuild` en Windows y CI/CD, `pnpm.onlyBuiltDependencies` y `corepack enable` en `amplify.yml`. |
| **ADR-04** | **React + Vite + Tailwind CSS v4 (`@tailwindcss/vite`) Dark Cloud/FinOps (100% español)** | Tokens oscuros en `src/index.css` con `@theme` (sin `tailwind.config.js`/`postcss.config.js`), despliegue ágil sin fricciones SSR y máxima legibilidad financiera. |
| **ADR-05** | **Amazon Nova Lite + Nova Pro (*Model Routing*)** | Optimización costo/latencia en `us-east-1` (`us.amazon.nova-lite-v1:0` + `us.amazon.nova-pro-v1:0`), configurables vía env vars. |
| **ADR-06** | **DAG CDK con EventBridge + SNS en stacks separados** | Evita dependencias circulares CloudFormation entre `storage` y `data` al combinar triggers S3 con AppSync IAM. |
| **ADR-07** | **Cognito RBAC real + cuentas demo vía `VITE_DEMO_*`** | Permite prueba instantánea por el jurado manteniendo cero credenciales hardcodeadas y bloqueo real en servidor para `FINANCE_APPROVER`. |
| **ADR-08** | **Cero mocks AWS + `ampx sandbox` manual por el usuario** | Garantiza pruebas sobre AWS real (tests Vitest solo para dominio puro) y control total del usuario sobre despliegues y costos. |
