# Guía Manual de Configuración AWS — DocOps Copilot (`us-east-1`)

Esta guía detalla exactamente **qué debes configurar tú manualmente** en tu cuenta de AWS y en tu terminal **Windows PowerShell 5.1** antes y durante cada bloque. El agente nunca ejecutará `ampx sandbox` ni creará credenciales por su cuenta.

---

## Antes del Bloque 1 — Preparación de Cuenta AWS y CLI Local

### Paso 1: Instalar AWS CLI v2 en Windows
Abre una terminal de **PowerShell** y ejecuta:
```powershell
winget install -e --id Amazon.AWSCLI
```
*(Si `winget` no está disponible, descarga el instalador oficial `.msi` de 64 bits desde `https://awscli.amazonaws.com/AWSCLIV2.msi`.)*

Cierra y abre PowerShell, y verifica la instalación:
```powershell
aws --version
```
Debe mostrar `aws-cli/2.x...`.

---

### Paso 2: Crear una alerta de presupuesto en AWS Budgets (\$5 USD)
Para evitar cualquier sorpresa de facturación durante el hackathon (el consumo esperado del proyecto en todo el fin de semana en serverless + Amazon Nova es menor a **\$0.50 USD**):
1. Entra a la **Consola de AWS** → busca **AWS Billing and Cost Management** → **Budgets**.
2. Haz clic en **Create budget** → **Use a template (simplified)** → **Monthly cost budget**.
3. Configura:
   - Budget name: `docops-hackathon-guard`
   - Budgeted amount: `5` (USD)
   - Email recipients: tu correo personal.
4. Guarda el presupuesto.

---

### Paso 3: Crear usuario IAM dedicado (`docops-dev`) y Access Keys
> **Seguridad:** No uses credenciales del usuario `root` en tu máquina local. Crea un usuario IAM dedicado para el hackathon y elimínalo al terminar el evento.

1. En la Consola de AWS, ve a **IAM** → **Users** → **Create user**.
2. Nombre del usuario: `docops-dev` (sin acceso a consola si solo es para CLI, o con acceso si lo prefieres).
3. En **Permissions options** selecciona **Attach policies directly** y para desarrollo ágil con Amplify Gen 2 / CDK en cuenta personal asigna `AdministratorAccess` (o permisos equivalentes de Amplify/CDK/CloudFormation/IAM/S3/DynamoDB/AppSync/Cognito/Lambda/EventBridge/Textract/Bedrock/SNS/CloudWatch).
4. Crea el usuario, entra a su perfil → pestaña **Security credentials** → **Access keys** → **Create access key**.
5. Elige **Command Line Interface (CLI)**, confirma la casilla y descarga/copia el **Access key ID** y el **Secret access key** (guárdalos en un lugar seguro; nunca los pegues en el repositorio).

---

### Paso 4: Configurar el perfil local `docops-dev` en región `us-east-1`
En PowerShell ejecuta:
```powershell
aws configure --profile docops-dev
```
Ingresa los 4 valores cuando te los pida:
- **AWS Access Key ID:** *(tu clave)*
- **AWS Secret Access Key:** *(tu secreto)*
- **Default region name:** `us-east-1`
- **Default output format:** `json`

Valida que tus credenciales funcionen:
```powershell
aws sts get-caller-identity --profile docops-dev
```
Debe responder con tu `Account`, `UserId` y `Arn` terminando en `user/docops-dev`.

---

### Paso 5: Verificar acceso a Amazon Bedrock (`us-east-1`)
Confirma que tu cuenta puede listar e invocar **Amazon Nova Lite** y **Amazon Nova Pro** en `us-east-1`:

1. Listar modelos disponibles de Amazon:
```powershell
aws bedrock list-foundation-models --region us-east-1 --by-provider Amazon --profile docops-dev --query "modelSummaries[].modelId" --output table
```

