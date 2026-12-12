# AGENTS.md — Reglas del Proyecto DocOps Copilot

> **DocOps Copilot** es un Copiloto Financiero y Contractual para PyMEs construido con **AWS Amplify Gen 2** y **React + Vite + TypeScript + Tailwind CSS** para el Hackathon de AWS + Código Facilito.

Este archivo es la **fuente de verdad normativa** para cualquier agente o sesión de trabajo en `c:\dev\aws-hackaton`. Toda instrucción aquí descrita es obligatoria.

---

## 1. Protocolo Obligatorio de Inicio y Cierre de Sesión

### Al iniciar cualquier conversación o bloque
1. Leer **antes de escribir o modificar código**:
   - `AGENTS.md` (este archivo)
   - `docs/PROGRESS.md` (estado actual, último bloque completado, pendientes y bloqueos)
   - `docs/PLAN.md` (checkboxes y criterios de verificación del bloque activo)
   - `docs/ARCHITECTURE.md` (esquemas, DAG de recursos, IAM, modelos Bedrock y contratos)
   - `docs/AWS_SETUP.md` (si hay prerequisitos manuales pendientes en la cuenta AWS)
2. Verificar qué existe realmente en el workspace (`package.json`, `amplify/`, `src/`, `amplify_outputs.json`) antes de asumir que un archivo ya fue creado.
3. Trabajar únicamente en el **bloque asignado** en la conversación actual, sin adelantarse a destruir o reescribir configuraciones ya validadas en bloques previos.

### Al cerrar cualquier bloque
1. Ejecutar verificaciones técnicas obligatorias (`pnpm run build` y `pnpm run test` cuando existan).
2. Verificar que **no haya secretos ni archivos sensibles** por commitear (`git status`, `git diff`).
3. Actualizar los checkboxes completados en `docs/PLAN.md`.
4. Registrar archivos creados/modificados, resultados reales de verificación, notas y próximos pasos en `docs/PROGRESS.md`.

---

## 2. Entorno, Sistema Operativo y Gestor de Paquetes

### Gestor de paquetes único: `pnpm`
- **USAR `pnpm` EN ABSOLUTAMENTE TODO**: `pnpm install`, `pnpm add`, `pnpm remove`, `pnpm run`, `pnpm exec`, `pnpm dlx`.
- **PROHIBIDO usar `npm`, `npx` o `yarn`** en scripts, documentación, `package.json`, `amplify.yml` o comandos de terminal.
- El archivo de lock oficial del proyecto es `pnpm-lock.yaml`. No generar `package-lock.json` ni `yarn.lock`.
- `.npmrc` en la raíz del proyecto con `node-linker=hoisted` **obligatorio y versionado en Git** (no agregarlo a `.gitignore`), para evitar fallos de resolución de módulos transitivos en `aws-cdk-lib`, `ampx sandbox` y empaquetado `esbuild` de Lambdas en Windows y en AWS Amplify Hosting.
- En `pnpm v10+`, declarar `"packageManager": "pnpm@10.17.1"` y `"pnpm": { "onlyBuiltDependencies": ["esbuild"] }` (u otros scripts nativos estrictamente necesarios) en `package.json`; en `amplify.yml`, activar `pnpm` con `corepack enable` sin invocar `npm`.

### Entorno local: Windows + PowerShell 5.1
- Todas las instrucciones y comandos de terminal deben funcionar en **Windows PowerShell 5.1**.
- **PROHIBIDO encadenar comandos con `&&` o `||`** (PowerShell 5.1 no los soporta). Usar `;` o líneas separadas y comprobar `$LASTEXITCODE` / `$?`.
- No asumir utilidades POSIX (`rm -rf`, `grep`, `head`, `tail`, `sed`, `awk`); usar cmdlets nativos de PowerShell (`Remove-Item`, `Select-String`, `Get-Content`) o scripts Node `.mjs`.

