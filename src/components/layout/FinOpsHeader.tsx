import { useState, type ReactElement } from 'react';
import {
  Activity,
  AlertTriangle,
  Bot,
  ClipboardCheck,
  Layers,
  Loader2,
  LogOut,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { getRoleLabel } from '../../lib/formatters';
import type { DocOpsActiveView, DocOpsRole } from '../../lib/types';

export interface FinOpsHeaderProps {
  readonly activeView: DocOpsActiveView;
  readonly onSelectView: (view: DocOpsActiveView) => void;
  readonly userEmail: string;
  readonly role: DocOpsRole;
  readonly pendingCount: number;
  readonly isSynced: boolean;
  readonly hasSyncError: boolean;
  readonly onSignOut: () => Promise<void> | void;
}

interface NavTabItem {
  readonly id: DocOpsActiveView;
  readonly label: string;
  readonly icon: typeof ClipboardCheck;
}

const NAV_TABS: readonly NavTabItem[] = [
  {
    id: 'audit',
    label: 'Bandeja de Auditoría',
    icon: ClipboardCheck,
  },
  {
    id: 'copilot',
    label: 'Copiloto IA',
    icon: Bot,
  },
  {
    id: 'telemetry',
    label: 'Telemetría AWS',
    icon: Activity,
  },
];

/**
 * Barra superior ejecutiva Dark Cloud/FinOps con navegación principal, estado AppSync y rol RBAC.
 */
export function FinOpsHeader({
  activeView,
  onSelectView,
  userEmail,
  role,
  pendingCount,
  isSynced,
  hasSyncError,
  onSignOut,
}: FinOpsHeaderProps): ReactElement {
  const [isSigningOut, setIsSigningOut] = useState(false);

  const isFinanceApprover = role === 'FINANCE_APPROVER';
  const roleLabel = getRoleLabel(role);

  const handleSignOutClick = async () => {
    if (isSigningOut) {
      return;
    }
    setIsSigningOut(true);
    try {
      await onSignOut();
    } finally {
      setIsSigningOut(false);
    }
  };

  return (
    <header className="sticky top-0 z-30 border-b border-border-subtle bg-surface/95 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-3 sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:gap-4 lg:px-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-accent-indigo/35 bg-accent-indigo/15">
              <Layers className="h-5 w-5 text-accent-indigo" aria-hidden="true" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-base font-semibold tracking-tight text-slate-50">
                  DocOps Copilot
                </span>
                <span className="rounded-md border border-border-strong bg-surface-elevated px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-accent-cyan">
                  us-east-1
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Auditoría Financiera y Contractual PyME
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 lg:hidden">
            {hasSyncError ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-status-warn/35 bg-status-warn/10 px-2.5 py-1 text-xs font-medium text-status-warn">
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                Error AppSync
              </span>
            ) : isSynced ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-status-ok/35 bg-status-ok/10 px-2.5 py-1 text-xs font-medium text-status-ok">
                <span
                  className="h-2 w-2 rounded-full bg-status-ok motion-safe:animate-pulse"
                  aria-hidden="true"
                />
                En vivo · AppSync
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-accent-cyan/35 bg-accent-cyan/10 px-2.5 py-1 text-xs font-medium text-accent-cyan">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                Sincronizando...
              </span>
            )}
          </div>
        </div>

        <nav
          aria-label="Navegación principal"
          className="flex flex-wrap items-center gap-1.5 rounded-xl border border-border-subtle bg-canvas/80 p-1"
        >
          {NAV_TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeView === tab.id;
            const showPendingBadge = tab.id === 'audit' && pendingCount > 0;

            return (
              <button
                key={tab.id}
                type="button"
                aria-current={isActive ? 'page' : undefined}
                onClick={() => onSelectView(tab.id)}
                className={`inline-flex flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/70 sm:flex-initial sm:text-sm ${
                  isActive
                    ? 'border border-accent-cyan/35 bg-surface-elevated text-slate-50 shadow-sm'
                    : 'border border-transparent text-slate-400 hover:bg-surface-elevated/60 hover:text-slate-100'
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    isActive ? 'text-accent-cyan' : 'text-slate-400'
                  }`}
                  aria-hidden="true"
                />
                <span className="whitespace-nowrap">{tab.label}</span>
                {showPendingBadge ? (
                  <span
                    className="inline-flex min-w-5 items-center justify-center rounded-full border border-status-warn/40 bg-status-warn/15 px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-status-warn"
                    aria-label={`${pendingCount} pendientes de aprobación`}
                  >
                    {pendingCount}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>

        <div className="flex flex-wrap items-center justify-between gap-2.5 lg:justify-end">
          <div className="hidden items-center lg:flex">
            {hasSyncError ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-status-warn/35 bg-status-warn/10 px-2.5 py-1 text-xs font-medium text-status-warn">
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                Error AppSync
              </span>
            ) : isSynced ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-status-ok/35 bg-status-ok/10 px-2.5 py-1 text-xs font-medium text-status-ok">
                <span
                  className="h-2 w-2 rounded-full bg-status-ok motion-safe:animate-pulse"
                  aria-hidden="true"
                />
                En vivo · AppSync
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-accent-cyan/35 bg-accent-cyan/10 px-2.5 py-1 text-xs font-medium text-accent-cyan">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                Sincronizando...
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                isFinanceApprover
                  ? 'border-accent-indigo/40 bg-accent-indigo/15 text-indigo-200'
                  : 'border-accent-cyan/35 bg-accent-cyan/10 text-sky-200'
              }`}
            >
              {isFinanceApprover ? (
                <ShieldCheck className="h-3.5 w-3.5 text-accent-indigo" aria-hidden="true" />
              ) : (
                <UserCheck className="h-3.5 w-3.5 text-accent-cyan" aria-hidden="true" />
              )}
              <span>{roleLabel}</span>
            </span>

            <span
              className="max-w-[180px] truncate rounded-lg border border-border-subtle bg-surface-elevated px-2.5 py-1 text-xs text-slate-300 sm:max-w-[220px]"
              title={userEmail}
            >
              {userEmail}
            </span>
          </div>

          <button
            type="button"
            disabled={isSigningOut}
            onClick={() => {
              void handleSignOutClick();
            }}
            aria-label="Cerrar sesión"
            className="inline-flex items-center gap-1.5 rounded-lg border border-border-strong bg-surface-elevated px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-slate-500 hover:bg-slate-800 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/70 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSigningOut ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-accent-cyan" aria-hidden="true" />
            ) : (
              <LogOut className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
            )}
            <span>{isSigningOut ? 'Cerrando...' : 'Cerrar sesión'}</span>
          </button>
        </div>
      </div>
    </header>
  );
}