2. Probar una invocación real rápida con `Converse` para `us.amazon.nova-lite-v1:0` y `us.amazon.nova-pro-v1:0` usando un archivo temporal JSON (evita errores de comillas en PowerShell 5.1):
```powershell
@'
[
  {
    "role": "user",
    "content": [{"text": "Responde exactamente con: OK"}]
  }
]
'@ | Set-Content -Path "$env:TEMP\bedrock-test.json" -Encoding UTF8

aws bedrock-runtime converse --region us-east-1 --profile docops-dev --model-id "us.amazon.nova-lite-v1:0" --messages "file://$env:TEMP\bedrock-test.json"
aws bedrock-runtime converse --region us-east-1 --profile docops-dev --model-id "us.amazon.nova-pro-v1:0" --messages "file://$env:TEMP\bedrock-test.json"

Remove-Item "$env:TEMP\bedrock-test.json" -ErrorAction SilentlyContinue
```

> **Si alguno responde `AccessDeniedException` o solicita detalles de caso de uso:** abre la Consola de AWS en `us-east-1` → **Amazon Bedrock** → **Model catalog** / **Playground**, busca **Amazon Nova Lite** / **Nova Pro** (o el proveedor que corresponda) y acepta/solicita acceso en la consola, o guarda el error exacto para ajustar las variables `BEDROCK_*_MODEL_ID`.

---

### Paso 6: Confirmar disponibilidad de Amazon Textract (`us-east-1`)
Solo verifica que el servicio no tenga bloqueos de cuenta en tu región ejecutando una comprobación rápida de ayuda/endpoint o entrando una vez a **Amazon Textract** en la consola `us-east-1` (en cuentas nuevas, a veces el primer acceso desde consola o CLI activa el servicio en segundos).

---

## Durante el Bloque 1 — Primer Despliegue de Amplify Gen 2 Sandbox

Cuando el agente termine el Bloque 1 y te indique que el código base está listo:

1. Abre una terminal en `c:\dev\aws-hackaton` (PowerShell) y opcionalmente carga tu `ALERT_EMAIL` para suscribir tu correo al topic SNS de alertas:
```powershell
$env:ALERT_EMAIL = "tu-correo@ejemplo.com"
npx ampx sandbox --profile docops-dev
```
2. **Qué esperar la primera vez (CDK Bootstrap + Despliegue):**
   - Si tu cuenta aún no tiene `CDKToolkit` en `us-east-1`, `npx ampx sandbox --profile docops-dev` se detendrá y abrirá `https://us-east-1.console.aws.amazon.com/amplify/create/bootstrap?region=us-east-1`. Inicia sesión como administrador, haz clic en **Initialize setup now**, espera a que el bootstrap alcance `CREATE_COMPLETE` (~2–3 minutos) y vuelve a ejecutar `npx ampx sandbox --profile docops-dev` en la misma terminal PowerShell.
   - Luego desplegará los stacks `auth`, `docops-alerts`, `storage`, `data` y `docops-events`, y generará automáticamente `amplify_outputs.json` en la raíz del proyecto.
   - Cuando veas `[Sandbox] Watching for file changes...`, significa que el despliegue ya terminó y la terminal quedó en modo vigilancia escuchando cambios en `amplify/`.
3. **Confirmar suscripción SNS:**
   - Si definiste `ALERT_EMAIL`, revisa tu bandeja de entrada (y Spam) buscando un correo de **AWS Notifications** con asunto *"AWS Notification - Subscription Confirmation"* y haz clic en **Confirm subscription**.
   - *(Si olvidaste definir `ALERT_EMAIL` antes del sandbox, puedes entrar luego a Consola AWS → **Amazon SNS** (`us-east-1`) → **Topics** → `DocOpsAlertsTopic` → **Create subscription** con protocolo `Email`.)*
   - **Nota importante:** redefine `$env:ALERT_EMAIL = "tu-correo@ejemplo.com"` en cada nueva sesión de PowerShell antes de correr `npx ampx sandbox --profile docops-dev` para que CloudFormation conserve la suscripción Email dentro de `DocOpsAlertsTopic` (si se omite en una actualización posterior del sandbox, CDK no incluirá el recurso de suscripción gestionado).

Deja esa terminal con `ampx sandbox` abierta mientras trabajas o vuélvela a iniciar cuando modifiques archivos de `amplify/`.

