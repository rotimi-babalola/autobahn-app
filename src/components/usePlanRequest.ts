"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { TripPlanResponse } from "@/types/trip-plan";
import type { PlanningMode } from "./ModeSwitcher";

export type PlanRequestState =
  | { readonly status: "idle" }
  | { readonly status: "loading"; readonly requestMode: PlanningMode }
  | { readonly status: "ready"; readonly plan: TripPlanResponse }
  | { readonly status: "error"; readonly error: string };

export const IDLE_PLAN_REQUEST_STATE: PlanRequestState = { status: "idle" };

export interface RunPlanRequestOptions {
  readonly formatError?: (error: unknown) => string;
}

export interface UsePlanRequestOptions {
  readonly initialState?: PlanRequestState;
  readonly defaultErrorMessage?: string;
}

export interface UsePlanRequestResult {
  readonly requestState: PlanRequestState;
  readonly runPlanRequest: (
    mode: PlanningMode,
    executor: (signal: AbortSignal) => Promise<TripPlanResponse>,
    options?: RunPlanRequestOptions,
  ) => Promise<TripPlanResponse | null>;
  readonly cancelActiveRequest: () => void;
}

const DEFAULT_FALLBACK_ERROR = "Unable to plan this trip right now. Please try again.";

function resolveErrorMessage(
  error: unknown,
  fallbackMessage: string,
  formatError?: (error: unknown) => string,
): string {
  if (formatError) {
    const formatted = formatError(error).trim();
    if (formatted.length > 0) {
      return formatted;
    }
  }

  if (error instanceof Error) {
    const message = error.message.trim();
    if (message.length > 0) {
      return message;
    }
  }

  return fallbackMessage;
}

export function usePlanRequest(options: UsePlanRequestOptions = {}): UsePlanRequestResult {
  const { initialState = IDLE_PLAN_REQUEST_STATE, defaultErrorMessage = DEFAULT_FALLBACK_ERROR } =
    options;

  const [requestState, setRequestState] = useState<PlanRequestState>(initialState);
  const abortControllerRef = useRef<AbortController | null>(null);
  const defaultErrorMessageRef = useRef(defaultErrorMessage);
  defaultErrorMessageRef.current = defaultErrorMessage;

  const cancelActiveRequest = useCallback(() => {
    const activeController = abortControllerRef.current;
    abortControllerRef.current = null;
    if (activeController) {
      activeController.abort();
    }
    setRequestState((current) =>
      current.status === "loading" ? IDLE_PLAN_REQUEST_STATE : current,
    );
  }, []);

  const runPlanRequest = useCallback(
    async (
      mode: PlanningMode,
      executor: (signal: AbortSignal) => Promise<TripPlanResponse>,
      runOptions?: RunPlanRequestOptions,
    ): Promise<TripPlanResponse | null> => {
      const previousController = abortControllerRef.current;
      const controller = new AbortController();
      abortControllerRef.current = controller;
      if (previousController) {
        previousController.abort();
      }

      setRequestState({ status: "loading", requestMode: mode });

      try {
        const plan = await executor(controller.signal);
        if (abortControllerRef.current !== controller || controller.signal.aborted) {
          return null;
        }
        abortControllerRef.current = null;
        setRequestState({ status: "ready", plan });
        return plan;
      } catch (error) {
        if (abortControllerRef.current !== controller || controller.signal.aborted) {
          return null;
        }
        abortControllerRef.current = null;
        const message = resolveErrorMessage(
          error,
          defaultErrorMessageRef.current,
          runOptions?.formatError,
        );
        setRequestState({ status: "error", error: message });
        return null;
      }
    },
    [],
  );

  useEffect(() => {
    return () => {
      const activeController = abortControllerRef.current;
      abortControllerRef.current = null;
      if (activeController) {
        activeController.abort();
      }
    };
  }, []);

  return {
    requestState,
    runPlanRequest,
    cancelActiveRequest,
  };
}
