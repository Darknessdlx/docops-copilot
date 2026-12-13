import { useState, type FormEvent, type ReactElement } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  FileCheck2,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { mapCognitoErrorToSpanish, useAuth } from '../../contexts/AuthContext';
import { getRoleLabel } from '../../lib/formatters';

type AuthFormMode = 'login' | 'signup' | 'confirm';
type AuthPendingAction =
  | 'login'
  | 'signup'
  | 'confirm'
  | 'resend'
  | 'demo-operator'
  | 'demo-finance'
  | null;

interface DemoAccountCredentials {
  readonly email: string;
  readonly password: string;
}

function readDemoAccount(
  rawEmail: string | undefined,
  rawPassword: string | undefined,
): DemoAccountCredentials | null {
  const email = (rawEmail ?? '').trim();
  const password = (rawPassword ?? '').trim();
  if (email.length === 0 || password.length === 0) {
    return null;
  }
  return { email, password };
}

export function LoginView(): ReactElement {
  const { signInWithPassword, signUpAccount, confirmAccount, resendConfirmationCode } = useAuth();

  const [mode, setMode] = useState<AuthFormMode>('login');
  const [pendingAction, setPendingAction] = useState<AuthPendingAction>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);

  const [signUpEmail, setSignUpEmail] = useState('');
  const [signUpPassword, setSignUpPassword] = useState('');
  const [signUpConfirmPassword, setSignUpConfirmPassword] = useState('');
  const [showSignUpPassword, setShowSignUpPassword] = useState(false);
  const [showSignUpConfirmPassword, setShowSignUpConfirmPassword] = useState(false);

  const [confirmEmail, setConfirmEmail] = useState('');
  const [confirmationCode, setConfirmationCode] = useState('');

  const operatorDemo = readDemoAccount(
    import.meta.env.VITE_DEMO_OPERATOR_EMAIL,
    import.meta.env.VITE_DEMO_OPERATOR_PASSWORD,
  );
  const financeDemo = readDemoAccount(
    import.meta.env.VITE_DEMO_FINANCE_EMAIL,
    import.meta.env.VITE_DEMO_FINANCE_PASSWORD,
  );
  const hasAnyDemoAccount = operatorDemo !== null || financeDemo !== null;
  const isBusy = pendingAction !== null;

  const switchMode = (nextMode: AuthFormMode): void => {
    setMode(nextMode);
    setErrorMessage(null);
    setStatusMessage(null);
  };

  const handleLoginSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (isBusy) {
      return;
    }

    setErrorMessage(null);
    setStatusMessage(null);
    setPendingAction('login');

    try {
      const outcome = await signInWithPassword(loginEmail, loginPassword);
      if (outcome.status === 'CONFIRM_SIGN_UP') {
        setConfirmEmail(loginEmail.trim());
        setConfirmationCode('');
        setMode('confirm');
        setStatusMessage(
          outcome.message ??
            'Tu cuenta requiere confirmación por correo electrónico. Ingresa el código de verificación.',
        );
      }
    } catch (error: unknown) {
      setErrorMessage(mapCognitoErrorToSpanish(error));
    } finally {
      setPendingAction(null);
    }
  };

  const handleSignUpSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (isBusy) {
      return;
    }

    setErrorMessage(null);
    setStatusMessage(null);

    if (signUpPassword !== signUpConfirmPassword) {
      setErrorMessage('Las contraseñas ingresadas no coinciden. Verifícalas antes de continuar.');
      return;
    }

    setPendingAction('signup');

    try {
      const normalizedEmail = signUpEmail.trim();
      const { nextStep } = await signUpAccount(normalizedEmail, signUpPassword);
      if (nextStep === 'CONFIRM_SIGN_UP') {
        setConfirmEmail(normalizedEmail);
        setConfirmationCode('');
        setMode('confirm');
        setStatusMessage(
          'Cuenta creada en Amazon Cognito. Ingresa el código de 6 dígitos enviado a tu correo electrónico.',
        );
      } else {
        setLoginEmail(normalizedEmail);
        setLoginPassword('');
        setMode('login');
        setStatusMessage('Cuenta creada y confirmada correctamente. Ya puedes iniciar sesión.');
      }
    } catch (error: unknown) {
      setErrorMessage(mapCognitoErrorToSpanish(error));
    } finally {
      setPendingAction(null);
    }
  };

  const handleConfirmSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (isBusy) {
      return;
    }

    setErrorMessage(null);
    setStatusMessage(null);
    setPendingAction('confirm');

    try {
      const normalizedEmail = confirmEmail.trim();
      await confirmAccount(normalizedEmail, confirmationCode);
      setLoginEmail(normalizedEmail);
      setLoginPassword('');
      setConfirmationCode('');
      setMode('login');
      setStatusMessage(
        'Cuenta confirmada y asignada al grupo Operador en Cognito. Inicia sesión con tus credenciales.',
      );
    } catch (error: unknown) {
      setErrorMessage(mapCognitoErrorToSpanish(error));
    } finally {
      setPendingAction(null);
    }
  };

  const handleResendCode = async (): Promise<void> => {
    if (isBusy) {
      return;
    }

    setErrorMessage(null);
    setStatusMessage(null);
    setPendingAction('resend');

    try {
      await resendConfirmationCode(confirmEmail);
      setStatusMessage(
        'Se reenvió un nuevo código de verificación a tu correo electrónico. Revisa tu bandeja de entrada.',
      );
    } catch (error: unknown) {
      setErrorMessage(mapCognitoErrorToSpanish(error));
    } finally {
      setPendingAction(null);
    }
  };

  const handleDemoSignIn = async (
    action: 'demo-operator' | 'demo-finance',
    credentials: DemoAccountCredentials,
  ): Promise<void> => {
    if (isBusy) {
      return;
    }

    setErrorMessage(null);
    setStatusMessage(null);
    setPendingAction(action);

    try {
      const outcome = await signInWithPassword(credentials.email, credentials.password);
      if (outcome.status === 'CONFIRM_SIGN_UP') {
        setConfirmEmail(credentials.email);
        setConfirmationCode('');
        setMode('confirm');
        setStatusMessage(
          outcome.message ?? 'La cuenta requiere confirmación mediante código en Cognito.',
        );
      }
    } catch (error: unknown) {
      setErrorMessage(mapCognitoErrorToSpanish(error));
    } finally {
      setPendingAction(null);
    }
  };

  return (
    <main className="relative min-h-screen bg-canvas text-slate-100 flex items-center justify-center px-4 py-8 sm:px-6 lg:px-8 overflow-hidden">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_15%_18%,rgba(56,189,248,0.10),transparent_42%),radial-gradient(circle_at_85%_82%,rgba(99,102,241,0.12),transparent_44%)]"
      />

      <div className="relative z-10 w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <section
          aria-label="Información de arquitectura DocOps Copilot"
          className="lg:col-span-5 finops-card p-6 sm:p-8 flex flex-col justify-between gap-6"
        >
          <div className="space-y-6">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-accent-cyan/30 bg-accent-cyan/10 text-accent-cyan">
                <FileCheck2 className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <p className="font-mono text-xs font-medium tracking-wider uppercase text-accent-cyan">
                  DocOps Copilot · us-east-1
                </p>
                <p className="text-xs text-slate-400">Consola FinOps y Auditoría Contractual</p>
              </div>
            </div>

            <div className="space-y-2.5">
              <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-50 leading-tight">
                Auditoría Financiera y Contractual Autónoma
              </h1>
              <p className="text-sm text-slate-300 leading-relaxed">
                Detecta sobrecobros respecto a contratos vigentes, intercepta facturas duplicadas
                antes de gastar recursos de IA y consulta tu cartera con citas verificables sobre{' '}
                <span className="font-medium text-slate-100">AWS Amplify Gen 2</span>.
              </p>
            </div>

            <ul className="space-y-3 pt-1">
              <li className="finops-card-elevated p-3.5 flex items-start gap-3">
                <Sparkles className="h-4 w-4 text-status-ok shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <p className="text-xs font-semibold text-slate-100">
                    Deduplicación SHA-256 + Amazon Textract
                  </p>
                  <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                    Consulta el índice en DynamoDB antes de ejecutar OCR o LLM y extrae cifras de
                    facturas y contratos sin alucinaciones aritméticas.
                  </p>
                </div>
              </li>

              <li className="finops-card-elevated p-3.5 flex items-start gap-3">
                <Lock className="h-4 w-4 text-accent-cyan shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <p className="text-xs font-semibold text-slate-100">
                    Amazon Bedrock (Nova Lite + Nova Pro)
                  </p>
                  <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                    Model Routing en <span className="font-mono">us-east-1</span> para cruce
                    Contrato vs. Factura, fallback PDF multipágina y Copiloto IA grounded.
                  </p>
                </div>
              </li>

              <li className="finops-card-elevated p-3.5 flex items-start gap-3">
                <ShieldCheck
                  className="h-4 w-4 text-accent-indigo shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <div>
                  <p className="text-xs font-semibold text-slate-100">
                    Control RBAC Cognito + AWS AppSync
                  </p>
                  <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                    Suscripciones en vivo y autorización estricta en servidor para el grupo{' '}
                    <span className="font-mono text-slate-200">FINANCE_APPROVER</span>.
                  </p>
                </div>
              </li>
            </ul>
          </div>

          <div className="pt-4 border-t border-border-subtle flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
            <span>Cognito · S3 · EventBridge · Textract</span>
            <span className="text-slate-500">Bedrock · AppSync · SNS</span>
          </div>
        </section>

        <section
          aria-label="Autenticación de usuario"
          className="lg:col-span-7 finops-card p-6 sm:p-8 flex flex-col justify-between gap-6"
        >
          <div className="space-y-5">
            {mode !== 'confirm' ? (
              <div
                role="tablist"
                aria-label="Modo de acceso"
                className="grid grid-cols-2 gap-2 rounded-lg bg-canvas p-1 border border-border-subtle"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'login'}
                  onClick={() => switchMode('login')}
                  disabled={isBusy}
                  className={`flex items-center justify-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors cursor-pointer disabled:opacity-60 ${
                    mode === 'login'
                      ? 'bg-surface-elevated text-slate-50 border border-border-strong shadow-sm'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  <Lock className="h-4 w-4" aria-hidden="true" />
                  <span>Iniciar Sesión</span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'signup'}
                  onClick={() => switchMode('signup')}
                  disabled={isBusy}
                  className={`flex items-center justify-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors cursor-pointer disabled:opacity-60 ${
                    mode === 'signup'
                      ? 'bg-surface-elevated text-slate-50 border border-border-strong shadow-sm'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  <UserPlus className="h-4 w-4" aria-hidden="true" />
                  <span>Crear Cuenta</span>
                </button>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-3 pb-3 border-b border-border-subtle">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-accent-cyan/30 bg-accent-cyan/10 text-accent-cyan">
                    <KeyRound className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div>
                    <h2 className="text-base font-semibold text-slate-100">Confirmar Cuenta</h2>
                    <p className="text-xs text-slate-400">
                      Verificación de correo electrónico en Amazon Cognito
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  disabled={isBusy}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 hover:text-accent-cyan transition-colors cursor-pointer disabled:opacity-50"
                >
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Volver</span>
                </button>
              </div>
            )}

            {errorMessage && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-lg border border-status-critical/40 bg-status-critical/10 px-3.5 py-3 text-xs text-rose-200"
              >
                <AlertCircle
                  className="h-4 w-4 text-status-critical shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <span className="leading-relaxed">{errorMessage}</span>
              </div>
            )}

            {statusMessage && (
              <div
                role="status"
                className="flex items-start gap-2.5 rounded-lg border border-status-ok/40 bg-status-ok/10 px-3.5 py-3 text-xs text-emerald-200"
              >
                <CheckCircle2
                  className="h-4 w-4 text-status-ok shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <span className="leading-relaxed">{statusMessage}</span>
              </div>
            )}

            {mode === 'login' && (
              <form onSubmit={handleLoginSubmit} className="space-y-4" noValidate={false}>
                <div>
                  <h2 className="text-lg font-semibold text-slate-100">
                    Acceso a la Consola FinOps
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Ingresa con tu cuenta de Amazon Cognito para acceder a la bandeja en vivo.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="login-email" className="block text-xs font-medium text-slate-300">
                    Correo electrónico
                  </label>
                  <div className="relative">
                    <Mail
                      className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500"
                      aria-hidden="true"
                    />
                    <input
                      id="login-email"
                      name="email"
                      type="email"
                      autoComplete="email"
                      required
                      disabled={isBusy}
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
                      placeholder="operador@empresa.com"
                      className="w-full rounded-lg border border-border-strong bg-canvas py-2.5 pl-9 pr-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-accent-cyan focus:outline-none disabled:opacity-60"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="login-password"
                    className="block text-xs font-medium text-slate-300"
                  >
                    Contraseña
                  </label>
                  <div className="relative">
                    <Lock
                      className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500"
                      aria-hidden="true"
                    />
                    <input
                      id="login-password"
                      name="password"
                      type={showLoginPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      required
                      disabled={isBusy}
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="Ingresa tu contraseña"
                      className="w-full rounded-lg border border-border-strong bg-canvas py-2.5 pl-9 pr-10 text-sm text-slate-100 placeholder:text-slate-500 focus:border-accent-cyan focus:outline-none disabled:opacity-60"
                    />
                    <button
                      type="button"
                      onClick={() => setShowLoginPassword((prev) => !prev)}
                      disabled={isBusy}
                      aria-label={showLoginPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-200 cursor-pointer disabled:opacity-50"
                    >
                      {showLoginPassword ? (
                        <EyeOff className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Eye className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isBusy}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-accent-indigo hover:bg-indigo-500 px-4 py-2.5 text-sm font-semibold text-white transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {pendingAction === 'login' ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      <span>Verificando credenciales...</span>
                    </>
                  ) : (
                    <>
                      <Lock className="h-4 w-4" aria-hidden="true" />
                      <span>Iniciar Sesión</span>
                    </>
                  )}
                </button>
              </form>
            )}

            {mode === 'signup' && (
              <form onSubmit={handleSignUpSubmit} className="space-y-4">
                <div>
                  <h2 className="text-lg font-semibold text-slate-100">Crear Cuenta en Cognito</h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Al confirmar tu correo, el trigger automático asignará el rol base{' '}
                    <span className="font-mono text-slate-200">OPERATOR</span>.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="signup-email" className="block text-xs font-medium text-slate-300">
                    Correo electrónico corporativo
                  </label>
                  <div className="relative">
                    <Mail
                      className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500"
                      aria-hidden="true"
                    />
                    <input
                      id="signup-email"
                      name="email"
                      type="email"
                      autoComplete="email"
                      required
                      disabled={isBusy}
                      value={signUpEmail}
                      onChange={(e) => setSignUpEmail(e.target.value)}
                      placeholder="analista@empresa.com"
                      className="w-full rounded-lg border border-border-strong bg-canvas py-2.5 pl-9 pr-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-accent-cyan focus:outline-none disabled:opacity-60"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="signup-password"
                    className="block text-xs font-medium text-slate-300"
                  >
                    Contraseña
                  </label>
                  <div className="relative">
                    <Lock
                      className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500"
                      aria-hidden="true"
                    />
                    <input
                      id="signup-password"
                      name="password"
                      type={showSignUpPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      required
                      minLength={8}
                      disabled={isBusy}
                      value={signUpPassword}
                      onChange={(e) => setSignUpPassword(e.target.value)}
                      placeholder="Mínimo 8 caracteres seguros"
                      className="w-full rounded-lg border border-border-strong bg-canvas py-2.5 pl-9 pr-10 text-sm text-slate-100 placeholder:text-slate-500 focus:border-accent-cyan focus:outline-none disabled:opacity-60"
                    />
                    <button
                      type="button"
                      onClick={() => setShowSignUpPassword((prev) => !prev)}
                      disabled={isBusy}
                      aria-label={showSignUpPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-200 cursor-pointer disabled:opacity-50"
                    >
                      {showSignUpPassword ? (
                        <EyeOff className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Eye className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Debe incluir mayúsculas, minúsculas, números y símbolos.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="signup-confirm-password"
                    className="block text-xs font-medium text-slate-300"
                  >
                    Confirmar contraseña
                  </label>
                  <div className="relative">
                    <Lock
                      className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500"
                      aria-hidden="true"
                    />
                    <input
                      id="signup-confirm-password"
                      name="confirmPassword"
                      type={showSignUpConfirmPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      required
                      minLength={8}
                      disabled={isBusy}
                      value={signUpConfirmPassword}
                      onChange={(e) => setSignUpConfirmPassword(e.target.value)}
                      placeholder="Repite la contraseña"
                      className="w-full rounded-lg border border-border-strong bg-canvas py-2.5 pl-9 pr-10 text-sm text-slate-100 placeholder:text-slate-500 focus:border-accent-cyan focus:outline-none disabled:opacity-60"
                    />
                    <button
                      type="button"
                      onClick={() => setShowSignUpConfirmPassword((prev) => !prev)}
                      disabled={isBusy}
                      aria-label={
                        showSignUpConfirmPassword
                          ? 'Ocultar confirmación de contraseña'
                          : 'Mostrar confirmación de contraseña'
                      }
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-200 cursor-pointer disabled:opacity-50"
                    >
                      {showSignUpConfirmPassword ? (
                        <EyeOff className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Eye className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isBusy}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-accent-indigo hover:bg-indigo-500 px-4 py-2.5 text-sm font-semibold text-white transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {pendingAction === 'signup' ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      <span>Creando cuenta en Cognito...</span>
                    </>
                  ) : (
                    <>
                      <UserPlus className="h-4 w-4" aria-hidden="true" />
                      <span>Crear Cuenta</span>
                    </>
                  )}
                </button>
              </form>
            )}

            {mode === 'confirm' && (
              <form onSubmit={handleConfirmSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="confirm-email"
                    className="block text-xs font-medium text-slate-300"
                  >
                    Correo electrónico
                  </label>
                  <div className="relative">
                    <Mail
                      className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500"
                      aria-hidden="true"
                    />
                    <input
                      id="confirm-email"
                      name="email"
                      type="email"
                      autoComplete="email"
                      required
                      disabled={isBusy}
                      value={confirmEmail}
                      onChange={(e) => setConfirmEmail(e.target.value)}
                      placeholder="correo@empresa.com"
                      className="w-full rounded-lg border border-border-strong bg-canvas py-2.5 pl-9 pr-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-accent-cyan focus:outline-none disabled:opacity-60"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="confirm-code" className="block text-xs font-medium text-slate-300">
                    Código de verificación
                  </label>
                  <div className="relative">
                    <KeyRound
                      className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500"
                      aria-hidden="true"
                    />
                    <input
                      id="confirm-code"
                      name="confirmationCode"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      required
                      disabled={isBusy}
                      value={confirmationCode}
                      onChange={(e) => setConfirmationCode(e.target.value)}
                      placeholder="000000"
                      className="w-full rounded-lg border border-border-strong bg-canvas py-2.5 pl-9 pr-3 font-mono text-sm tracking-widest text-slate-100 placeholder:text-slate-500 focus:border-accent-cyan focus:outline-none disabled:opacity-60"
                    />
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row gap-2.5">
                  <button
                    type="submit"
                    disabled={isBusy}
                    className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg bg-accent-indigo hover:bg-indigo-500 px-4 py-2.5 text-sm font-semibold text-white transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    {pendingAction === 'confirm' ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        <span>Validando código...</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                        <span>Confirmar Cuenta</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handleResendCode}
                    disabled={isBusy}
                    className="inline-flex items-center justify-center gap-2 rounded-lg border border-border-strong bg-surface-elevated hover:border-accent-cyan/50 px-4 py-2.5 text-xs font-medium text-slate-200 transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    {pendingAction === 'resend' ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        <span>Reenviando...</span>
                      </>
                    ) : (
                      <>
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Reenviar código</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            )}
          </div>

          {hasAnyDemoAccount && (
            <div className="pt-5 border-t border-border-subtle space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-accent-cyan">
                    Acceso Rápido para Evaluadores
                  </h3>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Inicio de sesión real contra Amazon Cognito para validar permisos RBAC en
                    AppSync.
                  </p>
                </div>
                <span className="badge-cyan">Cognito RBAC</span>
              </div>

              <div
                className={`grid grid-cols-1 gap-3 ${
                  operatorDemo !== null && financeDemo !== null ? 'sm:grid-cols-2' : ''
                }`}
              >
                {operatorDemo !== null && (
                  <div className="finops-card-elevated p-3.5 flex flex-col justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-100">
                          <UserCheck className="h-3.5 w-3.5 text-accent-cyan" aria-hidden="true" />
                          <span>{getRoleLabel('OPERATOR')}</span>
                        </span>
                        <span className="badge-neutral">OPERATOR</span>
                      </div>
                      <p className="font-mono text-[11px] text-slate-400 truncate">
                        {operatorDemo.email}
                      </p>
                      <p className="text-[11px] text-slate-400 leading-snug">
                        Carga a S3, Kit Demo y Copiloto. Sin permiso de aprobación en AppSync.
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleDemoSignIn('demo-operator', operatorDemo)}
                      className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-accent-cyan/40 bg-accent-cyan/10 hover:bg-accent-cyan/20 px-3 py-2 text-xs font-semibold text-sky-200 transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                    >
                      {pendingAction === 'demo-operator' ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          <span>Autenticando...</span>
                        </>
                      ) : (
                        <>
                          <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Entrar como Operador</span>
                        </>
                      )}
                    </button>
                  </div>
                )}

                {financeDemo !== null && (
                  <div className="finops-card-elevated p-3.5 flex flex-col justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-100">
                          <ShieldCheck
                            className="h-3.5 w-3.5 text-status-ok"
                            aria-hidden="true"
                          />
                          <span>{getRoleLabel('FINANCE_APPROVER')}</span>
                        </span>
                        <span className="badge-ok">FINANCE_APPROVER</span>
                      </div>
                      <p className="font-mono text-[11px] text-slate-400 truncate">
                        {financeDemo.email}
                      </p>
                      <p className="text-[11px] text-slate-400 leading-snug">
                        Acceso completo: aprueba o rechaza documentos con bitácora y alertas SNS.
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleDemoSignIn('demo-finance', financeDemo)}
                      className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-status-ok/40 bg-status-ok/10 hover:bg-status-ok/20 px-3 py-2 text-xs font-semibold text-emerald-200 transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                    >
                      {pendingAction === 'demo-finance' ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          <span>Autenticando...</span>
                        </>
                      ) : (
                        <>
                          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Entrar como Director de Finanzas</span>
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
