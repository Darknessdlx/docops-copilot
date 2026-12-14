# Arquitectura Técnica — DocOps Copilot (`us-east-1`)

**DocOps Copilot** es una plataforma serverless orientada a eventos sobre **AWS Amplify Gen 2** para auditoría financiera y contractual inteligente de PyMEs. Combina extracción OCR determinística (**Amazon Textract**), deduplicación por hash (**Amazon DynamoDB**), razonamiento e inteligencia documental (**Amazon Bedrock**), colaboración en tiempo real (**AWS AppSync**), control de acceso por roles (**Amazon Cognito**), alertas ejecutivas (**Amazon SNS**) y observabilidad (**Amazon CloudWatch**).

---

## 1. Mapa de Servicios AWS y Mapeo a la Rúbrica

| # | Servicio AWS | Rol exacto en la arquitectura | Criterio que impulsa |
| :-: | :--- | :--- | :--- |
| 1 | **AWS Amplify Hosting + Gen 2** | Hosting HTTPS continuo del frontend Vite + definición IaC en TypeScript/CDK de todo el backend. | Uso AWS (35%), Entregables (15%), Mantenimiento |
| 2 | **Amazon Cognito** | User Pool con login por email, grupos RBAC (`OPERATOR`, `FINANCE_APPROVER`) y trigger `post-confirmation`. | Uso AWS (35%), Impacto (25%) |
| 3 | **Amazon S3** | Almacenamiento cifrado de facturas/contratos (`documents/{documentId}/{fileName}`) con emisión de eventos a EventBridge y URLs firmadas para preview. | Uso AWS (35%), Escalabilidad |
| 4 | **Amazon EventBridge** | Bus de eventos que escucha `Object Created` en el bucket S3 y dispara asíncronamente `process-document` sin ciclos CloudFormation. | Uso AWS (35%), Innovación (desacoplamiento) |
| 5 | **AWS Lambda** | 5 funciones Node.js/TypeScript: `post-confirmation`, `process-document`, `copilot-chat`, `approval-action` y `reset-workspace`. | Uso AWS (35%), Scale-to-zero |
| 6 | **Amazon Textract** | `AnalyzeExpense` para facturas (campos, montos, impuestos, partidas) y `DetectDocumentText` para contratos. | Uso AWS (35%), Innovación (cero alucinaciones aritméticas) |
| 7 | **Amazon Bedrock** | `ConverseCommand` con *Model Routing*: **Amazon Nova Lite** (`us.amazon.nova-lite-v1:0`) para normalización rápida y **Amazon Nova Pro** (`us.amazon.nova-pro-v1:0`) para auditoría de riesgos, cruce Contrato vs. Factura, fallback PDF multipágina y Copiloto con citas. | Uso AWS (35%), Innovación (25%), Impacto (25%) |
| 8 | **AWS AppSync** | API GraphQL tipada con suscripciones en tiempo real (`observeQuery`) y autorización combinada Cognito Groups + IAM (para Lambdas). | Uso AWS (35%), UX en vivo |
| 9 | **Amazon DynamoDB** | Persistencia NoSQL (`Document`, `AuditFinding`, `AuditEvent`, `CopilotMessage`, `TelemetryMetric`) con GSIs `listDocumentsByFileHash` (dedup O(1)), `listDocumentsByVendorNormalized` (cruce Contrato vs. Factura) y `listCopilotMessagesBySession` (historial de sesión ordenado por `createdAt`). | Uso AWS (35%), Rendimiento / Optimización |
| 10 | **Amazon SNS** | Topic `DocOpsAlertsTopic` para alertas en tiempo real por correo electrónico ante sobrecobros, duplicados, riesgos críticos y decisiones de aprobación. | Uso AWS (35%), Impacto empresarial |
| 11 | **Amazon CloudWatch** | Logs JSON estructurados y trazabilidad de latencia, tokens y errores por etapa del pipeline. | Uso AWS (35%), Mantenimiento / FinOps |

---

## 2. Diagramas de Arquitectura y Flujo

### 2.1 Arquitectura General

```mermaid
flowchart LR
    User["Usuario Web (Operador / Finanzas)"] --> Hosting["AWS Amplify Hosting (React + Vite + Tailwind Dark)"]
    Hosting --> Auth["Amazon Cognito (User Pool + Grupos RBAC)"]
    Hosting -->|"uploadData PDF/PNG"| S3["Amazon S3 (Amplify Storage)"]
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

    ProcLambda -.-> CW["Amazon CloudWatch (Logs + Métricas)"]
    CopilotLambda -.-> CW
    ApprovalLambda -.-> CW
```

### 2.2 Secuencia Asíncrona del Pipeline Documental

```mermaid
sequenceDiagram
    autonumber
    participant UI as Frontend (Amplify Hosting)
    participant S3 as Amazon S3
    participant EB as Amazon EventBridge
    participant L as Lambda process-document
    participant TX as Amazon Textract
    participant BR as Amazon Bedrock
    participant AS as AWS AppSync + DynamoDB
    participant SNS as Amazon SNS

    UI->>AS: createDocument(id, status="UPLOADED", documentType, s3Key)
    UI->>S3: uploadData("documents/{documentId}/{fileName}")
    S3-->>EB: Object Created (bucket, key)
    EB->>L: Invoca process-document
    L->>S3: GetObject + cálculo SHA-256
    L->>AS: Query Document listDocumentsByFileHash (estado="HASH_CHECKING")
    alt Hash ya existente en DynamoDB
        L->>AS: updateDocument(status="FLAGGED_DUPLICATE", cacheHit=true, estimatedAiCostUsd=0)
        L->>AS: createAuditFinding(DUPLICATE_INVOICE) + createTelemetryMetric(CACHE_DEDUP)
        L->>SNS: Publica alerta "Posible Pago Duplicado" (0 llamadas Textract/Bedrock)
        AS-->>UI: Subscription actualiza fila y KPIs en vivo
    else Documento nuevo
        L->>AS: updateDocument(status="EXTRACTING_OCR")
        AS-->>UI: Stepper en vivo: Extrayendo OCR (Textract)
        L->>TX: AnalyzeExpense (INVOICE) o DetectDocumentText (CONTRACT)
        Note over L,TX: Si Textract lanza UnsupportedDocumentException (PDF multipágina), fallback a Bedrock Converse PDF
        L->>AS: updateDocument(status="AUDITING_AI")
        AS-->>UI: Stepper en vivo: Auditoría IA (Bedrock)
        L->>BR: Nova Lite (normalización) + Nova Pro (riesgos + cruce vs. contrato del mismo vendorNormalized)
        L->>AS: updateDocument(PENDING_APPROVAL) + AuditFindings + AuditEvent + TelemetryMetric
        opt riskLevel HIGH/CRITICAL o CONTRACT_OVERCHARGE
            L->>SNS: Publica alerta ejecutiva de riesgo/sobrecobro
        end
        AS-->>UI: Subscription muestra hallazgos, sobrecobro y controles RBAC
    end
```

