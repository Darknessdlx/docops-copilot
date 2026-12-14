# Guion de Video Demo (3:00 Minutos) — DocOps Copilot

> **Duración objetivo:** `3:00` exactos (`180` segundos)  
> **URL de producción en pantalla:** `https://main.d2t6gx5jglrwdx.amplifyapp.com` (`us-east-1`)  
> **Idioma:** Español neutro, directo y orientado a resultados FinOps y arquitectura AWS.

---

## 1. Alineación con la Rúbrica de Evaluación

| Criterio | Peso | Dónde se demuestra en el video | Minuto exacto |
| :--- | :---: | :--- | :---: |
| **Uso orgánico de servicios AWS** | **35%** | Amplify Gen 2 en producción (`us-east-1`), Cognito RBAC, S3 + EventBridge + Lambda + Textract + Bedrock (`Nova Lite` + `Nova Pro`) + AppSync WebSocket + DynamoDB GSIs + SNS Email real + CloudWatch Logs + diagrama/mapa de los 11 servicios. | `0:15 – 3:00` |
| **Innovación técnica** | **25%** | Deduplicación SHA-256 O(1) antes de gastar IA (`$0.0000 USD`), OCR determinístico con cero alucinaciones aritméticas, *Model Routing* (`Nova Lite` vs. `Nova Pro`), fallback PDF multipágina y Copiloto grounded con citas clicables. | `0:35 – 1:15` y `1:55 – 2:30` |
| **Impacto empresarial (PyMEs)** | **25%** | Detección real de sobrecobro contractual (`+$350.00 USD / +29.17%`), bloqueo de pago duplicado (`$1,550.00 USD` evitado), segregación de funciones (`OPERATOR` vs `FINANCE_APPROVER`) y alerta inmediata en correo SNS. | `0:00 – 0:25` y `1:00 – 1:55` |
| **Entregables y calidad** | **15%** | UI ejecutiva Dark Cloud/FinOps 100% en español corriendo en URL pública productiva, métricas reales de costos/latencias/tokens y cierre con repositorio reproducible. | Todo el video (`0:00 – 3:00`) |

---

## 2. Checklist Previo a Grabar (2 minutos antes)

1. **Resolución y navegador limpio:**
   - Pantalla en `1920 x 1080`, navegador al `100%` de zoom, barra de marcadores oculta (`Ctrl + Shift + B`), sin pestañas personales visibles.
2. **Estado limpio de la bandeja para grabación en vivo:**
   - Si ya realizaste pruebas previas, inicia sesión brevemente como **Director de Finanzas** (`FINANCE_APPROVER`), limpia los documentos anteriores o verifica que puedas lanzar el botón **Escenario Demo (3 archivos)** en vivo durante la grabación para que el jurado vea las transiciones WebSocket de **AWS AppSync** en tiempo real.
   - Después vuelve a **Cerrar sesión** y deja la grabación lista para iniciar desde la pantalla **Login (`Acceso rápido · Cognito RBAC`)**.
3. **Evidencia lista de Amazon SNS (sin exponer tu bandeja personal):**
   - Abre en una segunda pestaña (o visor limpio de imagen) únicamente el correo real abierto de **`[DocOps] Documento RECHAZADO: Factura CloudHosting CH-2026-0891`** (o la alerta `Riesgo CRITICAL`), de modo que al cambiar de pestaña durante 5 segundos no aparezcan otros correos personales.
4. **Audio y ritmo:**
   - Habla con ritmo natural (~130 palabras/minuto). Las transiciones entre escenas tienen aire suficiente para que la app procese en vivo en `~7 s` mientras explicas la arquitectura.

---

## 3. Guion Cronometrado Segundo a Segundo (`0:00 – 3:00`)

