import {
  useEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import {
  Activity,
  AlertTriangle,
  Bot,
  ClipboardCheck,
  Loader2,
  LogOut,
  Menu,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import { getRoleLabel } from '../../lib/formatters';
import type { DocOpsActiveView, DocOpsRole } from '../../lib/types';
import { DocOpsBrandMark } from './DocOpsBrandMark';

export interface WorkspaceShellProps {
  readonly activeView: DocOpsActiveView;
  readonly onSelectView: (view: DocOpsActiveView) => void;
  readonly userEmail: string;
  readonly role: DocOpsRole;
  readonly pendingCount: number;
  readonly isSynced: boolean;
  readonly hasSyncError: boolean;
  readonly onRetrySync: () => void;
  readonly onSignOut: () => Promise<void> | void;
  readonly children: ReactNode;
}

interface NavItem {
  readonly id: DocOpsActiveView;
  readonly label: string;
  readonly icon: typeof ClipboardCheck;
}

const NAV_ITEMS: readonly NavItem[] = [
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

function getActiveViewLabel(activeView: DocOpsActiveView): string {
  return NAV_ITEMS.find((item) => item.id === activeView)?.label ?? 'Auditoría';
}

/**
 * Shell ejecutivo Ruled T-Frame con sidebar izquierdo fijo en desktop y menú deslizable en móvil/tablet.
 */
export function WorkspaceShell({
  activeView,
  onSelectView,
  userEmail,
  role,
  pendingCount,
  isSynced,
  hasSyncError,
  onRetrySync,
  onSignOut,
  children,
}: WorkspaceShellProps): ReactElement {
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const mobileCloseBtnRef = useRef<HTMLButtonElement | null>(null);
  const mobileMenuBtnRef = useRef<HTMLButtonElement | null>(null);

  const isFinanceApprover = role === 'FINANCE_APPROVER';
  const compactRoleLabel = isFinanceApprover ? 'Aprobador Finanzas' : 'Operador';
  const fullRoleLabel = getRoleLabel(role);

  useEffect(() => {
    if (!isMobileNavOpen) {
      return;
    }

    const dom = window.document;
    const prevOverflow = dom.body.style.overflow;
    dom.body.style.overflow = 'hidden';

    const frameId = window.requestAnimationFrame(() => {
      mobileCloseBtnRef.current?.focus();
    });

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setIsMobileNavOpen(false);
        mobileMenuBtnRef.current?.focus();
      }
    };

    dom.addEventListener('keydown', handleKeyDown);
    return () => {
      window.cancelAnimationFrame(frameId);
      dom.body.style.overflow = prevOverflow;
      dom.removeEventListener('keydown', handleKeyDown);
    };
  }, [isMobileNavOpen]);

  const handleSelectNav = (view: DocOpsActiveView): void => {
    onSelectView(view);
    setIsMobileNavOpen(false);
  };

  const handleSignOutClick = async (): Promise<void> => {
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

  const renderSidebarContent = (showCloseButton: boolean): ReactElement => (
    <div className="flex h-full flex-col bg-canvas">
      {/* Identidad del producto */}
      <div className="flex items-center justify-between gap-2 border-b border-border-subtle px-4 py-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <DocOpsBrandMark className="h-6 w-6 shrink-0" />
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold tracking-tight text-slate-50">
              DocOps Copilot
            </p>
            <p className="truncate font-mono text-[11px] text-slate-400">
              Amplify · us-east-1
            </p>
          </div>
        </div>

        {showCloseButton ? (
          <button
            ref={mobileCloseBtnRef}
            type="button"
            onClick={() => {
              setIsMobileNavOpen(false);
              mobileMenuBtnRef.current?.focus();
            }}
            aria-label="Cerrar menú de navegación"
            className="finops-press inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-border-strong bg-surface text-slate-300 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        ) : null}
      </div>

      {/* Navegación principal */}
      <nav aria-label="Navegación principal" className="flex-1 space-y-1 px-2.5 py-3">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeView === item.id;
          const showPending = item.id === 'audit' && pendingCount > 0;

          return (
            <button
              key={item.id}
              type="button"
              aria-current={isActive ? 'page' : undefined}
              onClick={() => handleSelectNav(item.id)}
              className={`finops-press flex h-9 w-full items-center justify-between gap-2.5 rounded-md px-2.5 text-sm font-medium cursor-pointer ${
                isActive
                  ? 'bg-surface-elevated text-slate-50'
                  : 'text-slate-400 hover:bg-surface hover:text-slate-100'
              }`}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <Icon
                  strokeWidth={1.75}
                  className={`h-4 w-4 shrink-0 ${
                    isActive ? 'text-accent-cyan' : 'text-slate-400'
                  }`}
                  aria-hidden="true"
                />
                <span className="truncate">{item.label}</span>
              </span>

              {showPending ? (
                <span
                  aria-label={`${pendingCount} pendientes de aprobación`}
                  className="font-mono-nums text-xs font-semibold text-status-warn"
                >
                  {pendingCount}
                </span>
              ) : null}
            </button>
          );
        })}
      </nav>

      {/* Pie operativo: AppSync + RBAC + Sesión */}
      <div className="space-y-2.5 border-t border-border-subtle p-3">
        <div className="flex items-center justify-between gap-2 px-1 text-xs">
          {hasSyncError ? (
            <>
              <span className="inline-flex items-center gap-1.5 text-rose-300">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-status-critical" aria-hidden="true" />
                <span>Error AppSync</span>
              </span>
              <button
                type="button"
                onClick={onRetrySync}
                className="finops-press inline-flex items-center gap-1 text-xs font-medium text-accent-cyan hover:underline cursor-pointer"
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                <span>Reintentar</span>
              </button>
            </>
          ) : isSynced ? (
            <span className="inline-flex items-center gap-2 text-slate-300">
              <span
                className="h-2 w-2 shrink-0 rounded-full bg-status-ok"
                aria-hidden="true"
              />
              <span>AppSync en vivo</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-2 text-sky-300">
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
              <span>Sincronizando...</span>
            </span>
          )}
        </div>

        <div
          title={fullRoleLabel}
          className="rounded-md border border-border-subtle bg-surface px-2.5 py-2"
        >
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-100">
            {isFinanceApprover ? (
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-accent-indigo" aria-hidden="true" />
            ) : (
              <UserCheck className="h-3.5 w-3.5 shrink-0 text-accent-cyan" aria-hidden="true" />
            )}
            <span className="truncate">{compactRoleLabel}</span>
          </div>
          <p className="mt-0.5 truncate text-xs text-slate-400" title={userEmail}>
            {userEmail}
          </p>
        </div>

        <button
          type="button"
          disabled={isSigningOut}
          onClick={() => {
            void handleSignOutClick();
          }}
          className="finops-press flex h-8 w-full items-center justify-center gap-1.5 rounded-md border border-border-strong bg-surface text-xs font-medium text-slate-200 hover:border-slate-500 hover:text-white cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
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
  );

  return (
    <div className="min-h-screen bg-canvas font-sans text-slate-100 lg:flex">
      {/* Sidebar fijo en desktop */}
      <aside className="hidden lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-[228px] lg:shrink-0 lg:flex-col lg:border-r lg:border-border-subtle">
        {renderSidebarContent(false)}
      </aside>

      {/* Topbar compacta en móvil/tablet */}
      <header className="sticky top-0 z-30 flex h-12 items-center justify-between border-b border-border-subtle bg-canvas px-4 lg:hidden">
        <div className="flex min-w-0 items-center gap-2">
          <button
            ref={mobileMenuBtnRef}
            type="button"
            onClick={() => setIsMobileNavOpen(true)}
            aria-label="Abrir menú de navegación"
            aria-expanded={isMobileNavOpen}
            className="finops-press -ml-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-slate-300 hover:bg-surface hover:text-white cursor-pointer"
          >
            <Menu className="h-5 w-5" aria-hidden="true" />
          </button>

          <DocOpsBrandMark className="h-5 w-5 shrink-0" />
          <span className="truncate text-sm font-semibold text-slate-50">DocOps Copilot</span>
          <span className="text-slate-500" aria-hidden="true">/</span>
          <span className="truncate text-xs font-medium text-slate-300">
            {getActiveViewLabel(activeView)}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {pendingCount > 0 ? (
            <span className="font-mono-nums text-xs font-semibold text-status-warn">
              {pendingCount} pend.
            </span>
          ) : null}

          {hasSyncError ? (
            <button
              type="button"
              onClick={onRetrySync}
              aria-label="Reintentar sincronización con AppSync"
              className="inline-flex items-center gap-1 rounded-md border border-status-critical/40 bg-status-critical/10 px-2 py-1 text-xs font-medium text-rose-300 cursor-pointer"
            >
              <AlertTriangle className="h-3.5 w-3.5 text-status-critical" aria-hidden="true" />
              <span>Error</span>
            </button>
          ) : (
            <span
              title={isSynced ? 'AppSync en vivo' : 'Sincronizando'}
              className="inline-flex items-center gap-1.5 text-xs text-slate-300"
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  isSynced ? 'bg-status-ok' : 'bg-accent-cyan'
                }`}
                aria-hidden="true"
              />
              <span className="hidden sm:inline">{isSynced ? 'En vivo' : 'Sinc.'}</span>
            </span>
          )}
        </div>
      </header>

      {/* Drawer de navegación móvil */}
      {isMobileNavOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            aria-hidden="true"
            onClick={() => setIsMobileNavOpen(false)}
            className="fixed inset-0 bg-canvas/85"
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Menú principal"
            className="drawer-sheet relative z-10 h-full w-72 max-w-[82vw] border-r border-border-strong bg-canvas"
          >
            {renderSidebarContent(true)}
          </aside>
        </div>
      ) : null}

      {/* Área principal fluida */}
      <div className="min-w-0 flex-1 bg-canvas">
        <main className="mx-auto w-full max-w-[1380px] px-4 py-5 sm:px-6 lg:px-8 lg:py-6">
          {children}
        </main>
      </div>
    </div>
  );
}