---

## 3. Topología de Stacks CDK (DAG sin Dependencias Circulares)

En Amplify Gen 2, usar `triggers: { onUpload }` en `defineStorage` al mismo tiempo que la función está vinculada a `defineData` mediante `allow.resource(...)` produce ciclos entre stacks de CloudFormation (`storage` ↔ `data`). Para garantizar despliegues limpios en `ampx sandbox` y Amplify Hosting, la infraestructura respeta este DAG unidireccional:

```text
[Stack: auth] ──────────────────────────┐
                                        ├──► [Stack: storage (S3 + EventBridge)] ──┐
[Stack: docops-alerts (SNS)] ───────────┼──────────────────────────────────────────┼──► [Stack: data (AppSync + DDB + Lambdas)] ──┐
                                        └──────────────────────────────────────────┘                                             │
                                                                                                                                 ▼
                                                                                                      [Stack: docops-events (EventBridge Rule S3 -> process-document)]
```

| Stack CDK | Recursos que contiene | Depende de |
| :--- | :--- | :--- |
| `auth` | Cognito User Pool, App Client, Grupos `OPERATOR` y `FINANCE_APPROVER`, Lambda `post-confirmation` (`resourceGroupName: 'auth'`) | Ninguno |
| `docops-alerts` | SNS Topic `DocOpsAlertsTopic` + suscripción email opcional (`ALERT_EMAIL`) | Ninguno |
| `storage` | Bucket S3 `docopsDocuments` con `eventBridgeConfiguration: { eventBridgeEnabled: true }` | `auth` |
| `data` | AppSync GraphQL API, Tablas DynamoDB y GSIs, Lambdas `process-document`, `copilot-chat`, `approval-action` (`resourceGroupName: 'data'`) | `auth`, `storage`, `docops-alerts` |
| `docops-events` | `aws_events.Rule` escuchando `aws.s3` / `Object Created` del bucket `storage` con prefijo `documents/` → Target `process-document` | `storage`, `data` |

> **Nota de empaquetado `npm` + Amplify Gen 2 / React 19:** El repositorio utiliza `npm` nativo (requerido por `@aws-amplify/cli-core` en Windows) con `package-lock.json` versionado en Git y `overrides` acotado en `package.json` para `@aws-amplify/codegen-ui-react` (`react: "$react"`, `react-dom: "$react-dom"`). Esto garantiza compatibilidad determinística de `aws-cdk-lib`, `npx ampx sandbox` y el bundler de Lambdas en Windows nativo y en AWS Amplify Hosting (`npm ci` + `npx ampx pipeline-deploy`).

---

## 4. Especificación de Módulos Amplify Gen 2 (`amplify/`)

### 4.1 Auth (`amplify/auth/resource.ts` y `post-confirmation`)

```typescript
// amplify/auth/resource.ts
import { defineAuth } from '@aws-amplify/backend';
import { postConfirmation } from './post-confirmation/resource';

export const auth = defineAuth({
  loginWith: {
    email: true,
  },
  groups: ['OPERATOR', 'FINANCE_APPROVER'],
  triggers: {
    postConfirmation,
  },
  access: (allow) => [
    allow.resource(postConfirmation).to(['addUserToGroup', 'listGroupsForUser']),
  ],
});
```

#### Matriz RBAC por Grupo Cognito

| Capacidad | `OPERATOR` | `FINANCE_APPROVER` | Mecanismo de refuerzo |
| :--- | :---: | :---: | :--- |
| Subir documentos a S3 (`documents/*`) | Sí | Sí | Amplify Storage IAM Policy + Cognito Group |
| Crear / leer documentos y hallazgos | Sí | Sí | AppSync `@auth` (`allow.groups`) |
| Consultar `askCopilot` | Sí | Sí | AppSync `@auth` (`allow.groups`) |
| Ejecutar `decideDocumentApproval` | **No** | **Sí** | AppSync `@auth` (`allow.group('FINANCE_APPROVER')`) |
| Eliminar documentos | **No** | **Sí** | AppSync `@auth` (`allow.group('FINANCE_APPROVER')`) |

- **Trigger `post-confirmation`:** ubicado en `amplify/auth/post-confirmation/` (`resource.ts` con `runtime: 22`, `timeoutSeconds: 15`, `memoryMB: 256`, `resourceGroupName: 'auth'`, logging JSON nivel `info` y retención de `2 weeks`). En `handler.ts`, valida que `event.triggerSource === 'PostConfirmation_ConfirmSignUp'`, consulta los grupos actuales del usuario con `AdminListGroupsForUserCommand` y solo asigna al grupo `OPERATOR` mediante `AdminAddUserToGroupCommand` si aún no pertenece a ningún grupo (emitiendo logs JSON estructurados hacia CloudWatch).
- **Cuentas demo:** se crean fuera del repositorio con `scripts/seed-demo-users.mjs` y se exponen al frontend únicamente mediante variables `VITE_DEMO_*` en `.env.local` / Amplify Hosting.

---

### 4.2 Storage (`amplify/storage/resource.ts`)

```typescript
// amplify/storage/resource.ts
import { defineStorage } from '@aws-amplify/backend';

export const storage = defineStorage({
  name: 'docopsDocuments',
  access: (allow) => ({
    'documents/*': [
      allow.groups(['OPERATOR']).to(['read', 'write']),
      allow.groups(['FINANCE_APPROVER']).to(['read', 'write', 'delete']),
    ],
  }),
});
```

> **Nota sobre reglas disjuntas en Storage:** `StorageAccessBuilder` en `@aws-amplify/backend` no expone `allow.group(...)` y rechaza reglas superpuestas para un mismo grupo en el mismo prefijo; por ello se definen dos reglas disjuntas (`OPERATOR` con `read`/`write` y `FINANCE_APPROVER` con `read`/`write`/`delete`) y se omite `triggers` en `defineStorage` para mantener el DAG libre de ciclos.

- **Convención obligatoria de llave S3:**
  `documents/{documentId}/{sanitizedFileName}`
  - El frontend genera el UUID `documentId` con `crypto.randomUUID()`, crea primero el registro en AppSync (`Document` con `id: documentId`, `status: 'UPLOADED'`, `s3Key`) y **luego** ejecuta `uploadData({ path: s3Key, data: file })`.
  - Cuando EventBridge dispara `process-document`, la Lambda extrae `documentId` del segundo segmento de la llave S3 (`key.split('/')[1]`) y actualiza ese registro exacto en AppSync.

