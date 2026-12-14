import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DEMO_SCENARIO_STEPS,
  formatDemoProgressLabel,
  summarizePreflight,
  type DemoPreflightMatch,
  type DemoPreflightSummary,
} from '../lib/demoKit';
import {
  fetchDemoAssets,
  isAbortError,
  runDemoPreflight,
  runDemoScenario,
  type DemoAsset,
  type DemoRunState,
  type DemoStepState,
} from '../lib/demoKitRunner';
import type { DocOpsDocument } from '../lib/types';

export interface DemoPendingPreflightState {
  readonly assets: readonly DemoAsset[];
  readonly matches: readonly DemoPreflightMatch[];
  readonly summary: DemoPreflightSummary;
}

export interface UseDemoKitRunnerResult {
  readonly isRunning: boolean;
  readonly isLocked: boolean;
  readonly isBannerVisible: boolean;
  readonly runState: DemoRunState | null;
  readonly pendingPreflight: DemoPendingPreflightState | null;
  readonly errorMessage: string | null;
  readonly cancelledNotice: string | null;
  readonly startDemo: () => Promise<void>;
  readonly confirmPreflightContinue: () => Promise<void>;
  readonly confirmPreflightAfterReset: (resetAction: () => Promise<void>) => Promise<void>;
  readonly cancelPreflight: () => void;
  readonly cancelWait: () => void;
  readonly dismissBanner: () => void;
}

function createInitialStepStates(): readonly DemoStepState[] {
  return DEMO_SCENARIO_STEPS.map((step) => ({
    step,
    status: 'pending',
  }));
}

function extractDemoErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    const trimmed = error.message.trim();
    return trimmed.length > 0 ? trimmed : error.name;
  }
  if (typeof error === 'string') {
    const trimmed = error.trim();
    return trimmed.length > 0 ? trimmed : 'Error inesperado al ejecutar el escenario demo.';
  }
  return 'No se pudo completar el escenario demo en AWS.';
}

/**
 * Controla el ciclo de vida del escenario demo real de 3 documentos contra Amazon S3,
 * EventBridge, Textract, Bedrock y caché SHA-256 en DynamoDB.
 */