> **Nota de compatibilidad `npm` + Amplify Gen 2 en Windows:** El repositorio usa `npm` y `package-lock.json` versionado en Git, porque AWS Amplify CLI (`@aws-amplify/cli-core`) no soporta `pnpm` en Windows nativo (`UnsupportedPackageManagerError: Amplify does not support PNPM on Windows`). Además, `package.json` incluye `overrides` acotado para `@aws-amplify/codegen-ui-react` con React 19. Si alguna vez ves un error de resolución de dependencias o cambias de rama, regenera `node_modules` en limpio en PowerShell:
> ```powershell
> Remove-Item -Recurse -Force node_modules
> npm ci
> ```

---

## Durante el Bloque 2 — Variables Locales, Usuarios Demo y Logs CloudWatch

1. **Crear `.env.local` (nunca se sube a Git):**
   Copia `.env.example` a `.env.local` y rellena:
   - `VITE_DEMO_OPERATOR_EMAIL` / `VITE_DEMO_OPERATOR_PASSWORD` *(una contraseña segura para la cuenta demo de Operador)*
   - `VITE_DEMO_FINANCE_EMAIL` / `VITE_DEMO_FINANCE_PASSWORD` *(una contraseña segura para la cuenta demo de Finanzas)*
   - `ALERT_EMAIL` *(opcional, tu correo para SNS)*
   ```powershell
   Copy-Item .env.example .env.local
   notepad .env.local
   ```

2. **Sembrar las 2 cuentas demo en Cognito Sandbox:**
   Con `amplify_outputs.json` ya generado por `ampx sandbox`, ejecuta el script que implementaremos en el Bloque 2:
   ```powershell
   $env:AWS_PROFILE = "docops-dev"
   $env:AWS_REGION = "us-east-1"
   npm run seed:demo-users
   ```

3. **Inspeccionar logs reales en CloudWatch (si necesitas depurar una Lambda):**
   En la Consola AWS → **CloudWatch** → **Log groups** (`us-east-1`), busca `/aws/lambda/...processdocument...`, o desde PowerShell lista los grupos recientes:
   ```powershell
   aws logs describe-log-groups --region us-east-1 --profile docops-dev --log-group-name-prefix "/aws/lambda/amplify" --query "logGroups[].logGroupName"
   ```
   Y sigue los logs en vivo:
   ```powershell
   aws logs tail "<NOMBRE_DEL_LOG_GROUP>" --follow --region us-east-1 --profile docops-dev
   ```

---

## Durante el Bloque 3 — Desarrollo Frontend en Tiempo Real

Usa **2 terminales** en PowerShell dentro de `c:\dev\aws-hackaton`:

- **Terminal 1 (Backend vivo en AWS):**
  ```powershell
  $env:ALERT_EMAIL = "tu-correo@ejemplo.com"
  npx ampx sandbox --profile docops-dev
  ```
- **Terminal 2 (Frontend Vite con HMR):**
  ```powershell
  npm run dev
  ```
Abre la URL local (`http://localhost:5173`) y prueba ambos roles (`OPERATOR` y `FINANCE_APPROVER`) junto con el botón **Cargar Escenario Demo Real**.

---

## Durante el Bloque 4 — Despliegue Productivo en AWS Amplify Hosting

1. **Pre-check Git y `amplify.yml`:**
   - Confirma con `git status` que `.env.local`, `.env.prod.local`, `amplify_outputs.json`, `amplify_outputs.prod.json`, `.npm/` y `pnpm-lock.yaml` **no** estén incluidos en el commit, y que tanto `package-lock.json` como `amplify.yml` **sí** estén versionados para que Amplify Hosting reproduzca la instalación con `npm ci` y `npx ampx pipeline-deploy`.
   - En la consola de **AWS Amplify Hosting** → **Hosting** → **Build settings**, verifica que la imagen de compilación sea **Amazon Linux:2023** (Node 22 se instala y activa automáticamente vía `nvm` dentro de `amplify.yml`) y que no exista una copia manual antigua en consola que sobrescriba el `amplify.yml` del repositorio.