---

### 4.3 Data (`amplify/data/resource.ts`)

```typescript
// amplify/data/resource.ts
import { type ClientSchema, a, defineData } from '@aws-amplify/backend';
import { processDocument } from '../functions/process-document/resource';
import { copilotChat } from '../functions/copilot-chat/resource';
import { approvalAction } from '../functions/approval-action/resource';
import { resetWorkspace } from '../functions/reset-workspace/resource';

const schema = a
  .schema({
    ApprovalDecision: a.enum(['APPROVED', 'REJECTED']),

    CopilotCitation: a.customType({
      documentId: a.id().required(),
      title: a.string().required(),
      excerpt: a.string().required(),
    }),

    CopilotResponse: a.customType({
      answer: a.string().required(),
      citations: a.ref('CopilotCitation').array(),
      modelUsed: a.string().required(),
      latencyMs: a.integer().required(),
      inputTokens: a.integer(),
      outputTokens: a.integer(),
      messageId: a.id(),
    }),

    ApprovalResponse: a.customType({
      documentId: a.id().required(),
      status: a.ref('ApprovalDecision').required(),
      reviewedByEmail: a.string().required(),
      reviewComment: a.string().required(),
      reviewedAt: a.datetime().required(),
      auditEventId: a.id(),
    }),

    ResetWorkspaceResponse: a.customType({
      documentsDeleted: a.integer().required(),
      findingsDeleted: a.integer().required(),
      auditEventsDeleted: a.integer().required(),
      copilotMessagesDeleted: a.integer().required(),
      telemetryMetricsDeleted: a.integer().required(),
      s3ObjectsDeleted: a.integer().required(),
      resetByEmail: a.string().required(),
      resetAt: a.datetime().required(),
    }),

    Document: a
      .model({
        title: a.string().required(),
        fileName: a.string().required(),
        s3Key: a.string().required(),
        mimeType: a.string().required(),
        documentType: a.enum(['INVOICE', 'CONTRACT']),
        status: a.enum([
          'UPLOADED',
          'HASH_CHECKING',
          'EXTRACTING_OCR',
          'AUDITING_AI',
          'PENDING_APPROVAL',
          'APPROVED',
          'REJECTED',
          'FLAGGED_DUPLICATE',
          'FAILED',
        ]),
        fileHash: a.string(),
        cacheHit: a.boolean().default(false),
        duplicateOfDocumentId: a.string(),
        vendorName: a.string(),
        vendorNormalized: a.string(),
        currency: a.string().default('USD'),
        totalAmount: a.float(),
        taxAmount: a.float(),
        invoiceNumber: a.string(),
        issueDate: a.string(),
        dueDate: a.string(),
        renewalDate: a.string(),
        contractMonthlyCap: a.float(),
        riskScore: a.integer(),
        riskLevel: a.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']),
        summary: a.string(),
        extractedJson: a.json(),
        rawTextPreview: a.string(),
        extractionEngine: a.string(),
        modelUsed: a.string(),
        processingMs: a.integer(),
        estimatedAiCostUsd: a.float(),
        uploadedByEmail: a.string(),
        reviewedByEmail: a.string(),
        reviewComment: a.string(),
        reviewedAt: a.datetime(),
        findings: a.hasMany('AuditFinding', 'documentId'),
        auditEvents: a.hasMany('AuditEvent', 'documentId'),
      })
      .secondaryIndexes((index) => [
        index('fileHash').queryField('listDocumentsByFileHash'),
        index('vendorNormalized').queryField('listDocumentsByVendorNormalized'),
      ])
      .authorization((allow) => [
        allow.group('OPERATOR').to(['create', 'read', 'update']),
        allow.group('FINANCE_APPROVER').to(['create', 'read', 'update', 'delete']),
      ]),

    AuditFinding: a
      .model({
        documentId: a.id().required(),
        document: a.belongsTo('Document', 'documentId'),
        category: a.enum([
          'DUPLICATE_INVOICE',
          'CONTRACT_OVERCHARGE',
          'RISKY_CLAUSE',
          'AUTO_RENEWAL',
          'TAX_MISMATCH',
          'MISSING_DATA',
        ]),
        severity: a.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']),
        title: a.string().required(),
        explanation: a.string().required(),
        evidenceQuote: a.string(),
        estimatedImpactUsd: a.float(),
        relatedContractId: a.string(),
        recommendedAction: a.string(),
      })
      .authorization((allow) => [
        allow.groups(['OPERATOR', 'FINANCE_APPROVER']).to(['read']),
      ]),

    AuditEvent: a
      .model({
        documentId: a.id().required(),
        document: a.belongsTo('Document', 'documentId'),
        actorEmail: a.string().required(),
        actorRole: a.string().required(),
        action: a.string().required(),
        details: a.string(),
      })
      .authorization((allow) => [
        allow.groups(['OPERATOR', 'FINANCE_APPROVER']).to(['read']),
      ]),

    CopilotMessage: a
      .model({
        sessionId: a.string().required(),
        role: a.enum(['USER', 'ASSISTANT']),
        content: a.string().required(),
        citationsJson: a.json(),
        modelUsed: a.string(),
        latencyMs: a.integer(),
        tokensUsed: a.integer(),
        createdAt: a.datetime(),
      })
      .secondaryIndexes((index) => [
        index('sessionId')
          .sortKeys(['createdAt'])
          .queryField('listCopilotMessagesBySession'),
      ])
      .authorization((allow) => [
        allow.owner(),
        allow.groups(['OPERATOR', 'FINANCE_APPROVER']).to(['create', 'read']),
      ]),

    TelemetryMetric: a
      .model({
        operation: a.string().required(),
        modelId: a.string().required(),
        latencyMs: a.integer().required(),
        inputTokens: a.integer().default(0),
        outputTokens: a.integer().default(0),
        estimatedCostUsd: a.float().default(0),
        cacheSavedUsd: a.float().default(0),
      })
      .authorization((allow) => [
        allow.groups(['OPERATOR', 'FINANCE_APPROVER']).to(['read']),
      ]),

    askCopilot: a
      .mutation()
      .arguments({
        sessionId: a.string().required(),
        question: a.string().required(),
        focusDocumentId: a.string(),
      })
      .returns(a.ref('CopilotResponse'))
      .authorization((allow) => [allow.groups(['OPERATOR', 'FINANCE_APPROVER'])])
      .handler(a.handler.function(copilotChat)),

    decideDocumentApproval: a
      .mutation()
      .arguments({
        documentId: a.id().required(),
        decision: a.ref('ApprovalDecision').required(),
        comment: a.string().required(),
      })
      .returns(a.ref('ApprovalResponse'))
      .authorization((allow) => [allow.group('FINANCE_APPROVER')])
      .handler(a.handler.function(approvalAction)),

    resetDemoWorkspace: a
      .mutation()
      .returns(a.ref('ResetWorkspaceResponse'))
      .authorization((allow) => [allow.groups(['OPERATOR', 'FINANCE_APPROVER'])])
      .handler(a.handler.function(resetWorkspace)),
  })
  .authorization((allow) => [
    allow.resource(processDocument),
    allow.resource(copilotChat),
    allow.resource(approvalAction),
    allow.resource(resetWorkspace),
  ]);

export type Schema = ClientSchema<typeof schema>;

export const data = defineData({
  schema,
  authorizationModes: {
    defaultAuthorizationMode: 'userPool',
  },
});
```

