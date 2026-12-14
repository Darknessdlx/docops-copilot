# DocOps Copilot — Copiloto Financiero y Contractual Autónomo para PyMEs

[![AWS Amplify Gen 2](https://img.shields.io/badge/AWS_Amplify-Gen_2-FF9900?style=flat-square&logo=awsamplify&logoColor=white)](https://main.d2t6gx5jglrwdx.amplifyapp.com)
[![Region us-east-1](https://img.shields.io/badge/AWS_Region-us--east--1-232F3E?style=flat-square&logo=amazonaws&logoColor=white)](https://main.d2t6gx5jglrwdx.amplifyapp.com)
[![Amazon Bedrock](https://img.shields.io/badge/Amazon_Bedrock-Nova_Lite_%2B_Nova_Pro-0EA5E9?style=flat-square)](https://main.d2t6gx5jglrwdx.amplifyapp.com)
[![React 19 + TypeScript](https://img.shields.io/badge/React_19-TypeScript_Strict-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://main.d2t6gx5jglrwdx.amplifyapp.com)
[![Tests Vitest](https://img.shields.io/badge/Vitest-231%2F231_Pruebas_Puras-10B981?style=flat-square)](https://main.d2t6gx5jglrwdx.amplifyapp.com)

> **Demo en producción (AWS Amplify Hosting `us-east-1`):** https://main.d2t6gx5jglrwdx.amplifyapp.com  
> **Vertical:** Copilotos inteligentes — Auditoría Financiera, Contractual y Control FinOps para PyMEs (*Hackathon AWS + Código Facilito*)

**DocOps Copilot** es una plataforma serverless orientada a eventos sobre **AWS Amplify Gen 2** que automatiza la auditoría de facturas y contratos en tiempo real. Combina extracción OCR determinística (**Amazon Textract**), deduplicación O(1) por huella SHA-256 (**Amazon DynamoDB**), *Model Routing* inteligente con **Amazon Bedrock** (**Nova Lite + Nova Pro**), cruce aritmético Contrato vs. Factura, copiloto conversacional grounded con citas clicables, control de acceso por roles (**Amazon Cognito RBAC** + **AWS AppSync**) y alertas ejecutivas vía **Amazon SNS**.

---

## 1. El Problema y la Propuesta de Valor

### El dolor en las PyMEs
Las pequeñas y medianas empresas pierden margen operativo cada mes por tres fugas silenciosas en cuentas por pagar:
1. **Sobrecobros respecto a contratos vigentes:** facturas emitidas por encima del tope mensual pactado o con cargos adicionales sin orden de compra previa.
2. **Pagos duplicados:** reenvíos idénticos de facturas que consumen tiempo humano de revisión (y presupuesto de OCR/LLM si se procesan de nuevo).
3. **Cláusulas ocultas:** renovaciones automáticas con ventanas cortas de preaviso y penalizaciones por terminación anticipada.

### Cómo lo resuelve DocOps Copilot
- **Caché SHA-256 antes de gastar un centavo en IA:** antes de invocar Textract o Bedrock, `process-document` calcula la huella SHA-256 en Lambda y consulta el GSI `listDocumentsByFileHash` en DynamoDB. Todo reenvío idéntico se intercepta en **< 400 ms** con **costo IA `$0.0000 USD`**, estado `Duplicado SHA-256` y alerta inmediata en **Amazon SNS**.
- **Cero alucinaciones aritméticas:** **Amazon Textract** (`AnalyzeExpense` para facturas y `DetectDocumentText` para contratos) extrae montos, impuestos y folios reales; ante PDFs multipágina (`UnsupportedDocumentException`), activa fallback automático hacia **Amazon Bedrock Converse API** con bloque `document` nativo.
- ***Model Routing* FinOps + Cruce Determinístico:** **Amazon Nova Lite** (`us.amazon.nova-lite-v1:0`) normaliza proveedores y metadatos a bajo costo, mientras **Amazon Nova Pro** (`us.amazon.nova-pro-v1:0`) ejecuta auditoría legal/financiera profunda y se combina con validación matemática pura en TypeScript (`totalAmount > contractMonthlyCap`) contra contratos previos del mismo proveedor normalizado.
- **Segregación de funciones en servidor (`RBAC`):** **Amazon Cognito** separa `OPERATOR` y `FINANCE_APPROVER`. Solo el grupo `FINANCE_APPROVER` puede invocar la mutación `decideDocumentApproval` en **AWS AppSync** o eliminar documentos en **Amazon S3**.
- **Observabilidad en vivo de extremo a extremo:** cada etapa actualiza la bandeja en el navegador mediante suscripciones WebSocket `observeQuery()` y registra métricas de tokens, latencia y ahorro en **Amazon CloudWatch** y DynamoDB (`TelemetryMetric`).

---

## 2. Guía Rápida de Prueba para el Jurado (< 2 minutos en Producción)

Abre la aplicación desplegada en **`us-east-1`**:  
👉 **https://main.d2t6gx5jglrwdx.amplifyapp.com**

> **Nota sobre Acceso Rápido RBAC:** El bloque **Acceso rápido · Cognito RBAC** en la pantalla de login autentica sesiones reales contra **Amazon Cognito** usando variables de entorno configuradas directamente en **AWS Amplify Hosting** (cero credenciales hardcodeadas en el repositorio).

### Flujo recomendado paso a paso

1. **Entrar como Operador (`OPERATOR`):**
   - En la pantalla de login, haz clic en **Operador · Carga S3 y Copiloto**.
   - Haz clic en **Escenario Demo (3 archivos)** (esquina superior derecha) o carga cualquier factura/contrato PDF, PNG o JPG desde **Cargar documento**.
   - El sistema sube **3 archivos PNG reales** ([`public/demo-docs/`](public/demo-docs)) a **Amazon S3** y podrás observar cada transición en vivo sin recargar la página:
     - **1. `Contrato CloudHosting LATAM`:** tope mensual `$1,200.00 USD`, riesgo **`Alto (75/100)`**, cláusula de renovación automática a 60 días y penalización del 25%.
     - **2. `Factura CloudHosting CH-2026-0891`:** total `$1,550.00 USD`, riesgo **`Crítico (90/100)`** con cruce automático detectando **sobrecobro contractual de `+$350.00 USD (+29.17%)`**, cargo adicional sin orden de compra (`$136.21 USD`) y ausencia de número de OC.
     - **3. `Factura CloudHosting CH-2026-0891 (reenvío)`:** interceptada por huella SHA-256 en **~388 ms** con **costo IA `$0.0000 USD`** y ahorro de **`$0.0120 USD`** en OCR/LLM (`$1,550.00 USD` evitado).
   - Abre cualquier documento para ver el **Drawer lateral**: vista previa firmada desde S3 (`getUrl()`), comparativa visual **Contrato vs. Factura** y el panel inferior **Decisión Financiera RBAC** mostrando que la aprobación está **bloqueada para el rol `OPERATOR`** desde Cognito y AppSync.

2. **Probar aprobación RBAC como Director de Finanzas (`FINANCE_APPROVER`):**
   - Haz clic en **Cerrar sesión** (esquina inferior izquierda) y entra con **Director de Finanzas · Aprobación RBAC**.
   - Abre `Factura CloudHosting CH-2026-0891`, escribe un comentario de auditoría y pulsa **Rechazar** (o **Aprobar**).
   - Se registra un `AuditEvent` inmutable en DynamoDB y se dispara notificación ejecutiva en **Amazon SNS**.

3. **Consultar al Copiloto IA (`Amazon Nova Pro`):**
   - Cambia a la pestaña **Copiloto IA** en el menú izquierdo y haz clic en una consulta sugerida (por ejemplo, *"Resumen de riesgos pendientes"*).
   - Verifica la respuesta en español con cifras reales de la cartera, **chips de fuentes documentales clicables** (que abren directamente el Drawer del documento citado) y pie técnico con modelo, latencia y tokens.

4. **Inspeccionar Telemetría AWS y FinOps:**
   - Entra a la pestaña **Telemetría AWS** para revisar la distribución de *Model Routing* (**Amazon Nova Lite** vs. **Amazon Nova Pro** vs. **Caché SHA-256**), latencias promedio/máximas, comparativa **Costo IA vs. Ahorro por Deduplicación** y el mapa en vivo de los **11 servicios AWS integrados**.

5. **Seguir probando o reiniciar el entorno desde cero (Post-Demo):**
   - **Crear facturas y contratos reales en 1 clic:** abre **Cargar documento → Crear factura / contrato**, elige una plantilla rápida (*Factura con sobrecobro*, *Factura dentro del contrato* o *Contrato nuevo proveedor*) o personaliza proveedor/montos/cláusulas. La app genera un PNG nítido vía HTML5 `<canvas>` y puedes enviarlo directo a **Amazon S3** para atravesar el pipeline real (`EventBridge → Textract → Bedrock → AppSync → SNS`) o descargarlo como `.png` para probar duplicación SHA-256.
   - **Reiniciar entorno desde la app:** haz clic en **Reiniciar entorno** (o **Reiniciar y ejecutar desde cero** si ya existen documentos demo previos) para limpiar en AWS los 5 modelos de AppSync/DynamoDB y los archivos en S3 (`documents/*`), conservando las cuentas Cognito y suscripciones SNS. También está disponible por CLI mediante `npm run reset:workspace -- --target all --profile docops-dev`.

---

## 3. Arquitectura Serverless en AWS (11 Servicios Integrados)

### Diagrama de Arquitectura y Flujo de Eventos

```mermaid
flowchart LR
    User["Usuario Web (Operador / Finanzas)"] --> Hosting["AWS Amplify Hosting (React + Vite + Tailwind Dark)"]
    Hosting --> Auth["Amazon Cognito (User Pool + Grupos RBAC)"]
    Hosting -->|"uploadData PDF/PNG/JPG"| S3["Amazon S3 (Amplify Storage)"]
    Hosting <-->|"GraphQL + Subscriptions en vivo"| AppSync["AWS AppSync (Amplify Data)"]

    S3 -->|"Object Created"| EB["Amazon EventBridge (Regla S3 -> Lambda)"]
    EB --> ProcLambda["AWS Lambda: process-document"]

    ProcLambda -->|"1. Hash SHA-256 y estados"| AppSync
    ProcLambda -->|"2. AnalyzeExpense / OCR"| Textract["Amazon Textract"]
    ProcLambda -->|"3. Model Routing Nova Lite / Pro"| Bedrock["Amazon Bedrock (Converse API)"]
    ProcLambda -->|"4. Alerta Riesgo Alto / Duplicado"| SNS["Amazon SNS (Alertas Email)"]

    AppSync --> DDB["Amazon DynamoDB (Documents, Findings, AuditEvent, Copilot, Telemetry)"]
    AppSync --> CopilotLambda["AWS Lambda: copilot-chat"]
    AppSync --> ApprovalLambda["AWS Lambda: approval-action (Solo FINANCE_APPROVER)"]

    CopilotLambda -->|"Consulta grounding"| DDB
    CopilotLambda -->|"Converse con citas"| Bedrock
    ApprovalLambda -->|"Decisión + AuditEvent"| DDB
    ApprovalLambda -->|"Notificación aprobación/rechazo"| SNS

    ProcLambda -.-> CW["Amazon CloudWatch (Logs JSON + Métricas)"]
    CopilotLambda -.-> CW
    ApprovalLambda -.-> CW
```

### Topología de 5 Stacks CDK sin Dependencias Circulares
Para evitar ciclos CloudFormation entre `storage` y `data` al combinar triggers de S3 con autorización IAM sobre AppSync, la infraestructura en [`amplify/backend.ts`](amplify/backend.ts) respeta un **DAG unidireccional**:
1. `auth` (Cognito + trigger `post-confirmation`) y `docops-alerts` (Topic SNS `DocOpsAlertsTopic`)
2. `storage` (Bucket S3 `docopsDocuments` con `eventBridgeEnabled: true`, sin `triggers` acoplados)
3. `data` (API AppSync, 5 tablas DynamoDB + GSIs y 3 Lambdas Node.js 22 con políticas IAM de mínimo privilegio)
4. `docops-events` (Regla EventBridge `DocOpsS3UploadRule` filtrando `documents/` → `process-document`)

### Tabla de los 11 Servicios AWS Integrados

| # | Servicio AWS | Implementación exacta en DocOps Copilot | Valor arquitectónico y de negocio |
| :-: | :--- | :--- | :--- |
| **1** | **AWS Amplify Hosting + Gen 2** | CI/CD en [`amplify.yml`](amplify.yml) (`npx ampx pipeline-deploy` + `npm run test` + `vite build`) e IaC unificado en [`amplify/`](amplify) | Despliegue reproducible full-stack en `us-east-1` y hosting HTTPS global. |
| **2** | **Amazon Cognito** | User Pool por email, grupos `OPERATOR` y `FINANCE_APPROVER`, y Lambda trigger [`post-confirmation`](amplify/auth/post-confirmation/handler.ts) | Identidad segura y asignación automática del rol base al confirmar cuenta. |
| **3** | **Amazon S3** | Bucket `docopsDocuments` con reglas RBAC disjuntas sobre `documents/{id}/{file}` y URLs firmadas para preview | Almacenamiento cifrado con emisión directa de eventos hacia EventBridge. |
| **4** | **Amazon EventBridge** | Stack `docops-events` con regla `Object Created` (`prefix: 'documents/'`) hacia `process-document` | Desacoplamiento total entre carga S3 y pipeline IA sin ciclos CloudFormation. |
| **5** | **AWS Lambda** | 5 funciones Node.js 22: `post-confirmation`, `process-document`, `copilot-chat`, `approval-action` y `reset-workspace` | Ejecución serverless *scale-to-zero* con módulos de dominio puro testeables. |
| **6** | **Amazon Textract** | `AnalyzeExpenseCommand` para facturas y `DetectDocumentTextCommand` para contratos | Extracción OCR exacta de montos, impuestos y líneas sin alucinaciones del LLM. |
| **7** | **Amazon Bedrock** | `ConverseCommand` con *Model Routing*: `us.amazon.nova-lite-v1:0` + `us.amazon.nova-pro-v1:0` + fallback PDF multipágina | Optimización costo/latencia, auditoría de cláusulas y Copiloto IA con citas. |
| **8** | **AWS AppSync** | API GraphQL con autorización dual Cognito User Pools + IAM (`getAppSyncClient()`) y `observeQuery()` | Suscripciones WebSocket en tiempo real y bloqueo RBAC real en `decideDocumentApproval`. |
| **9** | **Amazon DynamoDB** | 5 tablas con GSIs `listDocumentsByFileHash` (dedup O(1)), `listDocumentsByVendorNormalized` y `listCopilotMessagesBySession` | Deduplicación instantánea, cruce Contrato vs. Factura y bitácora persistente. |
| **10** | **Amazon SNS** | Stack `docops-alerts` con topic `DocOpsAlertsTopic` y suscripción Email para sobrecobros, duplicados y aprobaciones | Notificación ejecutiva inmediata ante riesgos críticos y decisiones financieras. |
| **11** | **Amazon CloudWatch** | Logs JSON estructurados (retención 14 días) con `documentId`, `stage`, `latencyMs`, `modelId` y `messageId` | Trazabilidad técnica por etapa del pipeline y auditoría operativa FinOps. |

---

## 4. Capturas Reales de Producción (`us-east-1`)

### 4.1 Autenticación Cognito RBAC y Bandeja en Vivo
| Acceso Rápido Cognito RBAC | Bandeja en Vivo (`Escenario Demo 3/3`) |
| :---: | :---: |
| ![Login Cognito RBAC](docs/screenshots/01-login-cognito-rbac.png) | ![Bandeja en vivo tras Escenario Demo](docs/screenshots/02-audit-inbox-live.jpg) |
| *Autenticación real contra Amazon Cognito (`OPERATOR` y `FINANCE_APPROVER`).* | *Contrato `$1,200` (`Alto 75`), Factura `+$350` (`Crítico 90`) y Duplicado `388 ms` (`$0.0000 USD`).* |

### 4.2 Drawer de Evidencia, Segregación RBAC y Cruce Contractual
| Duplicado SHA-256 + Bloqueo `OPERATOR` | Sobrecobro `+$350.00 USD` + Rechazo `FINANCE_APPROVER` |
| :---: | :---: |
| ![Drawer Duplicado con bloqueo RBAC para Operador](docs/screenshots/03-drawer-duplicate-rbac-lock.jpg) | ![Drawer Sobrecobro rechazado por Director de Finanzas](docs/screenshots/04-drawer-overcharge-rejected.jpg) |
| *Interceptado antes de Textract/Bedrock (`$0.0000 USD`); aprobación bloqueada para `OPERATOR`.* | *Comparativa `Facturado $1,550 vs Tope $1,200` (`+29.17%`) y decisión RBAC persistida.* |

### 4.3 Copiloto IA Grounded, Telemetría AWS (11 Servicios) y Alerta SNS Real
| Copiloto IA (`Amazon Nova Pro` + 3 Citas) | Telemetría AWS y FinOps (`Recharts`) | Alerta Ejecutiva en Amazon SNS |
| :---: | :---: | :---: |
| ![Copiloto Nova Pro con fuentes documentales clicables](docs/screenshots/05-copilot-nova-pro-citations.jpg) | ![Telemetría FinOps y arquitectura de 11 servicios AWS](docs/screenshots/06-telemetry-aws-11-services.jpg) | ![Correo real de alerta enviado por Amazon SNS](docs/screenshots/07-sns-email-alert.jpg) |
| *Resumen grounded (`4.96 s`, `3,097` tokens) con 3 chips clicables hacia el Drawer.* | *Distribución `Nova Lite / Nova Pro / Caché SHA-256`, latencias, costos y 11 servicios activos.* | *Notificación real entregada al aprobar/rechazar o detectar riesgo crítico/duplicado.* |

---

## 5. Instalación Local y Despliegue Reproducible (`npm`)

### Prerrequisitos
- **Node.js `>= 22.12.0`** y **`npm >= 10.0.0`** (gestor único del proyecto con [`package-lock.json`](package-lock.json) versionado y `overrides` para `@aws-amplify/codegen-ui-react` en React 19).
- **AWS CLI v2** con perfil configurado en **`us-east-1`** (por ejemplo `docops-dev`), `CDKToolkit` inicializado, acceso activo a **Amazon Textract** y a **Amazon Bedrock** (`us.amazon.nova-lite-v1:0` y `us.amazon.nova-pro-v1:0`).
- Revisa [`docs/AWS_SETUP.md`](docs/AWS_SETUP.md) para el detalle paso a paso de la cuenta AWS.

### Levantar entorno sandbox real en Windows PowerShell 5.1

1. **Clonar e instalar dependencias con `npm ci`:**
   ```powershell
   git clone https://github.com/Darknessdlx/docops-copilot.git
   cd docops-copilot
   npm ci
   ```

2. **Configurar variables locales (sin commitear secretos):**
   ```powershell
   Copy-Item .env.example .env.local
   notepad .env.local
   ```
   Completa en `.env.local` (ignorado en Git) tus correos/contraseñas de prueba para `VITE_DEMO_OPERATOR_*`, `VITE_DEMO_FINANCE_*` y opcionalmente `ALERT_EMAIL` para suscribirte al topic SNS.

3. **Desplegar tu sandbox real en AWS (`us-east-1`):**
   ```powershell
   $env:ALERT_EMAIL = "tu-correo@ejemplo.com"
   npx ampx sandbox --profile docops-dev
   ```
   Espera a que genere `amplify_outputs.json` en la raíz y muestre `[Sandbox] Watching for file changes...`. Si definiste `ALERT_EMAIL`, confirma el correo de **AWS Notifications**.

4. **Sembrar las cuentas demo RBAC en Cognito:**
   - **Contra sandbox local (lee `amplify_outputs.json`):**
     ```powershell
     $env:AWS_PROFILE = "docops-dev"
     $env:AWS_REGION = "us-east-1"
     npm run seed:demo-users
     ```
   - **Contra producción (sin tocar `amplify_outputs.json` del sandbox):**
     ```powershell
     node scripts/seed-demo-users.mjs --user-pool-id "us-east-1_<PROD_POOL_ID>" --region us-east-1 --profile docops-dev
     ```

5. **Iniciar frontend en desarrollo:**
   ```powershell
   npm run dev
   ```

### Pruebas Unitarias Puras y Compilación Estricta
El repositorio **no utiliza mocks de AWS SDK (`0` `vi.mock`)**: Vitest prueba únicamente módulos puros de dominio y UI, mientras la integración se valida contra AWS real.

```powershell
npm run test
npm run build
```
- `npm run test`: ejecuta **`23/23` suites (`231/231` pruebas en verde)** cubriendo SHA-256, normalización de proveedores, cálculo FinOps, parseo defensivo Bedrock, cruce Contrato vs. Factura, helpers de las Lambdas (incluyendo `reset-workspace`), validación del script de siembra, creador interactivo PNG y lógica pura de UI/telemetría.
- `npm run build`: ejecuta `typecheck:app`, `typecheck:backend`, `typecheck:tests` (TypeScript estricto `strict: true`, cero `any` y cero supresiones) y `vite build` hacia `dist/`.

### Despliegue Productivo en AWS Amplify Hosting Gen 2
El archivo [`amplify.yml`](amplify.yml) automatiza el pipeline completo en `us-east-1`:
- Instala y activa **Node 22** mediante `nvm`.
- Instala dependencias reproducibles con `npm ci --cache .npm --prefer-offline`.
- Despliega los 5 stacks CDK y genera `amplify_outputs.json` con `npx ampx pipeline-deploy --branch $AWS_BRANCH --app-id $AWS_APP_ID`.
- Ejecuta la compuerta `npm run test` y compila el frontend con `npm run build` publicando `dist/`.
- Consulta la sección **Durante el Bloque 4** de [`docs/AWS_SETUP.md`](docs/AWS_SETUP.md#L177-L249) para la configuración exacta del IAM Service Role (`AmplifyBackendDeployFullAccess`) y variables de entorno en consola.

---

## 6. Estructura del Repositorio y Documentación

```text
docops-copilot/
├── amplify.yml                              # CI/CD oficial Amplify Gen 2 (Node 22 + npm ci + pipeline-deploy + test + build)
├── package.json / package-lock.json         # Dependencias bloqueadas en npm + overrides React 19
├── amplify/
│   ├── backend.ts                           # Ensamblaje CDK sin ciclos (auth, docops-alerts, storage, data, docops-events)
│   ├── auth/                                # Cognito User Pool, grupos RBAC y trigger post-confirmation
│   ├── storage/                             # Bucket S3 docopsDocuments con políticas disjuntas
│   ├── data/                                # Esquema AppSync + DynamoDB GSIs + custom mutations askCopilot / decideDocumentApproval / resetDemoWorkspace
│   └── functions/
│       ├── shared/                          # Lógica pura compartida (hash, vendor, crossCheck, bedrockParser, costCalculator, appsyncClient)
│       ├── process-document/                # Pipeline S3 -> SHA-256 -> Dedup -> Textract/PDF -> Bedrock Model Routing -> AppSync + SNS
│       ├── copilot-chat/                    # Copiloto Nova Pro con grounding de cartera y citas verificadas
│       ├── approval-action/                 # Validación RBAC en servidor FINANCE_APPROVER + AuditEvent + SNS
│       └── reset-workspace/                 # Limpieza real AppSync/DynamoDB + S3 documents/* para reiniciar demos desde cero
├── src/
│   ├── contexts/AuthContext.tsx             # Sesión real Cognito + extracción de grupos RBAC
│   ├── hooks/                               # Suscripción única observeQuery, cola S3, Kit Demo, detalle y sesión de Copiloto
│   ├── lib/                                 # Formateadores FinOps, métricas KPI, etapas de pipeline, creador PNG, reset y telemetría
│   └── components/                          # LoginView, WorkspaceShell, KpiStrip, DemoKitBanner, UploadModal, ResetWorkspaceModal, PipelineTable, Drawer, Copilot, Telemetry
├── public/demo-docs/                        # 3 documentos PNG reales de alta resolución para prueba en 1 clic
├── scripts/
│   ├── generate-demo-docs.mjs               # Generador PNG puro en Node.js sin binarios nativos
│   ├── reset-workspace.mjs                  # Limpieza CLI por entorno (sandbox/prod/all) vía CloudFormation + DynamoDB + S3
│   ├── seed-demo-users.mjs                  # Siembra idempotente Cognito (sandbox o --user-pool-id de producción)
│   └── seedDemoUsersConfig.mjs              # Módulo puro de parseo CLI/env y precedencia de destino
├── tests/unit/                              # 23 suites Vitest (231 pruebas puras sin mocks de AWS)
└── docs/
    ├── ARCHITECTURE.md                      # Especificación técnica, DAG CDK, esquema AppSync y tarifas FinOps
    ├── AWS_SETUP.md                         # Guía paso a paso AWS CLI, IAM Service Role y variables de entorno
    ├── PLAN.md                              # Plan maestro en 4 bloques completado
    ├── PROGRESS.md                          # Bitácora técnica de sesiones, métricas reales y ADRs
    ├── video-demo-script.md                 # Guion cronometrado de 3:00 minutos para el video demo
    └── screenshots/                         # 7 capturas reales de la aplicación en producción
```

---

## Licencia y Uso
Proyecto desarrollado para el **Hackathon AWS + Código Facilito** (Vertical *Copilotos Inteligentes*). Uso educativo y demostrativo.
