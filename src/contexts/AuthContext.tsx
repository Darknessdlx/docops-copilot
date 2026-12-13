import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import {
  confirmSignUp,
  fetchAuthSession,
  fetchUserAttributes,
  getCurrentUser,
  resendSignUpCode,
  signIn,
  signOut,
  signUp,
} from 'aws-amplify/auth';
import { Hub } from 'aws-amplify/utils';
import { extractUserRoleFromGroups, type DocOpsRole } from '../lib/types';

export type AuthStatus = 'loading' | 'unauthenticated' | 'authenticated';

export interface AuthUser {
  readonly userId: string;
  readonly email: string;
  readonly role: DocOpsRole;
  readonly groups: readonly string[];
}

export interface SignInOutcome {
  readonly status: 'SIGNED_IN' | 'CONFIRM_SIGN_UP';
  readonly message?: string;
}

export interface AuthContextValue {
  readonly status: AuthStatus;
  readonly user: AuthUser | null;
  readonly isFinanceApprover: boolean;
  readonly signInWithPassword: (email: string, password: string) => Promise<SignInOutcome>;
  readonly signUpAccount: (
    email: string,
    password: string,
  ) => Promise<{ readonly nextStep: 'CONFIRM_SIGN_UP' | 'DONE' }>;
  readonly confirmAccount: (email: string, confirmationCode: string) => Promise<void>;
  readonly resendConfirmationCode: (email: string) => Promise<void>;
  readonly signOutUser: () => Promise<void>;
  readonly refreshSession: () => Promise<void>;
}