> **Nota de tiempo real:** Todas las Lambdas (`process-document`, `copilot-chat`, `approval-action`) se conectan a AppSync mediante `generateClient<Schema>()` configurado con credenciales IAM (`@aws-amplify/backend/function/runtime` + `getAmplifyDataClientConfig(env)`). De esta forma, cada mutación emitida desde Lambda dispara automáticamente las suscripciones WebSocket `observeQuery()` en el navegador.

---

### 4.4 Especificación de las 5 AWS Lambdas

| Función | Ubicación | `resourceGroupName` | Runtime / Logs | Timeout / Memoria | Responsabilidad principal |
| :--- | :--- | :---: | :---: | :---: | :--- |
| `post-confirmation` | `amplify/auth/post-confirmation/` | `'auth'` | Node 22 · JSON (`info`, `2 weeks`) | `15 s` / `256 MB` | Valida `PostConfirmation_ConfirmSignUp`, consulta grupos existentes (`AdminListGroupsForUserCommand`) y agrega nuevos usuarios al grupo `OPERATOR`. |
| `process-document` | `amplify/functions/process-document/` | `'data'` | Node 22 · JSON (`info`, `2 weeks`) | `120 s` / `512 MB` | Pipeline completo: S3 → SHA-256 → Dedup → Textract / Fallback PDF → Bedrock Model Routing + Cruce Contrato vs. Factura → AppSync + SNS + CloudWatch. |
| `copilot-chat` | `amplify/functions/copilot-chat/` | `'data'` | Node 22 · JSON (`info`, `2 weeks`) | `60 s` / `512 MB` | Recupera documentos/contratos/hallazgos de AppSync/DDB, ejecuta `ConverseCommand` en Bedrock Nova Pro con grounding y citas clicables, guarda `CopilotMessage` y `TelemetryMetric`. |
| `approval-action` | `amplify/functions/approval-action/` | `'data'` | Node 22 · JSON (`info`, `2 weeks`) | `30 s` / `256 MB` | Verifica `FINANCE_APPROVER`, actualiza `Document`, registra `AuditEvent` inmutable y notifica vía SNS. |
| `reset-workspace` | `amplify/functions/reset-workspace/` | `'data'` | Node 22 · JSON (`info`, `2 weeks`) | `60 s` / `256 MB` | Autoriza `OPERATOR` o `FINANCE_APPROVER`, limpia los 5 modelos vía AppSync IAM y elimina objetos bajo `documents/*` en S3 sin tocar Cognito ni SNS. |

- **Configuración transversal (`Node 22` + CloudWatch JSON):** Todas las 4 funciones ejecutan sobre `runtime: 22` con `logging: { format: 'json', level: 'info', retention: '2 weeks' }` en sus respectivos `resource.ts`.
- **Capa compartida (`amplify/functions/shared/`):** Módulos puros y utilidades de infraestructura compartidos por las Lambdas bajo `amplify/functions/` (probados de forma aislada en `tests/unit/` sin mocks del SDK de AWS):
  - `runtimeConfig.ts`: centraliza constantes por defecto (`DEFAULT_AWS_REGION = 'us-east-1'`, `DEFAULT_BEDROCK_FAST_MODEL_ID = 'us.amazon.nova-lite-v1:0'`, `DEFAULT_BEDROCK_REASONING_MODEL_ID = 'us.amazon.nova-pro-v1:0'`), `resolveBedrockModels()` y el emisor JSON estructurado `logStructured()` (`post-confirmation` mantiene un helper local homónimo para que `amplify/auth/` sea autocontenido).
  - `hashUtils.ts`: cálculo determinístico SHA-256 (`computeSha256Hex()`), decodificación segura de llaves S3 (`decodeS3ObjectKey()`) y parseo validado `documents/{documentId}/{fileName}` con bloqueo de path traversal (`parseDocumentS3Key()`).
  - `vendorNormalizer.ts`: normalización canónica de proveedores (`normalizeVendorName()`) eliminando acentos, puntuación y sufijos societarios LATAM/US/EU con protección contra vaciado, más comparación `areVendorsEquivalent()`.
  - `costCalculator.ts`: tarifas FinOps (`NOVA_LITE_PRICING`, `NOVA_PRO_PRICING`, `TEXTRACT_COST_PER_PAGE_USD`, `CACHE_SAVED_USD_BY_DOCUMENT_TYPE`, `DEFAULT_CACHE_SAVED_USD`), cálculo de costos Bedrock/Textract (`calculateBedrockCallCostUsd()`, `calculateTextractCostUsd()`, `calculateEstimatedAiCostUsd()`) y ahorro por deduplicación (`calculateCacheSavedUsd()`).
  - `bedrockParser.ts`: extracción tolerante de JSON (`extractJsonPayload()`), acotamiento de puntajes/niveles/categorías (`clampRiskScore()`, `riskLevelFromScore()`, `sanitizeRiskLevel()`, `sanitizeFindingCategory()`), normalización numérica/monetaria (`parseOptionalFiniteNumber()`, `normalizeCurrencyCode()`) y parseo defensivo (`parseFastNormalizationResponse()`, `parseAuditResponse()`, `parseCopilotResponse()`).
  - `crossCheck.ts`: selección prioritaria de contrato (`selectApplicableContract()`), validación determinista fiscal y de sobrecobros (`crossCheckInvoiceAgainstContracts()`) y fusión sin duplicados con hallazgos LLM (`mergeAuditFindings()`).
  - `appsyncClient.ts`: conversión `toScreamingSnakeCase()`, validación de variables IAM (`resolveAmplifyDataClientEnv()` sin importar `$amplify/env/*`), fábrica singleton sobre `process.env` (`getAppSyncClient()` con `import type { Schema }` y credenciales vivas) y `resetAppSyncClientCache()`.