### TypeScript estricto obligatorio
- `tsconfig.json` / `tsconfig.app.json` / `tsconfig.node.json` deben mantener:
  - `"strict": true`
  - `"noUnusedLocals": true`
  - `"noUnusedParameters": true`
  - `"noFallthroughCasesInSwitch": true`
- **PROHIBIDO usar `any`** salvo casos excepcionales con tipo `unknown` validado por type guard y comentario justificando la razón.
- **PROHIBIDO usar `@ts-ignore` o `@ts-expect-error`** para ocultar errores de compilación.
- Nunca modificar código ni tests relajando aserciones o validaciones para que compile o pase.

---

## 3. Stack Tecnológico y Dirección Visual Obligatoria

### Backend: AWS Amplify Gen 2 (Región fija `us-east-1`)
- Infraestructura como código en TypeScript bajo `amplify/` (`@aws-amplify/backend`, `aws-cdk-lib`, `@aws-sdk/*` v3).
- **Región obligatoria:** `us-east-1` (N. Virginia).
- **Modelos Amazon Bedrock por defecto:**
  - Rápido / clasificación / normalización: `us.amazon.nova-lite-v1:0` (variable `BEDROCK_FAST_MODEL_ID`)
  - Razonamiento profundo / auditoría / cruce / copiloto: `us.amazon.nova-pro-v1:0` (variable `BEDROCK_REASONING_MODEL_ID`)
  - Ambos IDs deben leerse siempre desde variables de entorno con fallback al ID por defecto indicado arriba, para permitir cambio de modelo sin recompilar código.
- Servicios AWS integrados (11 en total): **AWS Amplify Hosting / Gen 2**, **Amazon Cognito**, **Amazon S3**, **Amazon EventBridge**, **AWS Lambda**, **Amazon Textract**, **Amazon Bedrock**, **AWS AppSync**, **Amazon DynamoDB**, **Amazon SNS** y **Amazon CloudWatch**.

### Frontend: React + Vite + TypeScript + Tailwind CSS v4
- **Estilos:** **Tailwind CSS v4** integrado mediante el plugin oficial `@tailwindcss/vite` en `vite.config.ts` (`@import "tailwindcss";` y tokens Dark Cloud/FinOps en bloque `@theme` dentro de `src/index.css`). **No usar** `tailwind.config.js` ni `postcss.config.js`.
- Librerías UI permitidas/estándar: `aws-amplify`, `@aws-amplify/ui-react` (opcional o hooks propios con `aws-amplify/auth`), `lucide-react`, `recharts`.
- **Idioma de la interfaz:** **100% en español** (etiquetas, mensajes de error, tooltips, fechas, estados de pipeline y prompts de sistema hacia el Copiloto). El pipeline OCR + Bedrock debe aceptar documentos tanto en español como en inglés.
- **Estética obligatoria:** **Dark Mode Cloud/FinOps ejecutivo** (consola moderna de ingeniería financiera):
  - Fondo principal: `#0B1120` (obsidiana/grafito profundo)
  - Superficies/tarjetas: `#111827` y `#161F33`
  - Bordes sutiles: `#1F2937` / `#2A364F`
  - Tipografía UI: `Inter` (o sistema sans nítido) y `JetBrains Mono` (`tabular-nums`) para montos, hashes SHA-256, tokens, latencias y costos USD
  - Acentos semánticos:
    - Esmeralda `#10B981`: ahorro, aprobado, caché hit, estado saludable
    - Ámbar `#F59E0B`: advertencia, riesgo medio, pendiente de revisión
    - Carmesí `#F43F5E`: crítico, sobrecobro, duplicado, rechazo
    - Índigo/Cian `#38BDF8` / `#6366F1`: acciones primarias, pasos activos de pipeline AWS y Copiloto

---

## 4. Regla Estricta: Prohibido Hardcodear Credenciales o Secretos