2. **Conecta el repositorio en AWS Amplify Hosting (`us-east-1`):**
   - Consola AWS → **AWS Amplify** (asegúrate de estar en región **N. Virginia `us-east-1`**) → **Create new app** → **GitHub** → selecciona tu repositorio y rama principal (`main`).
   - Las variables de sistema `$AWS_BRANCH` y `$AWS_APP_ID` las inyecta automáticamente Amplify Hosting al ejecutar `npx ampx pipeline-deploy --branch $AWS_BRANCH --app-id $AWS_APP_ID`.

3. **Configura el IAM Service Role de Amplify Hosting para Gen 2 + CDK (`docops-alerts` y `docops-events`):**
   - Esta aplicación es una **SPA estática en `dist/`** (Vite + React): **no** requiere SSR Compute Role; únicamente requiere el **Service role** en **App settings** → **IAM roles**.
   - **Entidad de confianza (Trust policy):** `amplify.amazonaws.com` (y `amplify.us-east-1.amazonaws.com`).
   - **Política administrada AWS obligatoria:** **`AmplifyBackendDeployFullAccess`** (`arn:aws:iam::aws:policy/service-role/AmplifyBackendDeployFullAccess`).
   - > **Advertencia importante:** No dependas únicamente de la política legacy `AdministratorAccess-Amplify` (Gen 1), porque **no** incluye `ssm:GetParameter` sobre `/cdk-bootstrap/*` requerido por `npx ampx pipeline-deploy`.
   - **Cómo despliega los stacks custom (`CDKToolkit` en `us-east-1`):** `AmplifyBackendDeployFullAccess` otorga `sts:AssumeRole` sobre los 4 roles de bootstrap (`cdk-*-deploy-role-*`, `cdk-*-file-publishing-role-*`, `cdk-*-image-publishing-role-*` y `cdk-*-lookup-role-*`), y CloudFormation provisiona los 5 stacks (`auth`, `docops-alerts`, `storage`, `data`, `docops-events`) usando el rol de ejecución `cdk-hnb659fds-cfn-exec-role-<ACCOUNT_ID>-us-east-1`.
   - **Permisos efectivos requeridos por los stacks CDK custom y las Lambdas:**

   | Stack / Componente | Acciones IAM ejercidas durante `pipeline-deploy` (vía `CDKToolkit`) | Propósito |
   | :--- | :--- | :--- |
   | **`docops-alerts`** (SNS) | `sns:CreateTopic`, `sns:DeleteTopic`, `sns:GetTopicAttributes`, `sns:SetTopicAttributes`, `sns:TagResource`, `sns:UntagResource`, `sns:Subscribe`, `sns:Unsubscribe`, `sns:GetSubscriptionAttributes` | Topic `DocOpsAlertsTopic` y suscripción Email (`ALERT_EMAIL`). |
   | **`docops-events`** (EventBridge) + **`storage`** | `events:PutRule`, `events:DeleteRule`, `events:DescribeRule`, `events:PutTargets`, `events:RemoveTargets`, `events:ListTargetsByRule`, `lambda:AddPermission`, `lambda:RemovePermission`, `s3:PutBucketNotification` | Notificación EventBridge en S3 (`documents/`) y regla `DocOpsS3UploadRule` → `process-document`. |
   | **`data`** (Políticas runtime vía `iam:PutRolePolicy`) | `s3:GetObject`, `textract:AnalyzeExpense`, `textract:DetectDocumentText`, `bedrock:InvokeModel`, `bedrock:InvokeModelWithResponseStream`, `sns:Publish` | Permisos de mínimo privilegio asignados a las Lambdas desplegadas. |

   *(Nota: si usas un Permission Boundary o rol personalizado en lugar de `CDKToolkit` estándar, el rol ejecutor de CloudFormation debe incluir explícitamente todas las acciones de la tabla anterior además de Cognito, AppSync, DynamoDB, S3, Lambda, IAM y CloudWatch Logs.)*