- **Módulo de helpers puros de `process-document` (`amplify/functions/process-document/pipelineHelpers.ts`):** Concentra la lógica pura y determinista del pipeline documental (probada de forma aislada en `tests/unit/processDocumentHelpers.test.ts` sin mocks del SDK de AWS):
  - Bootstrap y validación de formato (`inferDocumentBootstrapMetadata()`, `isPdfDocument()`, `isUnsupportedDocumentError()`, `sanitizeBedrockDocumentName()`, `truncateText()`, `formatPipelineError()`).
  - Deduplicación segura (`selectOriginalDuplicate()`, excluyendo estrictamente `item.id === currentDocumentId` y `status === 'FAILED'`, priorizando registros originales ordenados por `createdAt`).
  - Extracción OCR (`extractTextractExpenseData()`, `extractTextractLinesText()`), extracción/uso de tokens Bedrock Converse (`extractConverseText()`, `extractConverseTokenUsage()`, `parseMultimodalPdfExtractionResponse()`) y consolidación de metadatos (`mergeDocumentMetadata()`).
  - Prompts JSON estrictos en español (`buildFastNormalizationPrompt()`, `buildMultimodalPdfExtractionPrompt()`, `buildDeepAuditPrompt()`) y alertas SNS sin emojis (`shouldTriggerRiskAlert()`, `buildDuplicateAlertPayload()`, `buildRiskAlertPayload()` con `Subject <= 100` caracteres).
- **Módulo de helpers puros de `copilot-chat` (`amplify/functions/copilot-chat/copilotHelpers.ts`) y handler real:**
  - Interfaces de proyección ligeras explícitas (`CopilotDocumentRecord`, `CopilotFindingRecord`, `CopilotHistoryRecord`) para evitar errores `TS2589` al consultar AppSync IAM.
  - `orderSessionHistory()`: filtra mensajes con contenido no vacío, convierte el resultado `DESC` del GSI `listCopilotMessagesBySession` a orden cronológico ascendente (`DESC -> ASC`) y acota a los últimos `MAX_SESSION_HISTORY_MESSAGES` (`10`) mensajes.
  - `buildPortfolioContext()`: prioriza `focusDocumentId` (con `rawTextPreview` recortado a `MAX_FOCUS_RAW_TEXT_CHARS = 3000`), deduplica documentos hasta `MAX_PORTFOLIO_DOCUMENTS = 20`, agrupa hallazgos hasta `MAX_PORTFOLIO_FINDINGS = 60` (con consulta de respaldo filtrada por `focusDocumentId` cuando `AuditFinding.list` alcanza el límite o hay paginación) y construye `knownDocuments` exclusivamente con los documentos incluidos.
  - `buildCopilotSystemPrompt()` / `buildCopilotUserPrompt()`: grounding estricto en español prohibiendo inventar cifras o `documentId`, ejecutado con `BedrockRuntimeClient` (`ConverseCommand`, `reasoningModelId`, `AbortSignal.timeout(45_000)`).
  - Parseo y persistencia: `parseCopilotResponse(rawText, portfolio.knownDocuments)` valida y filtra `citations` contra `knownDocuments`, devolviendo siempre `[]` cuando no existen citas válidas; `ensureMonotonicIsoTimestamps()` garantiza `assistantCreatedAt >= userCreatedAt + 1 ms` al persistir `CopilotMessage` (`USER` y `ASSISTANT` con `citationsJson`) y `TelemetryMetric` (`operation: 'COPILOT_CHAT'`, `modelId: reasoningModelId`).
- **Módulo de helpers puros de `approval-action` (`amplify/functions/approval-action/approvalHelpers.ts`) y handler real:**
  - `extractApproverIdentity()`: valida que `event.identity` sea Cognito (`'groups' in identity && 'username' in identity`), exige pertenencia al grupo `FINANCE_APPROVER` y resuelve `email` desde `claims.email` con fallback a `username` (registrando `WARN` `RBAC_DENIED` y lanzando error ante acceso no autorizado).
  - `validateApprovalTransition()`: permite `APPROVED` y `REJECTED` desde `PENDING_APPROVAL` y `FLAGGED_DUPLICATE`; permite únicamente `REJECTED` sobre `FAILED` (bloqueando `APPROVED`); y bloquea estados en procesamiento (`UPLOADED`, `HASH_CHECKING`, `EXTRACTING_OCR`, `AUDITING_AI`) o ya decididos (`APPROVED`, `REJECTED`).
  - `buildApprovalNotificationPayload()` (`MAX_SNS_SUBJECT_CHARS = 100`): construye `Subject` (<= 100 caracteres) y `Message` en español sin emojis; `approval-action/handler.ts` usa la interfaz ligera `ApprovalDocumentRecord` (evitando `TS2589`), exige `documentId`, `decision` y `comment` no vacío, actualiza `Document`, crea `AuditEvent` (`FINANCE_APPROVER`, `DOCUMENT_APPROVED` o `DOCUMENT_REJECTED`) y publica en `DocOpsAlertsTopic` mediante `publishApprovalNotificationSafe()` de forma no fatal (si `ALERT_TOPIC_ARN` falta o SNS falla, registra `WARN` sin revertir la decisión ya persistida).
- **Estado actual (Lote 2C) vs. resto del Bloque 2:** Con los lotes **2A**, **2B** y **2C** quedaron implementados y verificados la capa compartida (`amplify/functions/shared/`), los handlers reales de las 3 Lambdas de datos (`process-document`, `copilot-chat`, `approval-action`), `9` suites puras en `tests/unit/` sin mocks AWS y los scripts operativos (`scripts/generate-demo-docs.mjs` y `scripts/seed-demo-users.mjs`); únicamente resta el **punto 2.7** (sincronización de sandbox y validación integral en AWS real).

