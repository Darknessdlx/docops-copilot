# Plan Maestro de Construcción — DocOps Copilot

Este plan divide el desarrollo en **4 bloques secuenciales**, pensados para ejecutarse en sesiones independientes respetando estrictamente `AGENTS.md` (uso exclusivo de `npm`, TypeScript estricto, cero credenciales hardcodeadas, cero mocks AWS y ejecución manual de `ampx sandbox` por el usuario).

---

## Protocolo para cada sesión / bloque
1. Leer `AGENTS.md`, `docs/PROGRESS.md`, `docs/ARCHITECTURE.md` y la sección del bloque activo en este documento.
2. Ejecutar únicamente las tareas del bloque en curso.
3. Antes de dar el bloque por terminado:
   - Correr `npm run build` (y `npm run test` a partir del Bloque 2).
   - Actualizar los checkboxes aquí en `docs/PLAN.md`.
   - Documentar resultados, archivos modificados y próximos pasos en `docs/PROGRESS.md`.

---

## Bloque 1 — Scaffolding + Backend Core en Amplify Gen 2 (3–4 h)

**Objetivo:** Tener el proyecto inicializado con `npm`, TypeScript estricto, Tailwind CSS Dark Cloud/FinOps configurado, y toda la infraestructura base de AWS Amplify Gen 2 lista para el primer despliegue en `ampx sandbox`.

### Tareas de implementación
- [x] **1.1 Prerrequisitos locales verificados:** Confirmar con el usuario que completó la sección *"Antes del Bloque 1"* en `docs/AWS_SETUP.md` (`aws --version`, perfil `docops-dev` en `us-east-1`, acceso verificado a Bedrock `us.amazon.nova-lite-v1:0` y `us.amazon.nova-pro-v1:0`).
- [x] **1.2 Inicializar proyecto base con `npm`:** Crear `package.json` (con `"engines": { "node": ">=22.12.0", "npm": ">=10.0.0" }` y `"overrides"` acotado para `@aws-amplify/codegen-ui-react` con React 19), `tsconfig.json`, `tsconfig.app.json`, `tsconfig.node.json` (`strict: true`, `noUnusedLocals: true`, `noUnusedParameters: true`, `noFallthroughCasesInSwitch: true`), `vite.config.ts` (con `@vitejs/plugin-react` y `@tailwindcss/vite`) e `index.html`. *(Tailwind CSS v4 sin `tailwind.config.js` ni `postcss.config.js`.)*
- [x] **1.3 Instalar dependencias con `npm`:** Generar `package-lock.json` mediante `npm install` con:
  - Frontend / Amplify: `react`, `react-dom`, `aws-amplify`, `@aws-amplify/ui-react` *(opcional)*, `lucide-react`, `recharts`
  - Dev / Vite / Tailwind v4 / Tests: `vite`, `@vitejs/plugin-react`, `tailwindcss` (v4), `@tailwindcss/vite`, `@types/react`, `@types/react-dom`, `typescript`, `vitest`, `tsx` (para scripts `.mjs`/`.ts`)
  - Backend Amplify Gen 2 / CDK / SDKs v3: `@aws-amplify/backend`, `@aws-amplify/backend-cli`, `@aws-amplify/backend-function`, `aws-cdk-lib`, `constructs`, `@aws-sdk/client-s3`, `@aws-sdk/client-textract`, `@aws-sdk/client-bedrock-runtime`, `@aws-sdk/client-sns`, `@aws-sdk/client-cognito-identity-provider`