export function useDemoKitRunner(
  uploadedByEmail: string,
  documents: readonly DocOpsDocument[],
): UseDemoKitRunnerResult {
  const [isRunning, setIsRunning] = useState(false);
  const [isBannerDismissed, setIsBannerDismissed] = useState(false);
  const [runState, setRunState] = useState<DemoRunState | null>(null);
  const [pendingPreflight, setPendingPreflight] = useState<DemoPendingPreflightState | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [cancelledNotice, setCancelledNotice] = useState<string | null>(null);

  const documentsRef = useRef<readonly DocOpsDocument[]>(documents);
  const uploadedByEmailRef = useRef(uploadedByEmail);
  const runningLockRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    documentsRef.current = documents;
  }, [documents]);

  useEffect(() => {
    uploadedByEmailRef.current = uploadedByEmail;
  }, [uploadedByEmail]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      runningLockRef.current = false;
    };
  }, []);

  const readLiveDocument = useCallback((documentId: string): DocOpsDocument | null => {
    return documentsRef.current.find((doc) => doc.id === documentId) ?? null;
  }, []);

  const executeScenario = useCallback(
    async (assets: readonly DemoAsset[], controller: AbortController): Promise<void> => {
      const result = await runDemoScenario(assets, {
        uploadedByEmail: uploadedByEmailRef.current,
        readLiveDocument,
        onProgress: (nextState) => {
          if (isMountedRef.current) {
            setRunState(nextState);
          }
        },
        signal: controller.signal,
      });

      if (!isMountedRef.current) {
        return;
      }

      setRunState(result.finalState);
      if (!result.ok && result.errorMessage) {
        setErrorMessage(result.errorMessage);
      }
    },
    [readLiveDocument],
  );

  const runLockedTask = useCallback(
    async (task: (controller: AbortController) => Promise<void>): Promise<void> => {
      if (runningLockRef.current) {
        return;
      }

      runningLockRef.current = true;
      setIsRunning(true);
      setIsBannerDismissed(false);
      setErrorMessage(null);
      setCancelledNotice(null);

      const controller = new AbortController();
      abortControllerRef.current = controller;

      try {
        await task(controller);
      } catch (error: unknown) {
        if (!isMountedRef.current) {
          return;
        }
        if (isAbortError(error)) {
          setCancelledNotice(
            'Espera del escenario demo cancelada. Los documentos ya subidos continúan procesándose en la bandeja en vivo.',
          );
          setRunState((prev) =>
            prev
              ? {
                  ...prev,
                  label: 'Espera cancelada por el usuario',
                  stepStates: prev.stepStates.map((stepItem) =>
                    stepItem.status === 'running'
                      ? {
                          ...stepItem,
                          status: 'pending',
                          detail: 'Espera cancelada; revisa el estado en la bandeja en vivo.',
                        }
                      : stepItem,
                  ),
                }
              : null,
          );
        } else {
          const message = extractDemoErrorMessage(error);
          const total = DEMO_SCENARIO_STEPS.length;
          setErrorMessage(message);
          setRunState((prev) => ({
            phase: 'FAILED',
            activeStepIndex: prev?.activeStepIndex ?? 0,
            label: formatDemoProgressLabel((prev?.activeStepIndex ?? 0) + 1, total, 'FAILED'),
            stepStates: prev?.stepStates ?? createInitialStepStates(),
            errorMessage: message,
          }));
        }
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
        runningLockRef.current = false;
        if (isMountedRef.current) {
          setIsRunning(false);
        }
      }
    },
    [],
  );

  const startDemo = useCallback(async (): Promise<void> => {
    if (pendingPreflight !== null || runningLockRef.current) {
      return;
    }

    setIsBannerDismissed(false);

    await runLockedTask(async (controller) => {
      setPendingPreflight(null);

      const total = DEMO_SCENARIO_STEPS.length;
      setRunState({
        phase: 'PREFLIGHT',
        activeStepIndex: 0,
        label: formatDemoProgressLabel(1, total, 'PREFLIGHT'),
        stepStates: createInitialStepStates(),
      });

      const assets = await fetchDemoAssets(controller.signal);
      if (controller.signal.aborted || !isMountedRef.current) {
        return;
      }

      const matches = await runDemoPreflight(assets);
      if (controller.signal.aborted || !isMountedRef.current) {
        return;
      }

      const summary = summarizePreflight(matches);
      if (summary.hasExistingOriginals) {
        setPendingPreflight({ assets, matches, summary });
        return;
      }

      await executeScenario(assets, controller);
    });
  }, [executeScenario, pendingPreflight, runLockedTask]);

  const confirmPreflightContinue = useCallback(async (): Promise<void> => {
    if (!pendingPreflight) {
      return;
    }

    const assets = pendingPreflight.assets;
    setPendingPreflight(null);

    await runLockedTask(async (controller) => {
      await executeScenario(assets, controller);
    });
  }, [executeScenario, pendingPreflight, runLockedTask]);

  const confirmPreflightAfterReset = useCallback(
    async (resetAction: () => Promise<void>): Promise<void> => {
      if (!pendingPreflight || runningLockRef.current) {
        return;
      }

      const assets = pendingPreflight.assets;

      await runLockedTask(async (controller) => {
        await resetAction();
        if (controller.signal.aborted || !isMountedRef.current) {
          return;
        }
        setPendingPreflight(null);
        await executeScenario(assets, controller);
      });
    },
    [executeScenario, pendingPreflight, runLockedTask],
  );

  const cancelPreflight = useCallback((): void => {
    setPendingPreflight(null);
    setRunState(null);
    setErrorMessage(null);
    setCancelledNotice(null);
    setIsBannerDismissed(true);
  }, []);

  const cancelWait = useCallback((): void => {
    abortControllerRef.current?.abort();
  }, []);

  const dismissBanner = useCallback((): void => {
    if (runningLockRef.current || pendingPreflight !== null) {
      return;
    }
    setIsBannerDismissed(true);
    setRunState(null);
    setErrorMessage(null);
    setCancelledNotice(null);
  }, [pendingPreflight]);

  const isLocked = isRunning || pendingPreflight !== null;
  const hasState =
    isLocked ||
    runState !== null ||
    errorMessage !== null ||
    cancelledNotice !== null;
  const isBannerVisible = isLocked || (hasState && !isBannerDismissed);

  return {
    isRunning,
    isLocked,
    isBannerVisible,
    runState,
    pendingPreflight,
    errorMessage,
    cancelledNotice,
    startDemo,
    confirmPreflightContinue,
    confirmPreflightAfterReset,
    cancelPreflight,
    cancelWait,
    dismissBanner,
  };
}