#### Detalle del Pipeline en `process-document`
1. **Parseo de evento EventBridge S3 y bootstrap en AppSync:** Lee `event.detail.bucket.name` y decodifica la llave mediante `parseDocumentS3Key()`. Ignora claves fuera de `documents/` o con segmentos inválidos (`IGNORED_S3_KEY`). Consulta `Document.get` en AppSync (con 1 reintento tras `500 ms` si aún no existe y auto-creación mediante `inferDocumentBootstrapMetadata()`), aplicando guarda de idempotencia ante estados terminales (`APPROVED`, `REJECTED`, `FLAGGED_DUPLICATE`).
2. **Lectura de bytes + SHA-256:** Actualiza estado a `HASH_CHECKING`, descarga el archivo desde S3 con `GetObjectCommand` (`transformToByteArray()`) y calcula `sha256Hex` con `computeSha256Hex()` antes de invocar Textract o Bedrock.
3. **Deduplicación antes de OCR/LLM:** Pagina `listDocumentsByFileHash({ fileHash })` y evalúa `selectOriginalDuplicate(items, documentId)` excluyendo `item.id === documentId` y `FAILED`.
   - Si existe coincidencia: actualiza `status: 'FLAGGED_DUPLICATE'`, `cacheHit: true`, `duplicateOfDocumentId`, `riskLevel: 'CRITICAL'`, `riskScore: 95`, `estimatedAiCostUsd: 0`; crea `AuditFinding` (`DUPLICATE_INVOICE`), `AuditEvent` (`DUPLICATE_DETECTED`) y `TelemetryMetric` (`operation: 'CACHE_DEDUP'`, `modelId: 'SHA256_CACHE'`, `estimatedCostUsd: 0`, `cacheSavedUsd` calculado con `calculateCacheSavedUsd(documentType)`: `0.012` USD para `INVOICE` y `0.0035` USD para `CONTRACT`, armonizado con §5.3); publica alerta SNS vía `publishSnsAlertSafe()` y termina.
4. **Extracción OCR (Estado `EXTRACTING_OCR`):**
   - Si `documentType === 'INVOICE'` → `AnalyzeExpenseCommand` de Amazon Textract (extrae `VENDOR_NAME`, `TOTAL`, `TAX`, `INVOICE_RECEIPT_ID`, `INVOICE_RECEIPT_DATE`, líneas de detalle).
   - Si `documentType === 'CONTRACT'` → `DetectDocumentTextCommand` de Amazon Textract (texto completo ordenado por líneas).
   - **Fallback automático:** Si Textract responde `UnsupportedDocumentException` (PDF multipágina en API síncrona), valida cabecera mágica `%PDF-` y tamaño `<= 4,500,000` bytes (`MAX_BEDROCK_PDF_BYTES`), registra `extractionEngine: 'BEDROCK_MULTIMODAL_PDF'`, envía el binario PDF directamente en el bloque `document` (`format: 'pdf'`, nombre sanitizado) de `ConverseCommand` (`AbortSignal.timeout(90_000)`) y registra su propio `TelemetryMetric` (`operation: 'PDF_MULTIMODAL_EXTRACT'`, `modelId: reasoningModelId`, costo exacto de esa llamada).
5. **Model Routing + Auditoría + Cruce Contrato vs. Factura (Estado `AUDITING_AI`):**
   - **Etapa rápida (`BEDROCK_FAST_MODEL_ID` = `us.amazon.nova-lite-v1:0`):** cuando la extracción proviene de Textract con texto no vacío, normaliza el proveedor (`vendorNormalized`), fechas y resumen en español, registrando `TelemetryMetric` (`operation: 'DOCUMENT_NORMALIZE'`, `modelId: fastModelId`, costo exacto de Nova Lite). Ante error en Nova Lite, emite `FAST_NORMALIZATION_DEGRADED` y continúa hacia Nova Pro con los datos reales de Textract + `normalizeVendorName()`.
   - **Consulta de cruce en DynamoDB:** Si es `INVOICE`, pagina `listDocumentsByVendorNormalized({ vendorNormalized })` filtrando contratos (`documentType === 'CONTRACT' && id !== documentId`) para comparar `totalAmount` vs. `contractMonthlyCap`.
   - **Etapa de razonamiento profundo (`BEDROCK_REASONING_MODEL_ID` = `us.amazon.nova-pro-v1:0`):** ejecuta auditoría financiera/contractual sobre el texto OCR + JSON estructurado + contrato vinculado (`AbortSignal.timeout(90_000)`), devolviendo JSON estricto con:
     - `riskScore` (`0..100`) y `riskLevel` (`LOW | MEDIUM | HIGH | CRITICAL`)
     - `summary` en español
     - `contractMonthlyCap` / `renewalDate` (si es contrato)
     - `findings[]`: `{ category, severity, title, explanation, evidenceQuote, estimatedImpactUsd, recommendedAction }`
   - **Validación determinística de respaldo:** además del análisis LLM, el módulo puro `crossCheckInvoiceAgainstContracts()` compara aritméticamente `invoice.totalAmount > contract.contractMonthlyCap` y `mergeAuditFindings()` fusiona ambos resultados sin duplicados, garantizando la emisión del hallazgo `CONTRACT_OVERCHARGE` con el cálculo exacto de diferencia (`totalAmount - contractMonthlyCap`).
6. **Persistencia + SNS + Telemetría sin doble conteo + Catch global:**
   - Guarda `Document` (`status: 'PENDING_APPROVAL'`, `extractedJson: JSON.stringify(...)`, `estimatedAiCostUsd` con el costo acumulado total de todas las etapas), crea todos los `AuditFinding`, inserta `AuditEvent` (`SYSTEM_PIPELINE`, acción `AI_AUDIT_COMPLETED`) e inserta `TelemetryMetric` (`operation: 'DOCUMENT_AUDIT'`, `modelId: reasoningModelId`) registrando únicamente el costo de Nova Pro + Textract (sin doble conteo con `DOCUMENT_NORMALIZE` ni `PDF_MULTIMODAL_EXTRACT`).
   - Si `shouldTriggerRiskAlert()` es verdadero (`HIGH`, `CRITICAL` o `CONTRACT_OVERCHARGE`), publica mensaje formateado en `DocOpsAlertsTopic` vía `publishSnsAlertSafe()`.
   - Ante error irrecuperable, el `catch` global actualiza `Document` a `status: 'FAILED'`, inserta `AuditEvent` (`PIPELINE_FAILED`), emite log estructurado `ERROR` y retorna `void` sin relanzar para evitar bucles de reintentos en EventBridge.

---

## 5. Amazon Bedrock en `us-east-1` y Cálculo FinOps

### 5.1 Modelos y Variables de Entorno

| Variable | Valor por defecto (`us-east-1`) | Uso |
| :--- | :--- | :--- |
| `AWS_REGION` | `us-east-1` | Región de ejecución para Bedrock, Textract, SNS y S3 |
| `BEDROCK_FAST_MODEL_ID` | `us.amazon.nova-lite-v1:0` | Normalización de proveedor, clasificación rápida y resúmenes ligeros |
| `BEDROCK_REASONING_MODEL_ID` | `us.amazon.nova-pro-v1:0` | Auditoría legal/financiera, cruce Contrato vs. Factura, fallback PDF multipágina y Copiloto con citas |
| `ALERT_TOPIC_ARN` | ARN del Topic SNS CDK | Publicación de alertas de riesgo crítico, duplicados y aprobaciones |
| `ALERT_EMAIL` | *(Opcional, en `.env.local` / Amplify)* | Suscriptor automático por correo al desplegar SNS |

