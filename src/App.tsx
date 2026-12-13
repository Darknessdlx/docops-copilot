import { useMemo, useState, type ReactElement } from 'react';
import {
  Activity,
  AlertTriangle,
  Bot,
  FileText,
  Loader2,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { LoginView } from './components/auth/LoginView';
import { KpiStrip } from './components/dashboard/KpiStrip';
import { FinOpsHeader } from './components/layout/FinOpsHeader';
import { useAuth, type AuthUser } from './contexts/AuthContext';
import { useDocOpsData } from './hooks/useDocOpsData';
import { computeFinOpsKpis } from './lib/kpiMetrics';
import type { DocOpsActiveView } from './lib/types';

interface AuthenticatedWorkspaceProps {
  readonly user: AuthUser;
  readonly isFinanceApprover: boolean;
  readonly signOutUser: () => Promise<void>;
}

function AuthenticatedWorkspace({
  user,
  isFinanceApprover,
  signOutUser,
}: AuthenticatedWorkspaceProps): ReactElement {
  const [activeView, setActiveView] = useState<DocOpsActiveView>('audit');
  const {
    documents,
    findings,
    telemetryMetrics,
    isSynced,
    isLoading,
    error,
    retrySync,
  } = useDocOpsData(true);

  const summary = useMemo(
    () =>
      computeFinOpsKpis({
        documents,
        findings,
        telemetryMetrics,
      }),
    [documents, findings, telemetryMetrics],
  );

  return (
    <div className="min-h-screen bg-canvas font-sans text-slate-100">
      <FinOpsHeader
        activeView={activeView}
        onSelectView={setActiveView}
        userEmail={user.email}
        role={user.role}
        pendingCount={summary.pendingApprovalCount}
        isSynced={isSynced}
        hasSyncError={error !== null}
        onSignOut={signOutUser}
      />

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
        {error ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-status-warn/40 bg-status-warn/10 px-4 py-3 text-sm text-amber-100"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle
                className="mt-0.5 h-4 w-4 shrink-0 text-status-warn"
                aria-hidden="true"
              />
              <div>
                <p className="font-semibold text-status-warn">
                  Interrupción en la sincronización en vivo de AWS AppSync
                </p>
                <p className="mt-0.5 text-xs text-slate-200">{error}</p>
              </div>
            </div>

            <button
              type="button"
              onClick={retrySync}
              className="inline-flex items-center gap-1.5 rounded-lg border border-status-warn/45 bg-surface px-3 py-1.5 text-xs font-semibold text-status-warn transition-colors hover:bg-surface-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/70"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Reintentar
            </button>
          </div>
        ) : null}

        {activeView === 'audit' ? (
          <>
            <KpiStrip summary={summary} isLoading={isLoading} />

            <section
              aria-labelledby="audit-workspace-heading"
              className="rounded-xl border border-border-subtle bg-surface p-6"
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-accent-cyan/30 bg-accent-cyan/10">
                    <FileText className="h-5 w-5 text-accent-cyan" aria-hidden="true" />
                  </div>
                  <div>
                    <h1
                      id="audit-workspace-heading"
                      className="text-base font-semibold text-slate-50"
                    >
                      Bandeja de Auditoría en Tiempo Real
                    </h1>
                    <p className="mt-1 text-sm text-slate-400">
                      Espacio preparado para el{' '}
                      <span className="font-medium text-slate-200">Lote 3B</span>: Zona de Carga S3,
                      Kit Demo 1-clic y Tabla en Tiempo Real con Drawer de detalle y flujo RBAC.
                    </p>
                  </div>
                </div>

                <span className="rounded-lg border border-border-strong bg-surface-elevated px-3 py-1.5 text-xs text-slate-300">
                  Permiso activo:{' '}
                  <span className="font-semibold text-slate-100">
                    {isFinanceApprover ? 'Aprobación y carga S3' : 'Carga y consulta'}
                  </span>
                </span>
              </div>

              <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="rounded-lg border border-border-strong bg-surface-elevated p-4">
                  <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
                    Documentos sincronizados (AppSync)
                  </p>
                  <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-50">
                    {documents.length}
                  </p>
                  <p className="mt-1 text-xs text-slate-400">
                    {isSynced
                      ? documents.length === 0
                        ? 'Sin documentos registrados aún en DynamoDB.'
                        : 'Suscripción activa sobre el modelo Document.'
                      : 'Conectando suscripción observeQuery() de Document...'}
                  </p>
                </div>

                <div className="rounded-lg border border-border-strong bg-surface-elevated p-4">
                  <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
                    Hallazgos de auditoría (AuditFinding)
                  </p>
                  <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-50">
                    {findings.length}
                  </p>
                  <p className="mt-1 text-xs text-slate-400">
                    {isSynced
                      ? findings.length === 0
                        ? 'Sin hallazgos de riesgo registrados aún.'
                        : 'Hallazgos sincronizados en tiempo real desde DynamoDB.'
                      : 'Conectando suscripción observeQuery() de AuditFinding...'}
                  </p>
                </div>
              </div>
            </section>
          </>
        ) : null}

        {activeView === 'copilot' ? (
          <section
            aria-labelledby="copilot-workspace-heading"
            className="rounded-xl border border-border-subtle bg-surface p-6"
          >
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-accent-indigo/35 bg-accent-indigo/15">
                  <Bot className="h-5 w-5 text-accent-indigo" aria-hidden="true" />
                </div>
                <div>
                  <h1
                    id="copilot-workspace-heading"
                    className="text-base font-semibold text-slate-50"
                  >
                    Copiloto Financiero y Contractual (Amazon Bedrock)
                  </h1>
                  <p className="mt-1 text-sm text-slate-400">
                    Panel preparado para el{' '}
                    <span className="font-medium text-slate-200">Lote 3C</span> (
                    <code className="font-mono text-xs text-accent-cyan">CopilotPanel</code>
                    ): consultas en lenguaje natural sobre contratos, sobrecobros y citas verificables.
                  </p>
                </div>
              </div>

              <div className="rounded-lg border border-border-strong bg-surface-elevated px-3.5 py-2 text-xs text-slate-300">
                Cartera sincronizada disponible:{' '}
                <span className="font-mono font-semibold tabular-nums text-accent-cyan">
                  {documents.length}
                </span>{' '}
                documentos
              </div>
            </div>
          </section>
        ) : null}

        {activeView === 'telemetry' ? (
          <section
            aria-labelledby="telemetry-workspace-heading"
            className="rounded-xl border border-border-subtle bg-surface p-6"
          >
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-status-ok/30 bg-status-ok/10">
                  <Activity className="h-5 w-5 text-status-ok" aria-hidden="true" />
                </div>
                <div>
                  <h1
                    id="telemetry-workspace-heading"
                    className="text-base font-semibold text-slate-50"
                  >
                    Telemetría AWS y Costos FinOps
                  </h1>
                  <p className="mt-1 text-sm text-slate-400">
                    Panel preparado para el{' '}
                    <span className="font-medium text-slate-200">Lote 3C</span> (
                    <code className="font-mono text-xs text-accent-cyan">AwsTelemetryView</code>
                    ): métricas de Model Routing (Nova Lite vs. Nova Pro), latencias y ahorro SHA-256.
                  </p>
                </div>
              </div>

              <div className="rounded-lg border border-border-strong bg-surface-elevated px-3.5 py-2 text-xs text-slate-300">
                Eventos reales sincronizados:{' '}
                <span className="font-mono font-semibold tabular-nums text-status-ok">
                  {telemetryMetrics.length}
                </span>{' '}
                en <code className="font-mono text-xs text-slate-200">TelemetryMetric</code>
              </div>
            </div>
          </section>
        ) : null}
      </main>
    </div>
  );
}

/**
 * Raíz de la aplicación con guard de autenticación Cognito y consola en vivo AppSync.
 */
export function App(): ReactElement {
  const { status, user, isFinanceApprover, signOutUser } = useAuth();

  if (status === 'loading') {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center bg-canvas px-4 font-sans text-slate-100">
        <div className="flex max-w-sm flex-col items-center gap-4 rounded-2xl border border-border-subtle bg-surface p-8 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-accent-cyan/30 bg-accent-cyan/10">
            <ShieldCheck className="h-6 w-6 text-accent-cyan" aria-hidden="true" />
          </div>
          <div className="flex items-center gap-2 text-sm font-medium text-slate-200">
            <Loader2 className="h-4 w-4 animate-spin text-accent-cyan" aria-hidden="true" />
            <span>Verificando sesión segura en Cognito...</span>
          </div>
          <p className="font-mono text-xs tabular-nums text-slate-400">
            DocOps Copilot · us-east-1
          </p>
        </div>
      </main>
    );
  }

  if (status === 'unauthenticated' || user === null) {
    return <LoginView />;
  }

  return (
    <AuthenticatedWorkspace
      user={user}
      isFinanceApprover={isFinanceApprover}
      signOutUser={signOutUser}
    />
  );
}
