import type { ReactNode } from 'react';
import {
  Clock,
  Cloud,
  Cpu,
  Layers,
  Server,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';

type StatusTone = 'ok' | 'warn' | 'critical';
type AccentTone = 'cyan' | 'indigo';

interface ScaffoldingCardItem {
  readonly id: string;
  readonly title: string;
  readonly statusLabel: string;
  readonly tone: StatusTone;
  readonly description: string;
  readonly targetRef: string;
  readonly icon: ReactNode;
}

interface BedrockRouteItem {
  readonly id: string;
  readonly roleLabel: string;
  readonly modelId: string;
  readonly envVar: string;
  readonly purpose: string;
  readonly accent: AccentTone;
}

interface SemanticLegendItem {
  readonly id: string;
  readonly tokenName: string;
  readonly label: string;
  readonly meaning: string;
  readonly tone: StatusTone;
  readonly icon: ReactNode;
}

const TARGET_AWS_REGION = 'us-east-1';

const STATUS_BADGE_CLASSES: Record<StatusTone, string> = {
  ok: 'bg-status-ok/10 border-status-ok/30 text-status-ok',
  warn: 'bg-status-warn/10 border-status-warn/30 text-status-warn',
  critical: 'bg-status-critical/10 border-status-critical/30 text-status-critical',
};

const STATUS_DOT_CLASSES: Record<StatusTone, string> = {
  ok: 'bg-status-ok',
  warn: 'bg-status-warn',
  critical: 'bg-status-critical',
};

const ACCENT_BADGE_CLASSES: Record<AccentTone, string> = {
  cyan: 'bg-accent-cyan/10 border-accent-cyan/30 text-accent-cyan',
  indigo: 'bg-accent-indigo/10 border-accent-indigo/30 text-accent-indigo',
};

const ACCENT_TEXT_CLASSES: Record<AccentTone, string> = {
  cyan: 'text-accent-cyan',
  indigo: 'text-accent-indigo',
};

const SCAFFOLDING_CARDS: readonly ScaffoldingCardItem[] = [
  {
    id: 'lote-1a',
    title: 'Lote 1A — Base Frontend',
    statusLabel: 'Listo',
    tone: 'ok',
    description:
      'Configuración inicial con React, TypeScript estricto y tokens Dark Cloud/FinOps en Tailwind CSS v4.',
    targetRef: 'src/index.css · src/App.tsx',
    icon: <Layers className="h-4 w-4 text-status-ok" aria-hidden="true" />,
  },
  {
    id: 'lote-1b',
    title: 'Lote 1B — Núcleo Backend',
    statusLabel: 'Pendiente',
    tone: 'warn',
    description:
      'Definición pendiente de módulos en amplify/ para Cognito RBAC, Storage S3, AppSync Data, Lambdas, SNS y EventBridge.',
    targetRef: 'amplify/backend.ts',
    icon: <Server className="h-4 w-4 text-status-warn" aria-hidden="true" />,
  },
  {
    id: 'sandbox-aws',
    title: 'Despliegue Sandbox AWS',
    statusLabel: 'Pendiente',
    tone: 'warn',
    description:
      'Ejecución manual pendiente de ampx sandbox para desplegar stacks en AWS y generar amplify_outputs.json.',
    targetRef: 'npx ampx sandbox --profile docops-dev',
    icon: <Clock className="h-4 w-4 text-status-warn" aria-hidden="true" />,
  },
];

const BEDROCK_ROUTES: readonly BedrockRouteItem[] = [
  {
    id: 'fast-route',
    roleLabel: 'Enrutamiento Rápido',
    modelId: 'us.amazon.nova-lite-v1:0',
    envVar: 'BEDROCK_FAST_MODEL_ID',
    purpose: 'Normalización de proveedores, clasificación inicial y síntesis ligera.',
    accent: 'cyan',
  },
  {
    id: 'reasoning-route',
    roleLabel: 'Razonamiento Profundo',
    modelId: 'us.amazon.nova-pro-v1:0',
    envVar: 'BEDROCK_REASONING_MODEL_ID',
    purpose: 'Auditoría contractual, cruce factura vs. contrato y Copiloto con citas.',
    accent: 'indigo',
  },
];

const SEMANTIC_LEGEND: readonly SemanticLegendItem[] = [
  {
    id: 'legend-ok',
    tokenName: 'status-ok',
    label: 'Saludable / Validado',
    meaning: 'Módulo listo, validación aprobada o interceptación por caché SHA-256.',
    tone: 'ok',
    icon: <ShieldCheck className="h-4 w-4 text-status-ok" aria-hidden="true" />,
  },
  {
    id: 'legend-warn',
    tokenName: 'status-warn',
    label: 'Advertencia / Pendiente',
    meaning: 'Riesgo moderado, aprobación pendiente o componente aún por aprovisionar.',
    tone: 'warn',
    icon: <Clock className="h-4 w-4 text-status-warn" aria-hidden="true" />,
  },
  {
    id: 'legend-critical',
    tokenName: 'status-critical',
    label: 'Crítico / Bloqueo',
    meaning: 'Sobrecobro contractual, documento duplicado o error de procesamiento.',
    tone: 'critical',
    icon: <ShieldAlert className="h-4 w-4 text-status-critical" aria-hidden="true" />,
  },
];

export function App() {
  return (
    <div className="min-h-screen bg-canvas font-sans text-slate-100">
      <header className="border-b border-border-subtle bg-surface/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div className="flex items-center gap-3.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-accent-indigo/30 bg-accent-indigo/10">
              <ShieldCheck className="h-5 w-5 text-accent-indigo" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-lg font-semibold tracking-tight text-slate-50">
                DocOps Copilot
              </h1>
              <p className="text-sm text-slate-400">
                Copiloto Financiero y Contractual para PyMEs
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-2 rounded-lg border border-border-strong bg-surface-elevated px-3 py-1.5 text-xs">
              <Cloud className="h-3.5 w-3.5 text-accent-cyan" aria-hidden="true" />
              <span className="text-slate-400">Región AWS:</span>
              <span className="font-mono font-medium tabular-nums text-accent-cyan">
                {TARGET_AWS_REGION}
              </span>
            </div>
            <span className="inline-flex items-center gap-2 rounded-lg border border-status-ok/30 bg-status-ok/10 px-3 py-1.5 text-xs font-medium text-status-ok">
              <span className="h-1.5 w-1.5 rounded-full bg-status-ok" aria-hidden="true" />
              Bloque 1 · Lote 1A
            </span>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-6 py-8">
        <section aria-labelledby="estado-scaffolding-titulo" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2
              id="estado-scaffolding-titulo"
              className="text-sm font-semibold uppercase tracking-wider text-slate-300"
            >
              Estado Real de Inicialización
            </h2>
            <span className="text-xs text-slate-400">
              Sin conexión activa a backend ni datos simulados
            </span>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            {SCAFFOLDING_CARDS.map((card) => (
              <article
                key={card.id}
                className="flex flex-col justify-between rounded-xl border border-border-subtle bg-surface p-5"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-border-strong bg-surface-elevated">
                      {card.icon}
                    </div>
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${STATUS_BADGE_CLASSES[card.tone]}`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${STATUS_DOT_CLASSES[card.tone]}`}
                        aria-hidden="true"
                      />
                      {card.statusLabel}
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    <h3 className="text-sm font-semibold text-slate-100">{card.title}</h3>
                    <p className="text-xs leading-relaxed text-slate-400">
                      {card.description}
                    </p>
                  </div>
                </div>

                <div className="mt-4 rounded-lg border border-border-strong bg-surface-elevated px-3 py-2 font-mono text-xs tabular-nums text-slate-300">
                  {card.targetRef}
                </div>
              </article>
            ))}
          </div>
        </section>

        <section
          aria-label="Configuración de modelos Bedrock y paleta semántica"
          className="grid gap-4 lg:grid-cols-5"
        >
          <article className="space-y-4 rounded-xl border border-border-subtle bg-surface p-5 lg:col-span-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-accent-indigo/30 bg-accent-indigo/10">
                  <Cpu className="h-4 w-4 text-accent-indigo" aria-hidden="true" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-slate-100">
                    Enrutamiento de Modelos Amazon Bedrock
                  </h2>
                  <p className="text-xs text-slate-400">
                    Identificadores configurados por defecto para{' '}
                    <span className="font-mono tabular-nums text-slate-300">
                      {TARGET_AWS_REGION}
                    </span>
                  </p>
                </div>
              </div>
            </div>

            <div className="space-y-3">
              {BEDROCK_ROUTES.map((route) => (
                <div
                  key={route.id}
                  className="rounded-lg border border-border-strong bg-surface-elevated p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium ${ACCENT_BADGE_CLASSES[route.accent]}`}
                    >
                      {route.roleLabel}
                    </span>
                    <span className="font-mono text-xs tabular-nums text-slate-400">
                      {route.envVar}
                    </span>
                  </div>
                  <p
                    className={`mt-2 font-mono text-sm font-medium tabular-nums ${ACCENT_TEXT_CLASSES[route.accent]}`}
                  >
                    {route.modelId}
                  </p>
                  <p className="mt-1 text-xs text-slate-400">{route.purpose}</p>
                </div>
              ))}
            </div>
          </article>

          <article className="space-y-4 rounded-xl border border-border-subtle bg-surface p-5 lg:col-span-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                Paleta Semántica FinOps
              </h2>
              <p className="text-xs text-slate-400">
                Tokens operativos para auditoría, aprobación y control de riesgos
              </p>
            </div>

            <ul className="space-y-3">
              {SEMANTIC_LEGEND.map((item) => (
                <li
                  key={item.id}
                  className="rounded-lg border border-border-strong bg-surface-elevated p-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {item.icon}
                      <span className="text-xs font-semibold text-slate-100">
                        {item.label}
                      </span>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono text-xs tabular-nums ${STATUS_BADGE_CLASSES[item.tone]}`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${STATUS_DOT_CLASSES[item.tone]}`}
                        aria-hidden="true"
                      />
                      {item.tokenName}
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                    {item.meaning}
                  </p>
                </li>
              ))}
            </ul>
          </article>
        </section>

        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-4 text-xs text-slate-400">
          <span>
            Cascarón ejecutivo inicial — sin métricas fabricadas ni importación anticipada de{' '}
            <code className="font-mono tabular-nums text-slate-300">
              amplify_outputs.json
            </code>
            .
          </span>
          <span>
            Región destino:{' '}
            <code className="font-mono tabular-nums text-accent-cyan">
              {TARGET_AWS_REGION}
            </code>
          </span>
        </footer>
      </main>
    </div>
  );
}