### 5.2 Invocación estándar con `ConverseCommand`
- Usar siempre `@aws-sdk/client-bedrock-runtime` (`ConverseCommand`) con `inferenceConfig: { maxTokens: 2048, temperature: 0.1, topP: 0.9 }` para auditorías determinísticas.
- Configurar timeout extendido en `BedrockRuntimeClient` para payloads multimodales PDF.
- Leer siempre `response.usage.inputTokens` y `response.usage.outputTokens` reales de la respuesta de Bedrock para alimentar `TelemetryMetric`.

### 5.3 Tarifas de referencia FinOps (para estimación en panel)
> Nota: Son tarifas referenciales por cada 1,000,000 tokens en `us-east-1` para estimar gasto visible en el panel FinOps (`shared/costCalculator.ts`, parametrizables en código):
- `us.amazon.nova-lite-v1:0`: ~\$0.06 entrada / \$0.24 salida por 1M tokens.
- `us.amazon.nova-pro-v1:0`: ~\$0.80 entrada / \$3.20 salida por 1M tokens.
- Textract referencia estimada por página: ~\$0.01 (`AnalyzeExpense`) / ~\$0.0015 (`DetectDocumentText`).
- Ahorro por caché SHA-256 (`cacheSavedUsd` vía `calculateCacheSavedUsd()`): costo estimado evitado de Textract + Bedrock al interceptar duplicados antes de invocar IA (`0.012` USD para `INVOICE` —y fallback por defecto `DEFAULT_CACHE_SAVED_USD`— y `0.0035` USD para `CONTRACT`).

---

## 6. Políticas IAM Exactas y Ensamblaje CDK (`amplify/backend.ts`)

### 6.1 Permisos de mínimo privilegio por función

1. **`process-document`**
   - **S3:** `s3:GetObject` sobre `${bucket.bucketArn}/documents/*`
   - **Textract:** `textract:AnalyzeExpense`, `textract:DetectDocumentText` sobre `*` (Textract no soporta ARN por recurso en estas acciones síncronas)
   - **Bedrock:** `bedrock:InvokeModel`, `bedrock:InvokeModelWithResponseStream` sobre:
     - `arn:aws:bedrock:*::foundation-model/*`
     - `arn:aws:bedrock:*:*:inference-profile/*`
   - **SNS:** `sns:Publish` sobre `alertsTopic.topicArn`
   - **AppSync:** otorgado automáticamente mediante `allow.resource(processDocument)` en `defineData`.

2. **`copilot-chat`**
   - **Bedrock:** `bedrock:InvokeModel`, `bedrock:InvokeModelWithResponseStream` sobre `foundation-model/*` e `inference-profile/*`.
   - **AppSync:** otorgado automáticamente mediante `allow.resource(copilotChat)`.

3. **`approval-action`**
   - **SNS:** `sns:Publish` sobre `alertsTopic.topicArn`.
   - **AppSync:** otorgado automáticamente mediante `allow.resource(approvalAction)`.

4. **`reset-workspace`**
   - **S3:** `s3:ListBucket` sobre `bucket.bucketArn` (condición `StringLike` en `s3:prefix: ['documents/*']`) y `s3:DeleteObject` sobre `${bucket.bucketArn}/documents/*`.
   - **AppSync:** otorgado automáticamente mediante `allow.resource(resetWorkspace)` para eliminar los registros de los 5 modelos y propagar actualizaciones en tiempo real por suscripciones.

### 6.2 Esqueleto normativo de `amplify/backend.ts`

