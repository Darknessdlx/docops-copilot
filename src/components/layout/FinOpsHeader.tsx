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
    label: 'Auditoría',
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
  const compactRoleLabel = isFinanceApprover ? 'Aprobador Finanzas' : 'Operador';
  const fullRoleLabel = getRoleLabel(role);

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
    <header className="sticky top-0 z-30 border-b border-border-subtle bg-[#0B1120]/85 backdrop-blur-md">
      <div className="mx-auto flex w-full max-w-[1440px] flex-wrap items-center justify-between gap-x-3 gap-y-2.5 px-4 py-2.5 sm:px-6 lg:h-14 lg:flex-nowrap lg:py-0">
        {/* Marca izquierda */}
        <div className="order-1 flex shrink-0 items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-accent-indigo/35 bg-accent-indigo/15">
            <Layers className="h-4 w-4 text-accent-indigo" aria-hidden="true" />
          </div>
          <div className="flex items-center gap-2">
            <span className="whitespace-nowrap text-sm font-semibold tracking-tight text-slate-50">
              DocOps Copilot
            </span>
            <span className="hidden whitespace-nowrap rounded-md border border-border-strong bg-surface-elevated px-2 py-0.5 font-mono-nums text-[11px] font-medium text-accent-cyan sm:inline-flex">
              us-east-1
            </span>
          </div>
        </div>

        {/* Navegación principal (fila 2 en < lg, centrada en lg+) */}
        <nav
          aria-label="Navegación principal"
          className="order-3 flex w-full flex-nowrap items-center gap-1 overflow-x-auto rounded-lg border border-border-subtle bg-surface/90 p-1 lg:order-2 lg:w-auto lg:shrink-0 lg:overflow-visible"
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
                className={`inline-flex flex-1 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer lg:flex-initial xl:px-3 ${
                  isActive
                    ? 'border-border-strong bg-surface-elevated text-slate-50'
                    : 'border-transparent text-slate-400 hover:bg-surface-elevated/60 hover:text-slate-100'
                }`}
              >
                <Icon
                  className={`h-3.5 w-3.5 shrink-0 ${
                    isActive ? 'text-accent-cyan' : 'text-slate-400'
                  }`}
                  aria-hidden="true"
                />
                <span className="whitespace-nowrap">{tab.label}</span>
                {showPendingBadge ? (
                  <span
                    className="inline-flex min-w-4 items-center justify-center rounded-full border border-status-warn/40 bg-status-warn/15 px-1.5 py-0.5 font-mono-nums text-[10px] font-semibold leading-none text-status-warn"
                    aria-label={`${pendingCount} pendientes de aprobación`}
                  >
                    {pendingCount}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>

        {/* Controles derechos */}
        <div className="order-2 flex shrink-0 items-center gap-2 lg:order-3">
          {hasSyncError ? (
            <span
              title="Error en la sincronización en vivo con AWS AppSync"
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-status-critical/35 bg-status-critical/10 px-2.5 py-1 text-xs font-medium text-rose-300"
            >
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-status-critical" aria-hidden="true" />
              <span className="hidden sm:inline">Error AppSync</span>
            </span>
          ) : isSynced ? (
            <span
              title="Sincronizado en vivo con AWS AppSync"
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-status-ok/30 bg-status-ok/10 px-2.5 py-1 text-xs font-medium text-status-ok"
            >
              <span
                className="h-2 w-2 shrink-0 rounded-full bg-status-ok motion-safe:animate-pulse"
                aria-hidden="true"
              />
              <span className="hidden sm:inline">En vivo</span>
            </span>
          ) : (
            <span
              title="Sincronizando con AWS AppSync"
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-accent-cyan/30 bg-accent-cyan/10 px-2.5 py-1 text-xs font-medium text-accent-cyan"
            >
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
              <span className="hidden sm:inline">Sincronizando</span>
            </span>
          )}

          <span
            title={fullRoleLabel}
            className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 py-1 text-xs font-medium ${
              isFinanceApprover
                ? 'border-accent-indigo/35 bg-accent-indigo/15 text-indigo-200'
                : 'border-accent-cyan/30 bg-accent-cyan/10 text-sky-200'
            }`}
          >
            {isFinanceApprover ? (
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-indigo-300" aria-hidden="true" />
            ) : (
              <UserCheck className="h-3.5 w-3.5 shrink-0 text-accent-cyan" aria-hidden="true" />
            )}
            <span className="whitespace-nowrap">{compactRoleLabel}</span>
          </span>

          <span
            className="hidden max-w-[170px] truncate text-xs text-slate-400 xl:inline-block"
            title={userEmail}
          >
            {userEmail}
          </span>

          <button
            type="button"
            disabled={isSigningOut}
            onClick={() => {
              void handleSignOutClick();
            }}
            aria-label="Cerrar sesión"
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-border-strong bg-surface-elevated px-2.5 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-slate-500 hover:text-white cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSigningOut ? (
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-accent-cyan" aria-hidden="true" />
            ) : (
              <LogOut className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
            )}
            <span className="hidden whitespace-nowrap sm:inline">
              {isSigningOut ? 'Cerrando...' : 'Cerrar sesión'}
            </span>
          </button>
        </div>
      </div>
    </header>
  );
}
