import { useCallback, useMemo, useState, type ReactElement } from 'react';
import {
  AlertTriangle,
  Loader2,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { LoginView } from './components/auth/LoginView';
import { CopilotPanel } from './components/copilot/CopilotPanel';
import { KpiStrip } from './components/dashboard/KpiStrip';
import { DemoKitButton } from './components/documents/DemoKitButton';
import { DocumentDetailDrawer } from './components/documents/DocumentDetailDrawer';
import { DocumentPipelineTable } from './components/documents/DocumentPipelineTable';
import { UploadZone } from './components/documents/UploadZone';
import { FinOpsHeader } from './components/layout/FinOpsHeader';
import { AwsTelemetryView } from './components/observability/AwsTelemetryView';
import { useAuth, type AuthUser } from './contexts/AuthContext';
import { useDocOpsData } from './hooks/useDocOpsData';
import { computeFinOpsKpis } from './lib/kpiMetrics';
import type { DocOpsActiveView } from './lib/types';

interface AuthenticatedWorkspaceProps {
  readonly user: AuthUser;
  readonly signOutUser: () => Promise<void>;
}

function AuthenticatedWorkspace({
  user,
  signOutUser,
}: AuthenticatedWorkspaceProps): ReactElement {
  const [activeView, setActiveView] = useState<DocOpsActiveView>('audit');
  const [selectedDocumentId, setSelectedDocumentId] = useState<string | null>(null);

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

  const selectedDocument = useMemo(
    () =>
      selectedDocumentId
        ? documents.find((doc) => doc.id === selectedDocumentId) ?? null
        : null,
    [documents, selectedDocumentId],
  );

  const openDocument = useCallback((documentId: string) => {
    setSelectedDocumentId(documentId);
  }, []);

  const closeDocument = useCallback(() => {
    setSelectedDocumentId(null);
  }, []);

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
              aria-label="Carga documental y escenario de demostración"
              className="grid grid-cols-1 gap-6 lg:grid-cols-5"
            >
              <div className="lg:col-span-3">
                <UploadZone uploadedByEmail={user.email} />
              </div>
              <div className="lg:col-span-2">
                <DemoKitButton uploadedByEmail={user.email} documents={documents} />
              </div>
            </section>

            <DocumentPipelineTable
              documents={documents}
              findings={findings}
              isLoading={isLoading}
              isSynced={isSynced}
              selectedDocumentId={selectedDocumentId}
              onSelectDocument={openDocument}
            />
          </>
        ) : null}

        {activeView === 'copilot' ? (
          <CopilotPanel
            userId={user.userId}
            documents={documents}
            onOpenDocument={openDocument}
          />
        ) : null}

        {activeView === 'telemetry' ? (
          <AwsTelemetryView
            telemetryMetrics={telemetryMetrics}
            documents={documents}
            isLoading={isLoading}
            isSynced={isSynced}
          />
        ) : null}
      </main>

      <DocumentDetailDrawer
        document={selectedDocument}
        documents={documents}
        findings={findings}
        role={user.role}
        onClose={closeDocument}
        onOpenDocument={openDocument}
      />
    </div>
  );
}

/**
 * Raíz de la aplicación con guard de autenticación Cognito y consola en vivo AppSync.
 */
export function App(): ReactElement {
  const { status, user, signOutUser } = useAuth();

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

  return <AuthenticatedWorkspace user={user} signOutUser={signOutUser} />;
}