```typescript
import { defineBackend } from '@aws-amplify/backend';
import { PolicyStatement } from 'aws-cdk-lib/aws-iam';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as subscriptions from 'aws-cdk-lib/aws-sns-subscriptions';
import * as events from 'aws-cdk-lib/aws-events';
import * as targets from 'aws-cdk-lib/aws-events-targets';
import { auth } from './auth/resource';
import { storage } from './storage/resource';
import { data } from './data/resource';
import { processDocument } from './functions/process-document/resource';
import { copilotChat } from './functions/copilot-chat/resource';
import { approvalAction } from './functions/approval-action/resource';
import { resetWorkspace } from './functions/reset-workspace/resource';

const backend = defineBackend({
  auth,
  storage,
  data,
  processDocument,
  copilotChat,
  approvalAction,
  resetWorkspace,
});

// Stack dedicado de alertas SNS para mantener un DAG sin ciclos entre stacks.
const alertsStack = backend.createStack('docops-alerts');
const alertsTopic = new sns.Topic(alertsStack, 'DocOpsAlertsTopic', {
  displayName: 'DocOps Copilot Alertas Financieras y Contractuales',
});

const alertEmail = process.env.ALERT_EMAIL?.trim();
if (alertEmail) {
  alertsTopic.addSubscription(new subscriptions.EmailSubscription(alertEmail));
}

// Habilitar EventBridge en S3 evita triggers directos en defineStorage que causarian ciclos con data.
backend.storage.resources.cfnResources.cfnBucket.notificationConfiguration = {
  eventBridgeConfiguration: {
    eventBridgeEnabled: true,
  },
};

// Incluye foundation-model e inference-profile para soportar perfiles de inferencia cross-region de Nova.
const bedrockPolicy = new PolicyStatement({
  actions: ['bedrock:InvokeModel', 'bedrock:InvokeModelWithResponseStream'],
  resources: [
    'arn:aws:bedrock:*::foundation-model/*',
    'arn:aws:bedrock:*:*:inference-profile/*',
  ],
});

const snsPolicy = new PolicyStatement({
  actions: ['sns:Publish'],
  resources: [alertsTopic.topicArn],
});

const processLambda = backend.processDocument.resources.lambda;
processLambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['s3:GetObject'],
    resources: [`${backend.storage.resources.bucket.bucketArn}/documents/*`],
  })
);
processLambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['textract:AnalyzeExpense', 'textract:DetectDocumentText'],
    resources: ['*'],
  })
);
processLambda.addToRolePolicy(bedrockPolicy);
processLambda.addToRolePolicy(snsPolicy);
backend.processDocument.addEnvironment('ALERT_TOPIC_ARN', alertsTopic.topicArn);

backend.copilotChat.resources.lambda.addToRolePolicy(bedrockPolicy);

backend.approvalAction.resources.lambda.addToRolePolicy(snsPolicy);
backend.approvalAction.addEnvironment('ALERT_TOPIC_ARN', alertsTopic.topicArn);

const resetLambda = backend.resetWorkspace.resources.lambda;
resetLambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['s3:ListBucket'],
    resources: [backend.storage.resources.bucket.bucketArn],
    conditions: {
      StringLike: { 's3:prefix': ['documents/*'] },
    },
  })
);
resetLambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['s3:DeleteObject'],
    resources: [`${backend.storage.resources.bucket.bucketArn}/documents/*`],
  })
);
backend.resetWorkspace.addEnvironment(
  'DOCUMENTS_BUCKET_NAME',
  backend.storage.resources.bucket.bucketName
);

// Stack dedicado para la regla EventBridge S3 -> Lambda (depende de storage y data en un solo sentido).
const eventsStack = backend.createStack('docops-events');
new events.Rule(eventsStack, 'DocOpsS3UploadRule', {
  eventPattern: {
    source: ['aws.s3'],
    detailType: ['Object Created'],
    detail: {
      bucket: {
        name: [backend.storage.resources.bucket.bucketName],
      },
      object: {
        key: [{ prefix: 'documents/' }],
      },
    },
  },
  targets: [new targets.LambdaFunction(processLambda)],
});
```

---

## 7. Arquitectura del Frontend (`src/`)

### Estructura de carpetas objetivo
```text
src/
├── main.tsx                        # Amplify.configure(outputs) + React root
├── App.tsx                         # Router de vistas principales (Auditoría / Copiloto / Telemetría AWS)
├── index.css                       # Tailwind CSS v4 (@import "tailwindcss" + @theme tokens Dark Cloud/FinOps, vía @tailwindcss/vite; sin tailwind.config.js)
├── contexts/
│   └── AuthContext.tsx             # Sesión Cognito + extracción real de cognito:groups
├── lib/
│   ├── amplifyClient.ts            # generateClient<Schema>() tipado
│   ├── formatters.ts               # Formateadores USD, fechas ES, hashes y latencias
│   └── demoKit.ts                  # Subida real a S3 de los 3 archivos en public/demo-docs/
├── components/
│   ├── auth/
│   │   └── LoginView.tsx           # Login Cognito + botones demo vía VITE_DEMO_*
│   ├── layout/
│   │   └── FinOpsHeader.tsx        # Barra superior: rol activo, navegación, alertas, logout
│   ├── dashboard/
│   │   └── KpiStrip.tsx            # 4 KPIs en vivo (Auditado, Sobrecobros, Pendientes, Ahorro Caché)
│   ├── documents/
│   │   ├── UploadZone.tsx          # Drag & Drop PDF/PNG/JPG + selector Factura vs Contrato
│   │   ├── DemoKitButton.tsx       # Botón 1-clic escenario real CloudHosting LATAM
│   │   ├── DocumentPipelineTable.tsx # Tabla live AppSync + stepper animado S3->Textract->Bedrock->Listo
│   │   └── DocumentDetailDrawer.tsx  # Preview S3 + cruce Contrato vs Factura + AuditEvent + RBAC Aprobar/Rechazar
│   ├── copilot/
│   │   └── CopilotPanel.tsx        # Chat grounded con citas clicables + telemetría por turno
│   └── observability/
│       └── AwsTelemetryView.tsx    # Gráficas Recharts (Model Routing, latencia, costos, diagrama AWS)
public/
└── demo-docs/
    ├── contrato-cloudhosting-latam.png
    ├── factura-cloudhosting-sobrecobro.png
    └── factura-cloudhosting-duplicada.png
```

### Escenario Demo Real en 1 Clic (`public/demo-docs/`)
El script `scripts/generate-demo-docs.mjs` genera 3 imágenes PNG de alta resolución y alto contraste optimizadas para Textract:
1. **`contrato-cloudhosting-latam.png`**: Contrato de servicios cloud con proveedor `CloudHosting LATAM S.A.`, tope mensual pactado **\$1,200.00 USD**, cláusula de **renovación automática a 60 días** y **penalización del 25% por terminación anticipada**.
2. **`factura-cloudhosting-sobrecobro.png`**: Factura `#CH-2026-0891` de `CloudHosting LATAM S.A.` por **\$1,550.00 USD** → el cruce automático detecta **sobrecobro de +\$350.00 USD** (`CONTRACT_OVERCHARGE`, severidad `CRITICAL`) y dispara alerta SNS.
3. **`factura-cloudhosting-duplicada.png`**: Duplicado exacto en bytes de la factura anterior → `process-document` intercepta el SHA-256 en DynamoDB en ~300 ms, marca `FLAGGED_DUPLICATE` con `cacheHit = true` y costo IA **\$0.00**.

### Scripts Operativos (`scripts/`)
- **`scripts/generate-demo-docs.mjs`** (`npm run generate:demo-docs`): generador PNG en Node.js puro (`node:fs`, `node:path`, `node:zlib`, `node:crypto`, `node:url`) sin dependencias npm ni compilación nativa C++ (`canvas`/`sharp`). Renderiza lienzos `#FFFFFF` de `1240 x 1650` px con tipografía bitmap de alto contraste, codifica chunks `IHDR`/`IDAT` (`zlib.deflateSync`)/`IEND` con CRC32 y verifica mediante `SHA-256` la copia idéntica byte a byte entre `factura-cloudhosting-sobrecobro.png` y `factura-cloudhosting-duplicada.png`.
- **`scripts/seed-demo-users.mjs`** (`npm run seed:demo-users`) + **`scripts/seedDemoUsersConfig.mjs`**: script ESM con `@aws-sdk/client-cognito-identity-provider` y módulo puro desacoplado de parseo/precedencia (con declaraciones `.d.mts` y pruebas unitarias puras en `tests/unit/seedDemoUsersConfig.test.ts`). Soporta `--user-pool-id` / `COGNITO_USER_POOL_ID` (apunta directo a producción sin leer `amplify_outputs.json`), `--region` / `AWS_REGION`, `--profile` / `AWS_PROFILE`, `--outputs` / `AMPLIFY_OUTPUTS_PATH` (default `amplify_outputs.json`), `--env` / `SEED_ENV_FILE` (default `.env.local`) y `--help`. Carga credenciales únicamente desde entorno / archivo `.env` (`VITE_DEMO_OPERATOR_*` y `VITE_DEMO_FINANCE_*`, sin secretos hardcodeados ni impresión de contraseñas), crea o actualiza de forma idempotente ambos usuarios (`AdminGetUser`, `AdminCreateUser` con `MessageAction: 'SUPPRESS'`, `AdminUpdateUserAttributes`), fija contraseñas definitivas (`AdminSetUserPassword` con `Permanent: true`), asigna los grupos `OPERATOR` y `FINANCE_APPROVER` (`AdminAddUserToGroup`) y cierra el cliente con `client.destroy()`.