interface AuthProviderProps {
  readonly children: ReactNode;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function extractErrorInfo(error: unknown): { readonly name: string; readonly message: string } {
  if (error instanceof Error) {
    return { name: error.name, message: error.message };
  }
  if (typeof error === 'object' && error !== null) {
    const name = 'name' in error && typeof error.name === 'string' ? error.name : '';
    const message = 'message' in error && typeof error.message === 'string' ? error.message : '';
    return { name, message };
  }
  if (typeof error === 'string') {
    return { name: '', message: error };
  }
  return { name: '', message: '' };
}

export function mapCognitoErrorToSpanish(error: unknown): string {
  const { name, message } = extractErrorInfo(error);
  const normalizedMessage = message.toLowerCase();

  if (
    name === 'NetworkError' ||
    normalizedMessage.includes('network error') ||
    normalizedMessage.includes('failed to fetch') ||
    normalizedMessage.includes('networkerror')
  ) {
    return 'Error de red al conectar con Amazon Cognito. Verifica tu conexión a internet e inténtalo nuevamente.';
  }

  switch (name) {
    case 'NotAuthorizedException':
      return 'Correo electrónico o contraseña incorrectos. Verifica tus credenciales e inténtalo de nuevo.';
    case 'UserNotFoundException':
      return 'No existe una cuenta registrada con ese correo electrónico.';
    case 'UsernameExistsException':
    case 'AliasExistsException':
      return 'Ya existe una cuenta registrada con este correo electrónico.';
    case 'InvalidPasswordException':
      return 'La contraseña no cumple con la política de seguridad de Cognito (mínimo 8 caracteres con mayúsculas, minúsculas, números y símbolos).';
    case 'CodeMismatchException':
      return 'El código de verificación ingresado es incorrecto. Revísalo e inténtalo nuevamente.';
    case 'ExpiredCodeException':
      return 'El código de verificación ha expirado. Solicita un nuevo código para continuar.';
    case 'UserNotConfirmedException':
      return 'Tu cuenta aún no está confirmada. Ingresa el código de verificación enviado a tu correo electrónico.';
    case 'LimitExceededException':
      return 'Se superó el límite de intentos permitidos. Espera unos minutos antes de volver a intentarlo.';
    case 'TooManyRequestsException':
      return 'Demasiadas solicitudes consecutivas hacia Amazon Cognito. Intenta de nuevo en unos segundos.';
    case 'InvalidParameterException':
      return 'Los datos ingresados no son válidos. Verifica el formato del correo electrónico y la información solicitada.';
    case 'UserAlreadyAuthenticatedException':
      return 'Ya existe una sesión activa en este navegador. Cierra sesión o recarga la página antes de continuar.';
    case 'CodeDeliveryFailureException':
      return 'No fue posible enviar el código de verificación al correo indicado. Inténtalo nuevamente en unos momentos.';
    case 'UserLambdaValidationException':
      return 'La validación de registro en Cognito rechazó la solicitud. Revisa los datos e inténtalo de nuevo.';
    case 'AuthTokenConfigException':
      return 'La configuración de autenticación de Amplify no está disponible. Verifica amplify_outputs.json.';
    case 'EmptySignInUsername':
    case 'EmptySignUpUsername':
      return 'Ingresa tu correo electrónico para continuar.';
    case 'EmptySignInPassword':
    case 'EmptySignUpPassword':
      return 'Ingresa tu contraseña para continuar.';
    case 'EmptyConfirmSignUpCode':
      return 'Ingresa el código de verificación enviado a tu correo.';
    case 'Error':
    case '':
      if (message.trim().length > 0) {
        return message.trim();
      }
      return 'Ocurrió un error inesperado al autenticar con Amazon Cognito.';
    default:
      if (message.trim().length > 0) {
        return `No se pudo completar la autenticación (${name}): ${message.trim()}`;
      }
      return `Ocurrió un error inesperado en Amazon Cognito (${name}).`;
  }
}

function toTranslatedAuthError(error: unknown): Error {
  const { name } = extractErrorInfo(error);
  const translatedMessage = mapCognitoErrorToSpanish(error);
  const translatedError = new Error(translatedMessage, { cause: error });
  if (name.length > 0 && name !== 'Error') {
    translatedError.name = name;
  }
  return translatedError;
}

async function resolveAuthenticatedUser(forceRefresh: boolean): Promise<AuthUser | null> {
  const currentUser = await getCurrentUser();
  const session = await fetchAuthSession(forceRefresh ? { forceRefresh: true } : undefined);
  const accessToken = session.tokens?.accessToken;
  if (!accessToken) {
    return null;
  }

  const rawGroups: unknown = accessToken.payload['cognito:groups'];
  const { role, groups } = extractUserRoleFromGroups(rawGroups);

  const rawIdTokenEmail: unknown = session.tokens?.idToken?.payload['email'];
  let email = typeof rawIdTokenEmail === 'string' ? rawIdTokenEmail.trim() : '';

  if (email.length === 0) {
    try {
      const attributes = await fetchUserAttributes();
      if (typeof attributes.email === 'string' && attributes.email.trim().length > 0) {
        email = attributes.email.trim();
      }
    } catch {
      // Si fetchUserAttributes falla por permisos o red, se conserva el respaldo local.
    }
  }

  if (email.length === 0) {
    const loginId = currentUser.signInDetails?.loginId?.trim() ?? '';
    email = loginId.length > 0 ? loginId : currentUser.username;
  }

  return {
    userId: currentUser.userId,
    email,
    role,
    groups,
  };
}

export function AuthProvider({ children }: AuthProviderProps): ReactElement {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<AuthUser | null>(null);
  const isMountedRef = useRef(true);
  const sessionRequestIdRef = useRef(0);

  const syncSession = useCallback(async (forceRefresh: boolean): Promise<AuthUser | null> => {
    const requestId = sessionRequestIdRef.current + 1;
    sessionRequestIdRef.current = requestId;

    try {
      const resolvedUser = await resolveAuthenticatedUser(forceRefresh);
      if (!isMountedRef.current || requestId !== sessionRequestIdRef.current) {
        return resolvedUser;
      }
      if (resolvedUser) {
        setUser(resolvedUser);
        setStatus('authenticated');
        return resolvedUser;
      }
      setUser(null);
      setStatus('unauthenticated');
      return null;
    } catch {
      if (isMountedRef.current && requestId === sessionRequestIdRef.current) {
        setUser(null);
        setStatus('unauthenticated');
      }
      return null;
    }
  }, []);

  const refreshSession = useCallback(async (): Promise<void> => {
    await syncSession(false);
  }, [syncSession]);

  useEffect(() => {
    isMountedRef.current = true;
    void refreshSession();

    const unsubscribe = Hub.listen('auth', ({ payload }) => {
      switch (payload.event) {
        case 'signedIn':
        case 'tokenRefresh':
          void refreshSession();
          break;
        case 'signedOut':
        case 'tokenRefresh_failure':
          sessionRequestIdRef.current += 1;
          if (isMountedRef.current) {
            setUser(null);
            setStatus('unauthenticated');
          }
          break;
        case 'signInWithRedirect':
        case 'signInWithRedirect_failure':
        case 'customOAuthState':
          break;
      }
    });

    return () => {
      isMountedRef.current = false;
      unsubscribe();
    };
  }, [refreshSession]);

  const signInWithPassword = useCallback(
    async (email: string, password: string): Promise<SignInOutcome> => {
      const normalizedEmail = email.trim();
      if (normalizedEmail.length === 0) {
        throw new Error('Ingresa tu correo electrónico para iniciar sesión.');
      }
      if (password.length === 0) {
        throw new Error('Ingresa tu contraseña para iniciar sesión.');
      }

      const attemptSignIn = async () => {
        return signIn({
          username: normalizedEmail,
          password,
        });
      };

      let result: Awaited<ReturnType<typeof signIn>>;
      try {
        result = await attemptSignIn();
      } catch (initialError: unknown) {
        const initialInfo = extractErrorInfo(initialError);
        if (initialInfo.name === 'UserAlreadyAuthenticatedException') {
          try {
            await signOut();
            result = await attemptSignIn();
          } catch (retryError: unknown) {
            if (extractErrorInfo(retryError).name === 'UserNotConfirmedException') {
              return {
                status: 'CONFIRM_SIGN_UP',
                message: mapCognitoErrorToSpanish(retryError),
              };
            }
            throw toTranslatedAuthError(retryError);
          }
        } else if (initialInfo.name === 'UserNotConfirmedException') {
          return {
            status: 'CONFIRM_SIGN_UP',
            message: mapCognitoErrorToSpanish(initialError),
          };
        } else {
          throw toTranslatedAuthError(initialError);
        }
      }

      if (result.nextStep.signInStep === 'CONFIRM_SIGN_UP') {
        return {
          status: 'CONFIRM_SIGN_UP',
          message:
            'Tu cuenta aún no está confirmada. Ingresa el código de verificación enviado a tu correo.',
        };
      }

      if (result.isSignedIn || result.nextStep.signInStep === 'DONE') {
        const refreshedUser = await syncSession(true);
        if (!refreshedUser) {
          throw new Error(
            'La sesión fue autenticada en Cognito pero no se pudieron leer los tokens de acceso.',
          );
        }
        return { status: 'SIGNED_IN' };
      }

      throw new Error(
        `Tu cuenta requiere un paso adicional de verificación en Cognito (${result.nextStep.signInStep}).`,
      );
    },
    [syncSession],
  );

  const signUpAccount = useCallback(
    async (
      email: string,
      password: string,
    ): Promise<{ readonly nextStep: 'CONFIRM_SIGN_UP' | 'DONE' }> => {
      const normalizedEmail = email.trim();
      if (normalizedEmail.length === 0) {
        throw new Error('Ingresa un correo electrónico válido para crear tu cuenta.');
      }
      if (password.length === 0) {
        throw new Error('Ingresa una contraseña segura para crear tu cuenta.');
      }

      try {
        const result = await signUp({
          username: normalizedEmail,
          password,
          options: {
            userAttributes: {
              email: normalizedEmail,
            },
          },
        });

        if (result.nextStep.signUpStep === 'CONFIRM_SIGN_UP') {
          return { nextStep: 'CONFIRM_SIGN_UP' };
        }
        return { nextStep: 'DONE' };
      } catch (error: unknown) {
        throw toTranslatedAuthError(error);
      }
    },
    [],
  );

  const confirmAccount = useCallback(
    async (email: string, confirmationCode: string): Promise<void> => {
      const normalizedEmail = email.trim();
      const normalizedCode = confirmationCode.trim();
      if (normalizedEmail.length === 0) {
        throw new Error('Ingresa el correo electrónico de la cuenta a confirmar.');
      }
      if (normalizedCode.length === 0) {
        throw new Error('Ingresa el código de verificación recibido en tu correo.');
      }

      try {
        await confirmSignUp({
          username: normalizedEmail,
          confirmationCode: normalizedCode,
        });
      } catch (error: unknown) {
        throw toTranslatedAuthError(error);
      }
    },
    [],
  );

  const resendConfirmationCode = useCallback(async (email: string): Promise<void> => {
    const normalizedEmail = email.trim();
    if (normalizedEmail.length === 0) {
      throw new Error('Ingresa tu correo electrónico para reenviar el código de verificación.');
    }

    try {
      await resendSignUpCode({
        username: normalizedEmail,
      });
    } catch (error: unknown) {
      throw toTranslatedAuthError(error);
    }
  }, []);

  const signOutUser = useCallback(async (): Promise<void> => {
    sessionRequestIdRef.current += 1;
    try {
      await signOut();
    } catch (error: unknown) {
      throw toTranslatedAuthError(error);
    } finally {
      if (isMountedRef.current) {
        setUser(null);
        setStatus('unauthenticated');
      }
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      isFinanceApprover: user?.role === 'FINANCE_APPROVER',
      signInWithPassword,
      signUpAccount,
      confirmAccount,
      resendConfirmationCode,
      signOutUser,
      refreshSession,
    }),
    [
      status,
      user,
      signInWithPassword,
      signUpAccount,
      confirmAccount,
      resendConfirmationCode,
      signOutUser,
      refreshSession,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth debe utilizarse dentro de un <AuthProvider>.');
  }
  return context;
}