- [x] **1.4 Higiene de Git y entorno:** Crear `.gitignore` (excluyendo `node_modules`, `dist`, `.amplify`, `amplify_outputs.json`, `pnpm-lock.yaml`, `yarn.lock`, `.env`, `.env.local`, `.env.*.local`) y `.env.example` (únicamente placeholders vacíos para `VITE_DEMO_*` y `ALERT_EMAIL`). Asegurar que `package-lock.json` permanezca versionado en Git (no incluido en `.gitignore`).
- [x] **1.5 Implementar Auth (`amplify/auth/`):**
  - `amplify/auth/resource.ts` (Cognito User Pool por email + grupos `OPERATOR` y `FINANCE_APPROVER` + trigger `postConfirmation` con permisos `['addUserToGroup', 'listGroupsForUser']`).
  - `amplify/auth/post-confirmation/resource.ts` y `handler.ts` (`runtime: 22`, `resourceGroupName: 'auth'`, logs JSON con retención `2 weeks`, validación `PostConfirmation_ConfirmSignUp` + `AdminListGroupsForUserCommand` antes de asignar `OPERATOR`).
- [x] **1.6 Implementar Storage (`amplify/storage/resource.ts`):** Bucket `docopsDocuments` con reglas disjuntas `allow.groups(['OPERATOR']).to(['read', 'write'])` y `allow.groups(['FINANCE_APPROVER']).to(['read', 'write', 'delete'])` bajo `documents/*` (sin `triggers`).
- [x] **1.7 Implementar Data (`amplify/data/resource.ts`):** Tipos/enum (`ApprovalDecision`, `CopilotCitation`, `CopilotResponse`, `ApprovalResponse`), modelos `Document` (GSIs `listDocumentsByFileHash` y `listDocumentsByVendorNormalized`), `AuditFinding`, `AuditEvent`, `CopilotMessage` (`createdAt` + GSI `listCopilotMessagesBySession`), `TelemetryMetric`, custom mutations tipadas `askCopilot` (`.returns(a.ref('CopilotResponse'))`) y `decideDocumentApproval` (`decision: a.ref('ApprovalDecision').required()`, `.returns(a.ref('ApprovalResponse'))`, `allow.group('FINANCE_APPROVER')`), y autorización `allow.resource(...)` para las 3 Lambdas.
- [x] **1.8 Crear recursos, configuración compartida y esqueletos iniciales de Lambdas (`amplify/tsconfig.json`, `amplify/functions/`):**
  - `amplify/tsconfig.json` (TypeScript estricto Node 22 con `verbatimModuleSyntax` y `erasableSyntaxOnly`) y `amplify/functions/shared/runtimeConfig.ts` (`resolveBedrockModels`, `logStructured`).
  - `process-document/` (`resource.ts` `runtime: 22`, `logging: json` 2 semanas + `handler.ts` con parseo de eventos EventBridge S3).
  - `copilot-chat/` (`resource.ts` `runtime: 22`, `logging: json` 2 semanas + `handler.ts` con validación de argumentos).
  - `approval-action/` (`resource.ts` `runtime: 22`, `logging: json` 2 semanas + `handler.ts` con guard RBAC `FINANCE_APPROVER` en servidor).
- [x] **1.9 Ensamblar `amplify/backend.ts`:**
  - Stack `docops-alerts` (SNS Topic `DocOpsAlertsTopic` + suscripción opcional `ALERT_EMAIL`) y variable `ALERT_TOPIC_ARN` en `processDocument` y `approvalAction`.
  - Configuración `eventBridgeEnabled: true` en el bucket S3 de Amplify.
  - Políticas IAM exactas (S3 `GetObject`, Textract, Bedrock foundation-model + inference-profile, SNS `Publish`).
  - Stack `docops-events` con regla EventBridge (`aws.s3` / `Object Created` / prefijo `documents/` → `processDocument`).
  - Scripts `typecheck:app`, `typecheck:backend`, `typecheck`, `build` y `test` verificados en `package.json`.
