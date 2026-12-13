import { useMemo, useState, type FormEvent, type ReactElement } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { mapCognitoErrorToSpanish, useAuth } from '../../contexts/AuthContext';
import { getRoleLabel } from '../../lib/formatters';
import {
  MIN_COGNITO_PASSWORD_LENGTH,
  evaluateCognitoPassword,
} from '../../lib/passwordPolicy';
import { DocOpsBrandMark } from '../layout/DocOpsBrandMark';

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

const STRENGTH_BAR_INDEXES = [0, 1, 2, 3] as const;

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

function getStrengthSegmentColor(satisfiedCount: number): string {
  switch (satisfiedCount) {
    case 1:
      return 'bg-status-critical';
    case 2:
      return 'bg-status-warn';
    case 3:
      return 'bg-accent-cyan';
    case 4:
      return 'bg-status-ok';
    default:
      return 'bg-border-subtle';
  }
}

/**
 * Pantalla de acceso y registro centrada de diseño ultraminimalista con validación en vivo
 * de la política de Amazon Cognito y accesos rápidos RBAC condicionales (`VITE_DEMO_*`).
 */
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

  const passwordStatus = useMemo(
    () => evaluateCognitoPassword(signUpPassword),
    [signUpPassword],
  );
  const hasStartedSignUpPassword = signUpPassword.length > 0;
  const hasConfirmValue = signUpConfirmPassword.length > 0;
  const passwordsMatch = signUpPassword === signUpConfirmPassword;
  const strengthBarClass = getStrengthSegmentColor(passwordStatus.satisfiedCount);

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

    if (!passwordStatus.isValid) {
      setErrorMessage(
        'La contraseña debe cumplir los 4 requisitos de seguridad de Amazon Cognito antes de continuar.',
      );
      return;
    }

    if (!passwordsMatch) {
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
          'Cuenta creada en Amazon Cognito. Ingresa el código de 6 dígitos enviado a tu correo.',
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
        'Se reenvió un nuevo código de verificación a tu correo electrónico. Revisa tu bandeja.',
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

  const policyItems = [
    { label: `${MIN_COGNITO_PASSWORD_LENGTH}+ caracteres`, met: passwordStatus.minLength },
    { label: 'Mayúscula y minúscula', met: passwordStatus.hasUpperAndLower },
    { label: 'Al menos un número', met: passwordStatus.hasNumber },
    { label: 'Al menos un símbolo', met: passwordStatus.hasSymbol },
  ] as const;

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-canvas px-4 py-10 font-sans text-slate-100 sm:px-6">
      <div className="w-full max-w-[420px]">
        {/* Marca centrada sobre la tarjeta */}
        <header className="mb-6 flex flex-col items-center text-center">
          <DocOpsBrandMark className="h-8 w-8" />
          <h1 className="mt-3 text-xl font-semibold tracking-tight text-slate-50">
            DocOps Copilot
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Auditoría financiera y contractual sobre AWS
          </p>
        </header>

        {/* Tarjeta principal de acceso / registro */}
        <section
          aria-label="Autenticación en Amazon Cognito"
          className="rounded-xl border border-border-strong/80 bg-surface p-6 sm:p-7"
        >
          {mode !== 'confirm' ? (
            <div
              role="tablist"
              aria-label="Modo de acceso"
              className="grid grid-cols-2 gap-1 rounded-lg border border-border-subtle bg-canvas p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'login'}
                onClick={() => switchMode('login')}
                disabled={isBusy}
                className={`finops-press h-9 rounded-md border text-xs transition-colors cursor-pointer disabled:opacity-60 sm:text-sm ${
                  mode === 'login'
                    ? 'border-border-strong/80 bg-surface-elevated font-semibold text-slate-50'
                    : 'border-transparent font-medium text-slate-400 hover:text-slate-200'
                }`}
              >
                Iniciar sesión
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={mode === 'signup'}
                onClick={() => switchMode('signup')}
                disabled={isBusy}
                className={`finops-press h-9 rounded-md border text-xs transition-colors cursor-pointer disabled:opacity-60 sm:text-sm ${
                  mode === 'signup'
                    ? 'border-border-strong/80 bg-surface-elevated font-semibold text-slate-50'
                    : 'border-transparent font-medium text-slate-400 hover:text-slate-200'
                }`}
              >
                Crear cuenta
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-3 border-b border-border-subtle pb-3.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <KeyRound className="h-4 w-4 shrink-0 text-accent-cyan" aria-hidden="true" />
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold text-slate-50">Confirmar cuenta</h2>
                  <p className="truncate text-xs text-slate-400">
                    {confirmEmail.trim() || 'Código enviado por Amazon Cognito'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => switchMode('login')}
                disabled={isBusy}
                className="finops-press inline-flex shrink-0 items-center gap-1.5 text-xs font-medium text-slate-300 hover:text-accent-cyan cursor-pointer disabled:opacity-50"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Volver</span>
              </button>
            </div>
          )}

          {errorMessage ? (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2.5 rounded-lg border border-status-critical/40 bg-status-critical/10 px-3.5 py-2.5 text-xs text-rose-200"
            >
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0 text-status-critical"
                aria-hidden="true"
              />
              <span className="leading-relaxed">{errorMessage}</span>
            </div>
          ) : null}

          {statusMessage ? (
            <div
              role="status"
              className="mt-4 flex items-start gap-2.5 rounded-lg border border-status-ok/40 bg-status-ok/10 px-3.5 py-2.5 text-xs text-emerald-200"
            >
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0 text-status-ok"
                aria-hidden="true"
              />
              <span className="leading-relaxed">{statusMessage}</span>
            </div>
          ) : null}

          {mode === 'login' ? (
            <form onSubmit={handleLoginSubmit} className="mt-5 space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="login-email" className="block text-xs font-medium text-slate-300">
                  Correo electrónico
                </label>
                <div className="relative">
                  <Mail
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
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
                    className="h-10 w-full rounded-lg border border-border-strong bg-canvas pl-9 pr-3 text-sm text-slate-100 placeholder:text-slate-400 focus:border-accent-cyan disabled:opacity-60"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="login-password" className="block text-xs font-medium text-slate-300">
                  Contraseña
                </label>
                <div className="relative">
                  <Lock
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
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
                    className="h-10 w-full rounded-lg border border-border-strong bg-canvas pl-9 pr-10 text-sm text-slate-100 placeholder:text-slate-400 focus:border-accent-cyan disabled:opacity-60"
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
                className="finops-press inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-slate-50 px-4 text-sm font-semibold text-canvas hover:bg-white cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
              >
                {pendingAction === 'login' ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>Verificando credenciales...</span>
                  </>
                ) : (
                  <>
                    <Lock className="h-4 w-4" aria-hidden="true" />
                    <span>Iniciar sesión</span>
                  </>
                )}
              </button>
            </form>
          ) : null}

          {mode === 'signup' ? (
            <form onSubmit={handleSignUpSubmit} className="mt-5 space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="signup-email" className="block text-xs font-medium text-slate-300">
                  Correo electrónico corporativo
                </label>
                <div className="relative">
                  <Mail
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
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
                    className="h-10 w-full rounded-lg border border-border-strong bg-canvas pl-9 pr-3 text-sm text-slate-100 placeholder:text-slate-400 focus:border-accent-cyan disabled:opacity-60"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <label
                  htmlFor="signup-password"
                  className="block text-xs font-medium text-slate-300"
                >
                  Contraseña
                </label>
                <div className="relative">
                  <Lock
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    id="signup-password"
                    name="password"
                    type={showSignUpPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    required
                    minLength={MIN_COGNITO_PASSWORD_LENGTH}
                    disabled={isBusy}
                    value={signUpPassword}
                    onChange={(e) => setSignUpPassword(e.target.value)}
                    placeholder="Mínimo 8 caracteres seguros"
                    aria-describedby="signup-password-policy"
                    className="h-10 w-full rounded-lg border border-border-strong bg-canvas pl-9 pr-10 text-sm text-slate-100 placeholder:text-slate-400 focus:border-accent-cyan disabled:opacity-60"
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

                {/* Medidor en vivo de 4 segmentos + checklist de requisitos Cognito */}
                <div
                  id="signup-password-policy"
                  className="space-y-2.5 rounded-lg border border-border-subtle bg-canvas/65 p-3"
                >
                  <div className="grid grid-cols-4 gap-1.5" aria-hidden="true">
                    {STRENGTH_BAR_INDEXES.map((idx) => {
                      const isFilled =
                        hasStartedSignUpPassword && passwordStatus.satisfiedCount > idx;
                      return (
                        <span
                          key={idx}
                          className={`h-1 rounded-full transition-colors duration-150 ${
                            isFilled ? strengthBarClass : 'bg-border-subtle'
                          }`}
                        />
                      );
                    })}
                  </div>

                  <ul className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                    {policyItems.map((item) => (
                      <li
                        key={item.label}
                        className={`flex items-center gap-1.5 ${
                          item.met ? 'text-slate-200' : 'text-slate-400'
                        }`}
                      >
                        {item.met ? (
                          <Check
                            className="h-3.5 w-3.5 shrink-0 text-status-ok"
                            aria-hidden="true"
                          />
                        ) : (
                          <span
                            className="flex h-3.5 w-3.5 shrink-0 items-center justify-center"
                            aria-hidden="true"
                          >
                            <span className="h-1.5 w-1.5 rounded-full bg-slate-500" />
                          </span>
                        )}
                        <span>{item.label}</span>
                      </li>
                    ))}
                  </ul>
                </div>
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
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    id="signup-confirm-password"
                    name="confirmPassword"
                    type={showSignUpConfirmPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    required
                    minLength={MIN_COGNITO_PASSWORD_LENGTH}
                    disabled={isBusy}
                    value={signUpConfirmPassword}
                    onChange={(e) => setSignUpConfirmPassword(e.target.value)}
                    placeholder="Repite la contraseña"
                    className="h-10 w-full rounded-lg border border-border-strong bg-canvas pl-9 pr-10 text-sm text-slate-100 placeholder:text-slate-400 focus:border-accent-cyan disabled:opacity-60"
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

                {hasConfirmValue ? (
                  <p
                    className={`flex items-center gap-1.5 text-xs ${
                      passwordsMatch ? 'text-emerald-300' : 'text-rose-300'
                    }`}
                  >
                    {passwordsMatch ? (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>Las contraseñas coinciden</span>
                      </>
                    ) : (
                      <>
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>Las contraseñas no coinciden</span>
                      </>
                    )}
                  </p>
                ) : null}
              </div>

              <button
                type="submit"
                disabled={isBusy}
                className="finops-press inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-slate-50 px-4 text-sm font-semibold text-canvas hover:bg-white cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
              >
                {pendingAction === 'signup' ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>Creando cuenta...</span>
                  </>
                ) : (
                  <>
                    <UserPlus className="h-4 w-4" aria-hidden="true" />
                    <span>Crear cuenta</span>
                  </>
                )}
              </button>

              <p className="text-center text-xs text-slate-400">
                Al confirmar tu correo se asigna automáticamente el rol{' '}
                <span className="font-mono text-slate-300">OPERATOR</span>.
              </p>
            </form>
          ) : null}

          {mode === 'confirm' ? (
            <form onSubmit={handleConfirmSubmit} className="mt-5 space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="confirm-email" className="block text-xs font-medium text-slate-300">
                  Correo electrónico
                </label>
                <div className="relative">
                  <Mail
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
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
                    className="h-10 w-full rounded-lg border border-border-strong bg-canvas pl-9 pr-3 text-sm text-slate-100 placeholder:text-slate-400 focus:border-accent-cyan disabled:opacity-60"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="confirm-code" className="block text-xs font-medium text-slate-300">
                  Código de verificación (6 dígitos)
                </label>
                <input
                  id="confirm-code"
                  name="confirmationCode"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  required
                  disabled={isBusy}
                  value={confirmationCode}
                  onChange={(e) => setConfirmationCode(e.target.value)}
                  placeholder="000000"
                  className="h-11 w-full rounded-lg border border-border-strong bg-canvas px-3 text-center font-mono-nums text-base tracking-[0.35em] text-slate-100 placeholder:text-slate-500 focus:border-accent-cyan disabled:opacity-60"
                />
              </div>

              <div className="space-y-2.5">
                <button
                  type="submit"
                  disabled={isBusy}
                  className="finops-press inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-slate-50 px-4 text-sm font-semibold text-canvas hover:bg-white cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {pendingAction === 'confirm' ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      <span>Validando código...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                      <span>Confirmar cuenta</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleResendCode}
                  disabled={isBusy}
                  className="finops-press inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-border-strong bg-canvas px-4 text-xs font-medium text-slate-200 hover:border-slate-500 hover:text-white cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {pendingAction === 'resend' ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      <span>Reenviando código...</span>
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
          ) : null}
        </section>

        {/* Accesos rápidos RBAC en filas clicables de 1 clic (solo si existen VITE_DEMO_*) */}
        {hasAnyDemoAccount ? (
          <section aria-label="Acceso rápido para evaluadores" className="mt-5">
            <div className="mb-3 flex items-center gap-3">
              <div className="h-px flex-1 bg-border-subtle" aria-hidden="true" />
              <span className="text-xs font-medium text-slate-400">
                Acceso rápido · Cognito RBAC
              </span>
              <div className="h-px flex-1 bg-border-subtle" aria-hidden="true" />
            </div>

            <div className="finops-strip divide-y divide-border-subtle">
              {operatorDemo !== null ? (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleDemoSignIn('demo-operator', operatorDemo)}
                  className="finops-row-hover finops-press group flex w-full items-center justify-between gap-3 px-4 py-3 text-left cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <UserCheck
                      className="h-4 w-4 shrink-0 text-accent-cyan"
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-100">
                        {getRoleLabel('OPERATOR')}{' '}
                        <span className="font-normal text-slate-400">· Carga S3 y Copiloto</span>
                      </p>
                      <p className="mt-0.5 truncate font-mono text-xs text-slate-400">
                        {operatorDemo.email}
                      </p>
                    </div>
                  </div>

                  {pendingAction === 'demo-operator' ? (
                    <Loader2
                      className="h-4 w-4 shrink-0 animate-spin text-accent-cyan"
                      aria-hidden="true"
                    />
                  ) : (
                    <ArrowRight
                      className="h-4 w-4 shrink-0 text-slate-400 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-slate-100"
                      aria-hidden="true"
                    />
                  )}
                </button>
              ) : null}

              {financeDemo !== null ? (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleDemoSignIn('demo-finance', financeDemo)}
                  className="finops-row-hover finops-press group flex w-full items-center justify-between gap-3 px-4 py-3 text-left cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <ShieldCheck
                      className="h-4 w-4 shrink-0 text-status-ok"
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-100">
                        {getRoleLabel('FINANCE_APPROVER')}{' '}
                        <span className="font-normal text-slate-400">· Aprobación RBAC</span>
                      </p>
                      <p className="mt-0.5 truncate font-mono text-xs text-slate-400">
                        {financeDemo.email}
                      </p>
                    </div>
                  </div>

                  {pendingAction === 'demo-finance' ? (
                    <Loader2
                      className="h-4 w-4 shrink-0 animate-spin text-status-ok"
                      aria-hidden="true"
                    />
                  ) : (
                    <ArrowRight
                      className="h-4 w-4 shrink-0 text-slate-400 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-slate-100"
                      aria-hidden="true"
                    />
                  )}
                </button>
              ) : null}
            </div>
          </section>
        ) : null}

        <footer className="mt-6 text-center font-mono text-xs text-slate-400">
          AWS Amplify Gen 2 · Amazon Cognito · us-east-1
        </footer>
      </div>
    </main>
  );
}