| Tiempo | Qué mostrar en pantalla | Guion hablado (texto literal sugerido) | Qué demuestra |
| :--- | :--- | :--- | :--- |
| **`0:00 – 0:25`** *(25 s)* | **Pantalla de Login** en `https://main.d2t6gx5jglrwdx.amplifyapp.com`. Resaltar URL HTTPS pública, título y bloque **Acceso rápido · Cognito RBAC**. | *"Las PyMEs pierden miles de dólares al año por sobrecobros fuera de contrato, facturas duplicadas y cláusulas ocultas. Soy [Tu Nombre] y esto es **DocOps Copilot**: un copiloto financiero y contractual serverless construido sobre **AWS Amplify Gen 2** en `us-east-1`, integrando **11 servicios de AWS** con control de acceso real en **Amazon Cognito**."* | Problema PyME, producción en Amplify Hosting y Cognito RBAC. |
| **`0:25 – 0:50`** *(25 s)* | Clic en **Operador · Carga S3 y Copiloto**. Una vez dentro, clic en **Escenario Demo (3 archivos)**. Mostrar el banner de progreso secuencial y la columna **Pipeline AWS** animándose en vivo sin recargar. | *"Entro como **Operador**. Al lanzar el Escenario Demo, la aplicación sube tres documentos reales a **Amazon S3**. Cada carga dispara **EventBridge** hacia una Lambda en Node 22 que calcula la huella **SHA-256**, extrae cifras exactas con **Amazon Textract**, aplica **Model Routing** entre **Amazon Nova Lite** y **Nova Pro**, y actualiza la bandeja en vivo vía **AWS AppSync**."* | S3, EventBridge, Lambda, Textract, Bedrock, AppSync WebSockets. |
| **`0:50 – 1:15`** *(25 s)* | Ya con los 3 documentos terminados, señalar en la tabla: el **Contrato (`$1,200`, `Alto 75`)**, la **Factura (`$1,550`, `+$350 exceso`, `Crítico 90`)** y el **Reenvío (`Duplicado SHA-256`, `$0.0000 USD`, `~388 ms`)**. Abrir el Drawer del duplicado y hacer scroll hasta el candado inferior **Decisión Financiera RBAC**. | *"En segundos vemos el impacto: el contrato fija un tope de mil doscientos dólares; la factura por mil quinientos cincuenta dispara un sobrecobro crítico de **más trescientos cincuenta dólares**; y el reenvío idéntico es interceptado en menos de cuatrocientos milisegundos por **DynamoDB** con **cero costo de IA**. Al abrir el detalle, el Operador tiene la aprobación bloqueada desde Cognito y AppSync."* | Deduplicación SHA-256 (`$0`), cruce determinístico, S3 preview y bloqueo RBAC. |
| **`1:15 – 1:55`** *(40 s)* | Clic en **Cerrar sesión** → clic en **Director de Finanzas · Aprobación RBAC**. Abrir **`Factura CloudHosting CH-2026-0891`**, mostrar el bloque comparativo `Facturado $1,550 vs Tope $1,200 (+29.17%)`, escribir comentario `"Sobrecobro +$350 fuera de contrato"`, pulsar **Rechazar** y cambiar 5 segundos a la pestaña/visor con el correo real de **Amazon SNS**. | *"Ahora cambio al rol **Director de Finanzas**, el único grupo autorizado en el servidor para decidir pagos. En el detalle vemos la comparativa Contrato contra Factura y el cargo adicional sin orden de compra. Rechazo la factura con comentario obligatorio; esto registra una bitácora inmutable y dispara automáticamente una alerta ejecutiva real por correo mediante **Amazon SNS**, como vemos aquí."* | RBAC real en servidor (`FINANCE_APPROVER`), `AuditEvent` y Amazon SNS real. |
| **`1:55 – 2:30`** *(35 s)* | Ir a la pestaña **Copiloto IA**. Hacer clic en la consulta sugerida *"Resumen de riesgos pendientes"* (o mostrar la respuesta generada). Mostrar las cifras en pantalla, el pie técnico **`Amazon Nova Pro · tokens · latencia`** y hacer clic en uno de los chips de **Fuentes documentales** para abrir el Drawer. | *"En la pestaña **Copiloto IA**, el equipo financiero consulta toda la cartera en lenguaje natural usando **Amazon Nova Pro** con grounding estricto en DynamoDB. El copiloto resume el sobrecobro, los cargos sin orden y las cláusulas de penalización y renovación automática, entregando **citas verificables y clicables** que abren directamente el documento origen."* | Bedrock Nova Pro, grounding sobre DynamoDB y UX con citas clicables. |
| **`2:30 – 3:00`** *(30 s)* | Ir a la pestaña **Telemetría AWS**. Mostrar rápidamente los KPIs de tokens/latencia, la dona de **Distribución Model Routing**, las dos gráficas de latencia y ahorro vs. costo IA, y bajar al mapa de **11 Servicios AWS Integrados**. | *"Finalmente, en **Telemetría AWS y FinOps** monitoreamos en vivo el ahorro por caché SHA-256, el reparto entre **Nova Lite**, **Nova Pro** y caché, y los **11 servicios AWS** trabajando juntos sobre arquitectura *scale-to-zero* trazada en **CloudWatch**. **DocOps Copilot** ya está desplegado en producción sobre **AWS Amplify Gen 2**. Muchas gracias."* | FinOps real, Recharts, CloudWatch y cierre ejecutivo con los 11 servicios. |

---

## 4. Plan de Contingencia Durante la Grabación

- **Si una extracción en vivo tarda 2–3 segundos extra:** aprovecha ese instante para señalar la barra de etapas en vivo (`Hash SHA-256 → OCR Textract → Auditoría Bedrock`) y explicar cómo *Model Routing* separa Nova Lite (normalización) de Nova Pro (auditoría profunda).
- **Si el correo nuevo de SNS tarda más de 5 segundos en aparecer en pantalla:** ten abierto el correo ya recibido de tu prueba anterior (`[DocOps] Documento RECHAZADO`) para no perder segundos del límite de 3 minutos.
- **Audio y edición mínima:** si haces una pausa larga mientras procesa S3/Textract, puedes acelerar o cortar 3 segundos muertos siempre manteniendo visible al menos una transición real en vivo de **AppSync**.