- **PROHIBIDO escribir Access Keys (`AKIA...`), Secret Access Keys, contraseñas, tokens JWT, ARN de cuentas privadas ni emails personales** dentro de código fuente (`src/`, `amplify/`, `scripts/`), pruebas, `README.md` o cualquier archivo versionado en Git.
- **Gestión obligatoria de cuentas demo RBAC (`OPERATOR` y `FINANCE_APPROVER`):**
  - Las credenciales de acceso rápido en `LoginView` se leen **únicamente** desde variables de entorno Vite:
    - `VITE_DEMO_OPERATOR_EMAIL`
    - `VITE_DEMO_OPERATOR_PASSWORD`
    - `VITE_DEMO_FINANCE_EMAIL`
    - `VITE_DEMO_FINANCE_PASSWORD`
  - En desarrollo local, dichas variables viven en `.env.local` (ignorado en `.gitignore`).
  - En producción, se configuran directamente en **Environment Variables** de la consola de **AWS Amplify Hosting**.
  - Los botones de "Acceso Rápido Demo" en `LoginView` **solo deben renderizarse** cuando las variables `VITE_DEMO_*` correspondientes estén definidas y no vacías.
  - `.env.example` debe contener **solo placeholders vacíos o descriptivos**, nunca valores reales.
- `.gitignore` debe excluir explícitamente: `node_modules/`, `dist/`, `.amplify/`, `amplify_outputs.json` (excepto si el usuario decide explícitamente versionar uno saneado en producción, por defecto ignorado), `.env`, `.env.local`, `.env.*.local`, `*.pem`, `*.key`. (`.npmrc` NO debe ignorarse; debe permanecer versionado en Git para conservar `node-linker=hoisted` en local y CI/CD.)

---

## 5. Regla Estricta: Prohibido Simular Servicios AWS con Mocks

- **PROHIBIDO implementar mocks, stubs, "offline demo mode", respuestas falsas o datos simulados** para Amazon S3, Amazon Textract, Amazon Bedrock, AWS AppSync, Amazon DynamoDB, Amazon Cognito, Amazon EventBridge o Amazon SNS en el código de aplicación o en scripts.
- **El Kit Demo de 1-clic** (`DemoKitButton`) no simula resultados: toma archivos de prueba reales (`public/demo-docs/*.png`), los sube a **Amazon S3** usando `uploadData()` de Amplify y deja que **EventBridge → Lambda → Textract → Bedrock → AppSync → SNS** los procese de verdad en AWS.
- **Pruebas unitarias (`Vitest`):**
  - **PROHIBIDO usar `vi.mock('@aws-sdk/...')` o simular respuestas de clientes AWS.**
  - Vitest prueba **exclusivamente funciones puras de dominio** (por ejemplo: cálculo SHA-256, normalización de nombre de proveedor, algoritmo determinístico de cruce Contrato vs. Factura, parseo/validación defensiva del JSON generado por Bedrock, y cálculo FinOps de costo por tokens).
  - La verificación de integración con servicios AWS se realiza siempre contra recursos reales en **`ampx sandbox`** o en **Amplify Hosting**.

---

## 6. Regla Estricta: Nunca Lanzar `ampx sandbox` desde el Agente

- **PROHIBIDO que el agente ejecute `pnpm exec ampx sandbox`** (ni en primer plano, ni con `IsDaemon: true`, ni en segundo plano).
- **PROHIBIDO ejecutar `pnpm exec ampx sandbox delete`** o comandos destructivos sobre stacks de CloudFormation, buckets S3 o User Pools sin orden explícita del usuario.
- El usuario correrá `pnpm exec ampx sandbox --profile docops-dev` manualmente en su propia terminal.
- **Protocolo cuando un cambio requiera desplegar o actualizar el sandbox:**
  1. Verificar que el código TypeScript compile limpio localmente (`pnpm run build` / verificación de tipos).
  2. Detenerse e indicar claramente al usuario:
     - El comando exacto a correr en su terminal: `pnpm exec ampx sandbox --profile docops-dev`
     - Qué salida o archivos esperar (por ejemplo, actualización de `amplify_outputs.json` sin errores).
     - Qué pruebas o pasos ejecutar a continuación una vez que el sandbox esté activo.

---