- [x] **1.10 Shell mínima `src/` para compilar:** `src/main.tsx`, `src/App.tsx` y `src/index.css` con `@import "tailwindcss";` y bloque `@theme` de Tailwind CSS v4 definiendo los tokens Dark Cloud/FinOps para validar `npm run build`.
- [x] **1.11 Parada obligatoria — Despliegue Sandbox por el usuario:** Solicitar al usuario ejecutar `npx ampx sandbox --profile docops-dev` en su terminal y confirmar generación de `amplify_outputs.json` sin ciclos CloudFormation.

### Criterios de Verificación del Bloque 1
- `npm run build` termina con código `0` y cero errores de TypeScript estricto.
- `git status` no muestra `.env.local` ni credenciales.
- El usuario confirma que `npx ampx sandbox --profile docops-dev` completó el despliegue en `us-east-1`, creó las tablas DynamoDB, Cognito User Pool, Bucket S3, Topic SNS, Regla EventBridge y generó `amplify_outputs.json`.

---

## Bloque 2 — Pipeline IA Serverless + Lambdas + Pruebas Puras (5–6 h)

**Objetivo:** Implementar toda la lógica real de auditoría financiera/contractual en AWS Lambda (SHA-256, Textract, fallback PDF multimodal, Bedrock Model Routing, cruce Contrato vs. Factura, Copiloto con citas, Aprobación RBAC y SNS), junto con los scripts de datos demo y pruebas unitarias puras.

