import { useCallback, useMemo, useState, type ReactElement } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Play,
  RefreshCw,
  RotateCcw,
  UploadCloud,
  X,
} from 'lucide-react';
import { LoginView } from './components/auth/LoginView';
import { CopilotPanel } from './components/copilot/CopilotPanel';
import { KpiStrip } from './components/dashboard/KpiStrip';
import { DemoKitBanner } from './components/documents/DemoKitBanner';
import { DocumentDetailDrawer } from './components/documents/DocumentDetailDrawer';
import { DocumentPipelineTable } from './components/documents/DocumentPipelineTable';
import { ResetWorkspaceModal } from './components/documents/ResetWorkspaceModal';
import { UploadModal } from './components/documents/UploadModal';
import { DocOpsBrandMark } from './components/layout/DocOpsBrandMark';
import { WorkspaceShell } from './components/layout/WorkspaceShell';
import { AwsTelemetryView } from './components/observability/AwsTelemetryView';
import { useAuth, type AuthUser } from './contexts/AuthContext';
import { useDemoKitRunner } from './hooks/useDemoKitRunner';
import { useDocOpsData } from './hooks/useDocOpsData';
import { useDocumentUploadQueue } from './hooks/useDocumentUploadQueue';
import { extractExistingVendors } from './lib/documentBuilder';
import { computeFinOpsKpis } from './lib/kpiMetrics';
import type { DocOpsActiveView } from './lib/types';
import { executeWorkspaceReset, formatResetSummaryMessage } from './lib/workspaceReset';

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
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [isResetModalOpen, setIsResetModalOpen] = useState(false);
  const [isResettingWorkspace, setIsResettingWorkspace] = useState(false);
  const [resetNotice, setResetNotice] = useState<string | null>(null);
  const [resetError, setResetError] = useState<string | null>(null);
  const [workspaceResetVersion, setWorkspaceResetVersion] = useState(0);

  const {
    documents,
    findings,
    telemetryMetrics,
    isSynced,
    isLoading,
    error,
    retrySync,
  } = useDocOpsData(true);

  const demoRunner = useDemoKitRunner(user.email, documents);
  const uploadQueue = useDocumentUploadQueue(user.email);

  const summary = useMemo(
    () =>
      computeFinOpsKpis({
        documents,
        findings,
        telemetryMetrics,
      }),
    [documents, findings, telemetryMetrics],
  );

  const existingVendors = useMemo(
    () => extractExistingVendors(documents),
    [documents],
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

  const performWorkspaceReset = useCallback(
    async (options?: { readonly clearDemoBanner?: boolean }): Promise<void> => {
      setIsResettingWorkspace(true);
      setResetError(null);
      setResetNotice(null);

      try {
        const summary = await executeWorkspaceReset();
        setSelectedDocumentId(null);
        uploadQueue.clearCompleted();

        if (options?.clearDemoBanner !== false) {
          demoRunner.cancelPreflight();
          demoRunner.dismissBanner();
        }

        try {
          window.localStorage.removeItem(`docops_copilot_session_id:${user.userId}`);
        } catch {
          // Ignorar restricciones de almacenamiento local del navegador.
        }

        setWorkspaceResetVersion((prev) => prev + 1);
        setResetNotice(formatResetSummaryMessage(summary));
        setIsResetModalOpen(false);
      } catch (err: unknown) {
        const message =
          err instanceof Error ? err.message : 'No se pudo reiniciar el entorno en AWS.';
        setResetError(message);
        throw err;
      } finally {
        setIsResettingWorkspace(false);
      }
    },
    [demoRunner, uploadQueue, user.userId],
  );

  const handleConfirmModalReset = useCallback(async (): Promise<void> => {
    try {
      await performWorkspaceReset({ clearDemoBanner: true });
    } catch {
      // El mensaje queda visible dentro de ResetWorkspaceModal.
    }
  }, [performWorkspaceReset]);

  const handleResetAndRunDemo = useCallback(async (): Promise<void> => {
    await demoRunner.confirmPreflightAfterReset(async () => {
      await performWorkspaceReset({ clearDemoBanner: false });
    });
  }, [demoRunner, performWorkspaceReset]);

  const canResetWorkspace = documents.length > 0 || telemetryMetrics.length > 0;

  return (
    <WorkspaceShell
      activeView={activeView}
      onSelectView={setActiveView}
      userEmail={user.email}
      role={user.role}
      pendingCount={summary.pendingApprovalCount}
      isSynced={isSynced}
      hasSyncError={error !== null}
      onRetrySync={retrySync}
      onSignOut={signOutUser}
    >
      <div className="space-y-5">
        {error ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-status-critical/35 bg-status-critical/10 px-4 py-3 text-sm text-rose-100"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle
                className="mt-0.5 h-4 w-4 shrink-0 text-status-critical"
                aria-hidden="true"
              />
              <div>
                <p className="font-semibold text-rose-200">
                  Interrupción en la sincronización en vivo de AWS AppSync
                </p>
                <p className="mt-0.5 text-xs text-slate-200">{error}</p>
              </div>
            </div>

            <button
              type="button"
              onClick={retrySync}
              className="finops-press inline-flex shrink-0 items-center gap-1.5 rounded-md border border-status-critical/40 bg-surface px-3 py-1.5 text-xs font-semibold text-rose-200 hover:bg-surface-elevated cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reintentar</span>
            </button>
          </div>
        ) : null}

        {activeView === 'audit' ? (
          <div className="space-y-5">
            {/* Encabezado editorial Audit-First */}
            <header
              aria-labelledby="audit-view-heading"
              className="flex flex-wrap items-start justify-between gap-3"
            >
              <div>
                <h1
                  id="audit-view-heading"
                  className="text-lg font-semibold tracking-tight text-slate-50 sm:text-xl"
                >
                  Auditoría Financiera y Contractual
                </h1>
                <p className="mt-0.5 text-sm text-slate-400">
                  Detección de sobrecobros, deduplicación SHA-256 y aprobaciones RBAC en tiempo real.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {canResetWorkspace ? (
                  <button
                    type="button"
                    disabled={demoRunner.isLocked || isResettingWorkspace}
                    onClick={() => {
                      setResetError(null);
                      setIsResetModalOpen(true);
                    }}
                    className="finops-press inline-flex h-9 items-center gap-1.5 rounded-md border border-border-strong bg-surface px-3 text-xs font-medium text-slate-300 hover:border-status-critical/50 hover:text-rose-200 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                    <span>Reiniciar entorno</span>
                  </button>
                ) : null}

                <button
                  type="button"
                  onClick={() => setIsUploadModalOpen(true)}
                  className="finops-press inline-flex h-9 items-center gap-1.5 rounded-md border border-border-strong bg-surface px-3.5 text-xs font-semibold text-slate-100 hover:border-accent-cyan/50 hover:text-white cursor-pointer"
                >
                  <UploadCloud className="h-4 w-4 text-accent-cyan" aria-hidden="true" />
                  <span>Cargar documento</span>
                  {uploadQueue.activeUploadCount > 0 ? (
                    <span className="font-mono-nums text-accent-cyan">
                      ({uploadQueue.activeUploadCount})
                    </span>
                  ) : null}
                </button>

                <button
                  type="button"
                  disabled={demoRunner.isLocked || isResettingWorkspace}
                  aria-busy={demoRunner.isRunning}
                  onClick={() => {
                    setResetNotice(null);
                    void demoRunner.startDemo();
                  }}
                  className="finops-press inline-flex h-9 items-center gap-1.5 rounded-md bg-accent-indigo px-3.5 text-xs font-semibold text-white hover:bg-indigo-500 cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {demoRunner.isRunning ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      <span>Ejecutando demo...</span>
                    </>
                  ) : (
                    <>
                      <Play className="h-4 w-4" aria-hidden="true" />
                      <span>Escenario Demo (3 archivos)</span>
                    </>
                  )}
                </button>
              </div>
            </header>

            {resetNotice ? (
              <div
                role="status"
                className="flex items-center justify-between gap-3 rounded-lg border border-status-ok/35 bg-status-ok/10 px-4 py-2.5 text-xs text-emerald-100"
              >
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-status-ok" aria-hidden="true" />
                  <span>{resetNotice}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setResetNotice(null)}
                  aria-label="Ocultar notificación de reinicio"
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-emerald-200/80 hover:bg-status-ok/15 hover:text-white cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            ) : null}

            <KpiStrip summary={summary} isLoading={isLoading} />

            <DemoKitBanner
              runner={demoRunner}
              onResetAndRunDemo={handleResetAndRunDemo}
              isResetting={isResettingWorkspace}
            />

            {!isUploadModalOpen && uploadQueue.activeUploadCount > 0 ? (
              <div
                role="status"
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-accent-cyan/35 bg-accent-cyan/10 px-4 py-2.5 text-xs text-sky-100"
              >
                <div className="flex items-center gap-2">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-accent-cyan" aria-hidden="true" />
                  <span>
                    Subiendo{' '}
                    <span className="font-mono-nums font-semibold">
                      {uploadQueue.activeUploadCount}
                    </span>{' '}
                    {uploadQueue.activeUploadCount === 1 ? 'archivo' : 'archivos'} a Amazon S3...
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsUploadModalOpen(true)}
                  className="font-semibold text-accent-cyan hover:underline cursor-pointer"
                >
                  Ver cola de carga
                </button>
              </div>
            ) : null}

            <DocumentPipelineTable
              documents={documents}
              findings={findings}
              isLoading={isLoading}
              isSynced={isSynced}
              selectedDocumentId={selectedDocumentId}
              onSelectDocument={openDocument}
              onOpenUpload={() => setIsUploadModalOpen(true)}
              onStartDemo={() => {
                void demoRunner.startDemo();
              }}
              isDemoRunning={demoRunner.isLocked}
            />
          </div>
        ) : null}

        {activeView === 'copilot' ? (
          <CopilotPanel
            key={workspaceResetVersion}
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
      </div>

      <UploadModal
        isOpen={isUploadModalOpen}
        onClose={() => setIsUploadModalOpen(false)}
        queueItems={uploadQueue.queueItems}
        hasClearableItems={uploadQueue.hasClearableItems}
        existingVendors={existingVendors}
        onEnqueueFiles={uploadQueue.enqueueFiles}
        onEnqueueGeneratedFile={uploadQueue.enqueueGeneratedFile}
        onClearCompleted={uploadQueue.clearCompleted}
      />

      <ResetWorkspaceModal
        isOpen={isResetModalOpen}
        isResetting={isResettingWorkspace}
        errorMessage={resetError}
        onConfirmReset={handleConfirmModalReset}
        onClose={() => {
          if (!isResettingWorkspace) {
            setIsResetModalOpen(false);
          }
        }}
      />

      <DocumentDetailDrawer
        document={selectedDocument}
        documents={documents}
        findings={findings}
        role={user.role}
        onClose={closeDocument}
        onOpenDocument={openDocument}
      />
    </WorkspaceShell>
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
        <div className="finops-card flex w-full max-w-sm flex-col items-center gap-4 p-8 text-center">
          <DocOpsBrandMark className="h-8 w-8" />
          <div className="flex items-center gap-2 text-sm font-medium text-slate-100">
            <Loader2 className="h-4 w-4 animate-spin text-accent-cyan" aria-hidden="true" />
            <span>Verificando sesión segura en Cognito...</span>
          </div>
          <p className="font-mono text-xs text-slate-400">DocOps Copilot · us-east-1</p>
        </div>
      </main>
    );
  }

  if (status === 'unauthenticated' || user === null) {
    return <LoginView />;
  }

  return <AuthenticatedWorkspace user={user} signOutUser={signOutUser} />;
}
