import { useEffect, useRef, useState, type ReactElement } from 'react';
import { AlertTriangle, Loader2, RotateCcw, ShieldCheck, X } from 'lucide-react';

export interface ResetWorkspaceModalProps {
  readonly isOpen: boolean;
  readonly isResetting: boolean;
  readonly errorMessage: string | null;
  readonly onConfirmReset: () => Promise<void> | void;
  readonly onClose: () => void;
}

/**
 * Modal accesible para confirmar la limpieza real de DynamoDB y S3 en el entorno activo.
 */
export function ResetWorkspaceModal({
  isOpen,
  isResetting,
  errorMessage,
  onConfirmReset,
  onClose,
}: ResetWorkspaceModalProps): ReactElement | null {
  const [shouldRender, setShouldRender] = useState(isOpen);
  const [isVisible, setIsVisible] = useState(false);

  const cancelButtonRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusedRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setShouldRender(true);
      const frame = window.requestAnimationFrame(() => {
        setIsVisible(true);
      });
      return () => window.cancelAnimationFrame(frame);
    }

    setIsVisible(false);
    if (!shouldRender) {
      return undefined;
    }

    const timer = window.setTimeout(() => {
      setShouldRender(false);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [isOpen, shouldRender]);

  useEffect(() => {
    if (!isOpen) {
      const previous = previousFocusedRef.current;
      previousFocusedRef.current = null;
      if (previous && previous.isConnected) {
        previous.focus();
      }
      return;
    }

    const dom = window.document;
    previousFocusedRef.current =
      dom.activeElement instanceof HTMLElement ? dom.activeElement : null;
    const prevOverflow = dom.body.style.overflow;
    dom.body.style.overflow = 'hidden';

    const frame = window.requestAnimationFrame(() => {
      cancelButtonRef.current?.focus();
    });

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !isResetting) {
        event.preventDefault();
        onClose();
      }
    };

    dom.addEventListener('keydown', handleKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      dom.body.style.overflow = prevOverflow;
      dom.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, isResetting, onClose]);

  if (!shouldRender) {
    return null;
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        aria-hidden="true"
        onClick={() => {
          if (!isResetting) {
            onClose();
          }
        }}
        className={`modal-backdrop fixed inset-0 bg-canvas/80 ${
          isVisible ? 'opacity-100' : 'opacity-0'
        }`}
      />

      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="reset-workspace-heading"
        data-state={isVisible ? 'open' : 'closed'}
        className="modal-sheet relative z-10 w-full max-w-md overflow-hidden rounded-xl border border-border-strong bg-surface shadow-2xl shadow-black/50"
      >
        <header className="flex items-start justify-between gap-3 border-b border-border-subtle px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-status-critical/35 bg-status-critical/12 text-status-critical">
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <h2 id="reset-workspace-heading" className="text-sm font-semibold text-slate-50">
                Reiniciar entorno desde cero
              </h2>
              <p className="mt-0.5 text-xs text-slate-400">
                Acción real sobre AWS AppSync, DynamoDB y Amazon S3
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isResetting}
            onClick={onClose}
            aria-label="Cerrar confirmación de reinicio"
            className="finops-press inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border-strong bg-surface-elevated text-slate-300 hover:text-white cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        <div className="space-y-3.5 px-5 py-4 text-xs leading-relaxed text-slate-300">
          <p>
            Esta operación limpia por completo los datos de evaluación actuales para que cualquier
            juez o usuario pueda iniciar una nueva prueba limpia:
          </p>

          <ul className="space-y-1.5 rounded-lg border border-border-subtle bg-canvas/70 px-3.5 py-2.5 text-slate-200">
            <li>• Documentos y archivos almacenados en Amazon S3 (<span className="font-mono">documents/*</span>).</li>
            <li>• Hallazgos de auditoría y bitácora cronológica de eventos.</li>
            <li>• Historial de conversaciones del Copiloto IA y métricas FinOps.</li>
          </ul>

          <div className="flex items-start gap-2 rounded-lg border border-status-ok/30 bg-status-ok/10 px-3 py-2 text-emerald-200">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-status-ok" aria-hidden="true" />
            <p>
              Las cuentas de acceso en <strong>Amazon Cognito</strong> y las alertas configuradas en{' '}
              <strong>Amazon SNS</strong> permanecen intactas.
            </p>
          </div>

          {errorMessage ? (
            <div
              role="alert"
              className="rounded-lg border border-status-critical/40 bg-status-critical/10 px-3 py-2 text-rose-200"
            >
              {errorMessage}
            </div>
          ) : null}
        </div>

        <footer className="flex items-center justify-end gap-2 border-t border-border-subtle bg-canvas/40 px-5 py-3">
          <button
            ref={cancelButtonRef}
            type="button"
            disabled={isResetting}
            onClick={onClose}
            className="finops-press rounded-md border border-border-strong bg-surface-elevated px-3.5 py-1.5 text-xs font-medium text-slate-200 hover:text-white cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
          >
            Cancelar
          </button>

          <button
            type="button"
            disabled={isResetting}
            aria-busy={isResetting}
            onClick={() => {
              void onConfirmReset();
            }}
            className="finops-press inline-flex items-center gap-1.5 rounded-md bg-status-critical px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-500 cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isResetting ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                <span>Limpiando AWS...</span>
              </>
            ) : (
              <>
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Sí, reiniciar desde cero</span>
              </>
            )}
          </button>
        </footer>
      </section>
    </div>
  );
}