## 7. Salvaguardas Técnicas Obligatorias de Amplify Gen 2

1. **DAG de stacks CDK sin dependencias circulares:**
   - Respetar estrictamente el orden de dependencias definido en `docs/ARCHITECTURE.md`:
     `auth` & `docops-alerts` (SNS) → `storage` (S3) → `data` (AppSync + DynamoDB + Lambdas `process-document`, `copilot-chat`, `approval-action` con `resourceGroupName: 'data'`) → `docops-events` (Regla EventBridge S3 → `process-document`).
   - **PROHIBIDO** usar `defineStorage({ triggers: { onUpload: ... } })` si la función trigger también está autorizada en `defineData({ schema })` con `allow.resource(...)`: genera dependencia circular entre los stacks `storage` y `data` en CloudFormation. Usar **EventBridge** en un stack dedicado `docops-events` como se detalla en `docs/ARCHITECTURE.md`.
2. **Actualizaciones en tiempo real vía AppSync:**
   - La Lambda `process-document` **debe** leer y actualizar los modelos `Document`, `AuditFinding`, `AuditEvent` y `TelemetryMetric` mediante el **cliente GraphQL de AppSync firmado con IAM** (no escribiendo directamente con `DynamoDBClient`), para que las suscripciones `observeQuery()` del frontend reciban cada cambio de etapa en vivo.
3. **Permisos IAM obligatorios para Inference Profiles de Bedrock:**
   - Las políticas IAM para `bedrock:InvokeModel` y `bedrock:InvokeModelWithResponseStream` deben incluir **ambos** recursos:
     - `arn:aws:bedrock:*::foundation-model/*`
     - `arn:aws:bedrock:*:*:inference-profile/*`
4. **Resiliencia OCR para PDFs multipágina:**
   - `Textract AnalyzeExpenseCommand` / `DetectDocumentTextCommand` síncronos aceptan PNG, JPG y PDF de 1 página. Si Textract lanza `UnsupportedDocumentException` (PDF multipágina), `process-document` debe aplicar **fallback automático** enviando el documento a **Amazon Bedrock Converse API** con bloque nativo `document` (`format: 'pdf'`).
5. **RBAC estricto en servidor:**
   - La mutación `decideDocumentApproval` en `amplify/data/resource.ts` debe protegerse exclusivamente con `allow.group('FINANCE_APPROVER')`. Nunca validar RBAC solo en el frontend.
6. **Deduplicación antes de gastar recursos:**
   - `process-document` calcula SHA-256 del archivo en S3 y consulta el GSI `byFileHash` **antes** de invocar Textract o Bedrock. Si existe coincidencia previa, marca `FLAGGED_DUPLICATE`, registra ahorro en `TelemetryMetric` y dispara alerta SNS sin consumir OCR ni LLM.
7. **Compatibilidad `pnpm` (v10) + Amplify Gen 2 / CDK:**
   - Mantener `.npmrc` con `node-linker=hoisted` versionado en Git (evita errores de módulos faltantes en `aws-cdk-lib` / `esbuild` y problemas de symlinks en Windows), declarar `pnpm.onlyBuiltDependencies` en `package.json` (p. ej. `["esbuild"]`) para que `pnpm v10` no bloquee scripts de compilación requeridos por Vite/CDK, y usar `"packageManager"` + `corepack enable` en `amplify.yml` para reproducir exactamente la misma versión de `pnpm` en Amplify Hosting sin usar `npm` ni `npx`.

---

## 8. Criterio de Calidad de Código

- Funciones pequeñas, modulares y con responsabilidad única (separar lógica pura testeable en `amplify/functions/shared/` de los adaptadores AWS SDK).
- Manejar errores de forma explícita y visible en UI y logs CloudWatch estructurados (JSON con `documentId`, `stage`, `latencyMs`, `modelId`).
- Mantener la documentación actualizada: cualquier cambio de esquema, variable de entorno o flujo AWS debe reflejarse en `docs/ARCHITECTURE.md` y `docs/PROGRESS.md`.