4. **Configura las Environment Variables en Amplify Hosting (`Hosting` → `Environment variables` → `Manage variables`):**

   | Variable | Requerida en prod | Fase que la consume | Descripción |
   | :--- | :---: | :--- | :--- |
   | `VITE_DEMO_OPERATOR_EMAIL` | Sí (para demo UI) | Frontend (`vite build`) | Email de la cuenta demo `OPERATOR` en Cognito prod (renderiza botón en `LoginView`). |
   | `VITE_DEMO_OPERATOR_PASSWORD` | Sí (para demo UI) | Frontend (`vite build`) | Contraseña de la cuenta demo `OPERATOR`. |
   | `VITE_DEMO_FINANCE_EMAIL` | Sí (para demo UI) | Frontend (`vite build`) | Email de la cuenta demo `FINANCE_APPROVER` en Cognito prod. |
   | `VITE_DEMO_FINANCE_PASSWORD` | Sí (para demo UI) | Frontend (`vite build`) | Contraseña de la cuenta demo `FINANCE_APPROVER`. |
   | `ALERT_EMAIL` | Recomendada | Backend (`ampx pipeline-deploy`) | Correo suscrito automáticamente al topic SNS `DocOpsAlertsTopic` de producción. |
   | `BEDROCK_FAST_MODEL_ID` | Opcional | Backend (`process-document`) | Override del modelo rápido (default: `us.amazon.nova-lite-v1:0`). |
   | `BEDROCK_REASONING_MODEL_ID` | Opcional | Backend (`process-document`, `copilot-chat`) | Override del modelo de razonamiento (default: `us.amazon.nova-pro-v1:0`). |

5. **Ejecuta el despliegue productivo (`Redeploy this version`):**
   - Si agregaste o modificaste variables después de conectar el repositorio, haz clic en **Redeploy this version** en la rama principal para que `ampx pipeline-deploy` (backend) y `vite build` (frontend) tomen todas las variables y generen el `amplify_outputs.json` productivo.

6. **Siembra los usuarios demo en el User Pool de producción (sin tocar `amplify_outputs.json` del sandbox):**
   - **Opción A — Directa por User Pool ID (recomendada):** obtén el `user_pool_id` en la consola de Amplify (**Deployed backend resources** → **Auth** / `amplify_outputs.json` de la rama) y ejecuta en PowerShell 5.1:
     ```powershell
     $env:AWS_PROFILE = "docops-dev"
     $env:AWS_REGION = "us-east-1"
     $env:COGNITO_USER_POOL_ID = "us-east-1_<PROD_POOL_ID>"
     npm run seed:demo-users
     Remove-Item Env:COGNITO_USER_POOL_ID -ErrorAction SilentlyContinue
     ```
     *(Alternativa directa con Node sin modificar variables de sesión: `node scripts/seed-demo-users.mjs --user-pool-id "us-east-1_<PROD_POOL_ID>" --region us-east-1 --profile docops-dev`.)*
   - **Opción B — Con archivo temporal `amplify_outputs.prod.json` (ignorado por `.gitignore`):**
     ```powershell
     $env:AWS_PROFILE = "docops-dev"
     node scripts/seed-demo-users.mjs --outputs amplify_outputs.prod.json
     Remove-Item amplify_outputs.prod.json -ErrorAction SilentlyContinue
     ```
   - *(Si en producción usas credenciales demo distintas a las del sandbox, crea temporalmente `.env.prod.local` —también ignorado en `.gitignore`— y pásalo con `--env .env.prod.local`.)*

7. **Confirma la suscripción SNS de producción:**
   - El despliegue productivo crea su propio `DocOpsAlertsTopic` independiente del sandbox: abre el correo enviado a `ALERT_EMAIL` por **AWS Notifications** y haz clic en **Confirm subscription**.

---

## Post-Hackathon — Limpieza de Recursos (Cuando Termine la Evaluación)

> **Importante:** No ejecutes esto antes de que los jueces evalúen el proyecto y se anuncien ganadores.

1. Eliminar el sandbox de desarrollo (en `c:\dev\aws-hackaton`):
   ```powershell
   npx ampx sandbox delete --profile docops-dev
   ```
2. Eliminar la app productiva desde la Consola de **AWS Amplify** (`Actions` → `Delete app`) para destruir sus stacks de CloudFormation, buckets S3 y User Pool de producción.
3. En **IAM** → `docops-dev` → desactivar y eliminar las Access Keys temporales usadas durante el hackathon.
