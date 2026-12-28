"use client";

import type { Locale } from "@/i18n/types";
import type { VehicleFuelType } from "@/lib/domain";
import type {
  CorridorDraftState,
  MapFocusTarget,
  MobileView,
  TripDraftState,
} from "./app-shell-types";
import type { PlanningMode } from "./ModeSwitcher";
import { IDLE_PLAN_REQUEST_STATE, type PlanRequestState } from "./usePlanRequest";

export interface AppShellSessionState {
  readonly mode: PlanningMode;
  readonly vehicleType: VehicleFuelType;
  readonly departureValue: string;
  readonly tripDraft: TripDraftState;
  readonly corridorDraft: CorridorDraftState;
  readonly requestState: PlanRequestState;
  readonly focusedItem: MapFocusTarget | null;
  readonly mobileView: MobileView;
}

export interface AppShellHandoffRecord {
  readonly targetLocale: Locale;
  readonly state: AppShellSessionState;
}

let pendingHandoff: AppShellHandoffRecord | null = null;

function normalizeRequestStateForHandoff(requestState: PlanRequestState): PlanRequestState {
  // In-flight requests are aborted on unmount; normalize to idle so the remounted shell never spins forever.
  return requestState.status === "loading" ? IDLE_PLAN_REQUEST_STATE : requestState;
}

export function captureAppShellHandoff(
  targetLocale: Locale,
  state: AppShellSessionState,
): AppShellHandoffRecord | null {
  if (typeof window === "undefined") {
    return null;
  }

  const normalizedRequestState = normalizeRequestStateForHandoff(state.requestState);
  const record: AppShellHandoffRecord = {
    targetLocale,
    state: {
      mode: state.mode,
      vehicleType: state.vehicleType,
      departureValue: state.departureValue,
      tripDraft: { ...state.tripDraft },
      corridorDraft: { ...state.corridorDraft },
      requestState: normalizedRequestState,
      focusedItem: normalizedRequestState.status === "ready" ? state.focusedItem : null,
      mobileView: state.mobileView,
    },
  };

  pendingHandoff = record;
  return record;
}

export function peekAppShellHandoff(locale: Locale): AppShellHandoffRecord | null {
  if (typeof window === "undefined") {
    return null;
  }

  if (pendingHandoff === null || pendingHandoff.targetLocale !== locale) {
    return null;
  }

  return pendingHandoff;
}

export function consumeAppShellHandoff(record: AppShellHandoffRecord): void {
  if (pendingHandoff === record) {
    pendingHandoff = null;
  }
}

export function discardStaleAppShellHandoff(mountedLocale: Locale): void {
  if (pendingHandoff !== null && pendingHandoff.targetLocale !== mountedLocale) {
    pendingHandoff = null;
  }
}

export function resetAppShellHandoff(): void {
  pendingHandoff = null;
}