### Tareas de implementación
- [x] **2.1 Capa de dominio pura (`amplify/functions/shared/`):**
  - `hashUtils.ts`: digest SHA-256 (`computeSha256Hex`), decodificación y validación segura de llaves S3 (`decodeS3ObjectKey`, `parseDocumentS3Key`).
  - `vendorNormalizer.ts`: normalización determinística de nombres de proveedores (`"CloudHosting LATAM S.A. de C.V."` → `"cloudhosting latam"`) y comparación `areVendorsEquivalent`.
  - `crossCheck.ts`: selección de contrato aplicable, validación fiscal y cálculo determinístico de sobrecobro (`invoice.totalAmount > contract.contractMonthlyCap`), detección de discrepancias y fusión con hallazgos LLM.
  - `bedrockParser.ts`: parseo defensivo y validación de esquemas JSON devueltos por Bedrock (manejo de bloques markdown ````json`, clamping de `riskScore 0..100`, saneamiento de `severity`, `category`, divisas y citas).
  - `costCalculator.ts`: cálculo de `estimatedAiCostUsd` (tokens Nova Lite/Pro + tarifa referencial Textract) y `cacheSavedUsd` (`0.012` USD `INVOICE` / `0.0035` USD `CONTRACT`).
  - `appsyncClient.ts`: factory del cliente GraphQL IAM tipado con `import type { Schema }`, validación de entorno sin `$amplify/env/*` y caché singleton en invocaciones calientes.
- [ ] **2.2 Implementar `amplify/functions/process-document/handler.ts` completo:**
  - Parseo de evento EventBridge S3 (`documents/{documentId}/{fileName}`).
  - Descarga S3 + cálculo SHA-256 (`node:crypto`) + actualización de estado `HASH_CHECKING`.
  - Consulta GSI `listDocumentsByFileHash`: si hay duplicado, marca `FLAGGED_DUPLICATE`, `cacheHit = true`, crea `AuditFinding` (`DUPLICATE_INVOICE`), `TelemetryMetric` (`CACHE_DEDUP`), publica alerta SNS y termina sin invocar Textract ni Bedrock.
  - Extracción Textract (`AnalyzeExpenseCommand` para facturas, `DetectDocumentTextCommand` para contratos) con fallback automático a **Bedrock Converse `document` PDF** si ocurre `UnsupportedDocumentException`.
  - *Model Routing* en Bedrock (`us.amazon.nova-lite-v1:0` para normalización/resumen + `us.amazon.nova-pro-v1:0` para auditoría profunda y cruce con contratos existentes del mismo `vendorNormalized`).
  - Combinación con validación aritmética pura de sobrecobros, persistencia vía AppSync IAM (`Document`, `AuditFinding`, `AuditEvent`, `TelemetryMetric`), logs CloudWatch estructurados JSON y alerta SNS si `riskLevel` es `HIGH` o `CRITICAL`.
- [ ] **2.3 Implementar `amplify/functions/copilot-chat/handler.ts` completo:**
  - Recuperación de cartera desde AppSync (priorizando `focusDocumentId` + contratos, facturas y hallazgos recientes).
  - Prompt de sistema en español con grounding estricto y salida JSON con `answer` + `citations: [{ documentId, title, excerpt }]`.
  - Invocación a Bedrock `us.amazon.nova-pro-v1:0` vía `ConverseCommand`.
  - Persistencia en `CopilotMessage` (USER y ASSISTANT) y `TelemetryMetric` (`COPILOT_CHAT`).
- [ ] **2.4 Implementar `amplify/functions/approval-action/handler.ts` completo:**
  - Validación de identidad y pertenencia al grupo `FINANCE_APPROVER` desde `event.identity`.
  - Validación de comentario obligatorio y actualización del `Document` (`APPROVED` o `REJECTED`, `reviewedByEmail`, `reviewComment`, `reviewedAt`).
  - Registro en `AuditEvent` y publicación de notificación en SNS (`DocOpsAlertsTopic`).
- [x] **2.5 Pruebas unitarias puras en Vitest (`tests/unit/`):**
  - **Sin mocks de AWS SDK:** suites puras para `hashUtils`, `vendorNormalizer`, `costCalculator`, `bedrockParser`, `crossCheck` y `appsyncClient` (`6` archivos / `62` pruebas en verde).
  - Configuración Vitest 5 (`vitest.config.ts`) y TypeScript estricto para pruebas (`tsconfig.test.json`, `tsconfig.node.json` y script `typecheck:tests` integrado en `npm run typecheck` de `package.json`, junto con `"test": "vitest run"`).
- [ ] **2.6 Scripts operativos (`scripts/`):**
  - `scripts/generate-demo-docs.mjs`: genera los 3 archivos PNG reales y nítidos en `public/demo-docs/` (`contrato-cloudhosting-latam.png`, `factura-cloudhosting-sobrecobro.png`, `factura-cloudhosting-duplicada.png`).
  - `scripts/seed-demo-users.mjs`: lee `amplify_outputs.json` y variables de entorno (o argumentos CLI, nunca hardcodeadas) para crear/actualizar las 2 cuentas demo en Cognito (`OPERATOR` y `FINANCE_APPROVER`).
- [ ] **2.7 Parada obligatoria — Sincronización y pruebas en AWS real:** Pedir al usuario confirmar `ampx sandbox --profile docops-dev` sincronizado, crear `.env.local`, ejecutar `npm run seed:demo-users` y verificar logs en CloudWatch al subir los documentos demo o probar mutaciones.

### Criterios de Verificación del Bloque 2
- `npm run test` pasa el 100% de las pruebas unitarias puras (0 mocks de AWS).
- `npm run build` pasa sin errores de TypeScript.
- Los 3 archivos PNG de `public/demo-docs/` son legibles y tienen las cifras exactas (`\$1,200` contrato vs. `\$1,550` factura + duplicado exacto en bytes).
- Verificado en AWS real (`ampx sandbox`): al procesar los 3 archivos en S3, DynamoDB/AppSync refleja `CONTRACT_OVERCHARGE` por `+\$350` y `FLAGGED_DUPLICATE` con `cacheHit = true` y costo `\$0`, y SNS recibe alerta.

---

## Bloque 3 — Frontend Dark Cloud/FinOps 100% Español (6–7 h)

**Objetivo:** Construir la experiencia completa de usuario en React + Vite + Tailwind CSS con estética oscura Cloud/FinOps, suscripciones en vivo de AppSync, flujo RBAC completo, Copiloto con citas y vista de Telemetría AWS.

### Tareas de implementación
- [ ] **3.1 Sistema visual y configuración (`src/index.css` con `@theme` de Tailwind v4, `vite.config.ts` con `@tailwindcss/vite`, `src/lib/`):**
  - Paleta `#0B1120` / `#111827` / `#1F2937`, fuentes `Inter` + `JetBrains Mono`, clases utilitarias para badges de riesgo, stepper de pipeline y scrollbars oscuras.
  - `src/lib/amplifyClient.ts` y `src/lib/formatters.ts` (moneda USD, fechas en español, latencia ms, costos 4 decimales).
- [ ] **3.2 Autenticación Cognito y RBAC (`src/contexts/AuthContext.tsx`, `src/components/auth/LoginView.tsx`):**
  - Manejo de sesión real con `aws-amplify/auth` (`signIn`, `signUp`, `confirmSignUp`, `signOut`, `fetchAuthSession`).
  - Lectura de `cognito:groups` del `accessToken.payload` para exponer `role: 'FINANCE_APPROVER' | 'OPERATOR'`.
  - `LoginView.tsx` 100% español: login/registro estándar + panel **"Acceso Rápido para Evaluadores"** que **solo se renderiza** si existen las variables `VITE_DEMO_*`.
- [ ] **3.3 Cabecera y KPIs FinOps (`FinOpsHeader.tsx`, `KpiStrip.tsx`):**
  - Navegación entre 3 vistas principales: **Bandeja de Auditoría**, **Copiloto IA** y **Telemetría AWS**.
  - Badge visible del rol activo (`Operador` vs `Director de Finanzas`).
  - 4 tarjetas KPI en tiempo real: *Monto Total Auditado*, *Sobrecobros / Riesgo Detectado*, *Pendientes de Aprobación* y *Ahorro Caché SHA-256 / Costo IA*.
- [ ] **3.4 Zona de Carga + Kit Demo 1-Clic (`UploadZone.tsx`, `DemoKitButton.tsx`, `src/lib/demoKit.ts`):**
  - Drag & Drop de PDF/PNG/JPG con selector `Factura / Recibo` vs `Contrato`.
  - Flujo obligatorio: crear registro en AppSync (`Document`) con UUID → subir a `documents/{docId}/{fileName}` con `uploadData()`.
  - Botón **"Cargar Escenario Demo Real (3 archivos)"** que sube los 3 PNG reales de `public/demo-docs/` a S3 y muestra el progreso.
- [ ] **3.5 Bandeja en Tiempo Real y Drawer de Detalle (`DocumentPipelineTable.tsx`, `DocumentDetailDrawer.tsx`):**
  - Suscripción en vivo con `client.models.Document.observeQuery()`.
  - Stepper animado por fila (`Subido → Hash → OCR Textract → Auditoría Bedrock → Listo / Duplicado`).
  - Drawer lateral con:
    - Preview de imagen/PDF usando URL firmada de S3 (`getUrl()`).
    - Comparativa visual **Contrato Pactado vs. Factura Cobrada** cuando exista hallazgo `CONTRACT_OVERCHARGE`.
    - Lista de `AuditFinding` con cita literal (`evidenceQuote`), impacto USD y acción recomendada.
    - Bitácora cronológica `AuditEvent`.
    - Panel de decisión RBAC: formulario Aprobar / Rechazar con comentario obligatorio habilitado **solo** para `FINANCE_APPROVER` (para `OPERATOR`, muestra estado bloqueado explicando la protección de Cognito/AppSync).
- [ ] **3.6 Copiloto Conversacional con Citas (`CopilotPanel.tsx`):**
  - Chat persistente por sesión en español con sugerencias de consulta rápida.
  - Selector opcional de documento en foco (`focusDocumentId`).
  - Renderizado de **chips de citas clicables** que abren directamente el `DocumentDetailDrawer` del documento citado.
  - Pie técnico con modelo (`Nova Pro`), latencia y tokens.
- [ ] **3.7 Vista de Observabilidad y Arquitectura (`AwsTelemetryView.tsx`):**
  - Gráficas con `recharts`: distribución *Model Routing* (`Nova Lite` vs `Nova Pro` vs `Caché SHA-256`), latencias por operación y comparativa Costo IA vs Ahorro por Deduplicación.
  - Resumen visual de los 11 servicios AWS integrados.

### Criterios de Verificación del Bloque 3
- `npm run build` compila con `0` errores TypeScript y bundle Vite limpio.
- `npm run test` sigue en verde.
- Con `ampx sandbox` + `npm run dev`, prueba completa en navegador real:
  1. Entrar como `OPERATOR` → ejecutar Kit Demo 1-clic → ver transición en vivo sin recargar hasta `PENDING_APPROVAL` y `FLAGGED_DUPLICATE`.
  2. Verificar sobrecobro `+$350` en la factura de CloudHosting y bloqueo de aprobación para `OPERATOR`.
  3. Cerrar sesión, entrar como `FINANCE_APPROVER` → rechazar la factura con comentario → verificar `AuditEvent` y recepción de alerta SNS.
  4. Consultar al Copiloto y hacer clic en la cita devuelta para abrir el documento.
  5. Verificar gráficas con datos reales en la pestaña **Telemetría AWS**.

---

## Bloque 4 — Producción en Amplify Hosting + Pulido + Entregables (3–4 h)

**Objetivo:** Publicar la aplicación en producción sobre **AWS Amplify Hosting** conectado a GitHub, verificar el funcionamiento público de extremo a extremo y completar todos los entregables del hackathon.

### Tareas de implementación
- [ ] **4.1 Archivo de build CI/CD (`amplify.yml`):** Configurar pipeline oficial Amplify Gen 2 usando **`npm`** exclusivamente (`npm ci` respetando `package-lock.json` y `overrides` de `package.json`, `npx ampx pipeline-deploy`, `npm run build`, artefactos en `dist/`).
- [ ] **4.2 Auditoría de seguridad y limpieza Git:**
  - Revisar `git status` y `git diff` para confirmar cero secretos, cero `.env.local`, cero `amplify_outputs.json` con datos indeseados y cero código muerto.
  - Correr `npm run test` y `npm run build`.
- [ ] **4.3 Publicación en GitHub + Amplify Hosting (con guía en `docs/AWS_SETUP.md`):**
  - Conectar repositorio en AWS Amplify Hosting (`us-east-1`), configurar variables de entorno (`VITE_DEMO_*`, `BEDROCK_*`, `ALERT_EMAIL`) y ejecutar despliegue productivo.
  - Sembrar cuentas demo sobre el User Pool de producción usando `scripts/seed-demo-users.mjs`.
  - Confirmar suscripción SNS de producción en el correo configurado.
- [ ] **4.4 Documentación y entregables del hackathon:**
  - `README.md` completo en español: descripción del problema, propuesta de valor, tabla de los 11 servicios AWS, diagrama Mermaid de arquitectura, instrucciones reproducibles con `npm`, capturas de pantalla reales de la app desplegada y guía rápida de prueba para el jurado.
  - `docs/video-demo-script.md`: guion cronometrado de **3 minutos exactos** alineado con cada porcentaje de la rúbrica.
- [ ] **4.5 Smoke test final en URL pública de Amplify Hosting:** Repetir flujo completo Operador → Kit Demo → Finanzas → Copiloto → Telemetría en la URL productiva.

### Criterios de Verificación del Bloque 4
- Despliegue verde en AWS Amplify Hosting (`us-east-1`) accesible públicamente sin errores en consola del navegador.
- Flujo E2E completo validado sobre producción (sin sandbox local).
- `README.md`, diagrama de arquitectura, guion de video demo y capturas listos y actualizados en `docs/PROGRESS.md`.
