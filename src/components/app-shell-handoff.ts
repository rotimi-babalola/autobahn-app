"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Locale } from "@/i18n/types";
import { normalizeAutobahnId, type VehicleFuelType } from "@/lib/domain";
import { extractLocaleFromPathname, stripQueryAndHash } from "@/lib/locale-routing";
import type {
  CorridorDraftState,
  MapFocusTarget,
  MobileView,
  TripDraftState,
} from "./app-shell-types";
import type { PlanningMode } from "./ModeSwitcher";
import { IDLE_PLAN_REQUEST_STATE, type PlanRequestState } from "./usePlanRequest";

export const APP_SHELL_HANDOFF_TTL_MS = 15_000;

export interface PlanningControlsSnapshot {
  readonly mode: PlanningMode;
  readonly vehicleType: VehicleFuelType;
  readonly departureValue: string;
  readonly tripDraft: TripDraftState;
  readonly corridorDraft: CorridorDraftState;
}

export interface AppShellSessionState extends PlanningControlsSnapshot {
  readonly requestState: PlanRequestState;
  readonly focusedItem: MapFocusTarget | null;
  readonly mobileView: MobileView;
}

export interface UseAppShellHandoffOptions {
  readonly locale: Locale;
  readonly defaults: {
    readonly mode: PlanningMode;
    readonly vehicleType: VehicleFuelType;
    readonly tripDraft?: TripDraftState;
    readonly corridorDraft?: CorridorDraftState;
    readonly requestState?: PlanRequestState;
  };
}

export interface UseAppShellHandoffResult {
  readonly initialControls: PlanningControlsSnapshot;
  readonly initialRequestState: PlanRequestState | undefined;
  readonly initialFocusedItem: MapFocusTarget | null;
  readonly initialMobileView: MobileView;
  readonly captureForLocaleSwitch: (nextLocale: Locale, state: AppShellSessionState) => void;
}

interface AppShellHandoffRecord {
  readonly targetLocale: Locale;
  readonly scopeKey: string;
  readonly capturedAt: number;
  readonly state: AppShellSessionState;
}

const INITIAL_TRIP_DRAFT: TripDraftState = {
  originText: "",
  originSuggestion: null,
  destinationText: "",
  destinationSuggestion: null,
};

const INITIAL_CORRIDOR_DRAFT: CorridorDraftState = {
  roadId: "",
};

let pendingHandoff: AppShellHandoffRecord | null = null;

function getLocaleAgnosticPathname(): string {
  if (typeof window === "undefined") {
    return "/";
  }

  const cleanPath = stripQueryAndHash(window.location.pathname);
  const locale = extractLocaleFromPathname(cleanPath);
  if (locale === null) {
    return cleanPath;
  }

  const withoutLocale = cleanPath.slice(locale.length + 1);
  return withoutLocale.length === 0 ? "/" : withoutLocale;
}

function getTripEndpointScopeKey(
  text: string | undefined,
  suggestion: TripDraftState["originSuggestion"] | undefined,
): string {
  if (suggestion) {
    return `${suggestion.point.lat},${suggestion.point.lon}`;
  }
  return text?.trim() ?? "";
}

function buildHandoffScopeKey(defaults: UseAppShellHandoffOptions["defaults"]): string {
  const subPath = getLocaleAgnosticPathname();
  const rawRoadId = defaults.corridorDraft?.roadId ?? "";
  const corridorKey = normalizeAutobahnId(rawRoadId) ?? rawRoadId.trim();
  const originKey = getTripEndpointScopeKey(
    defaults.tripDraft?.originText,
    defaults.tripDraft?.originSuggestion,
  );
  const destinationKey = getTripEndpointScopeKey(
    defaults.tripDraft?.destinationText,
    defaults.tripDraft?.destinationSuggestion,
  );
  return `${subPath}|${defaults.mode}|${corridorKey}|${originKey}->${destinationKey}`;
}

function isRecordExpired(record: AppShellHandoffRecord, now = Date.now()): boolean {
  return now - record.capturedAt > APP_SHELL_HANDOFF_TTL_MS;
}

function normalizeRequestStateForHandoff(requestState: PlanRequestState): PlanRequestState {
  // Only completed plans carry locale-independent data across a route switch.
  // In-flight requests are aborted on unmount, and error messages are already pre-localized.
  return requestState.status === "ready" ? requestState : IDLE_PLAN_REQUEST_STATE;
}

function captureHandoffRecord(
  targetLocale: Locale,
  scopeKey: string,
  state: AppShellSessionState,
): AppShellHandoffRecord | null {
  if (typeof window === "undefined") {
    return null;
  }

  const normalizedRequestState = normalizeRequestStateForHandoff(state.requestState);
  const record: AppShellHandoffRecord = {
    targetLocale,
    scopeKey,
    capturedAt: Date.now(),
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

function peekHandoffRecord(locale: Locale, scopeKey: string): AppShellHandoffRecord | null {
  if (typeof window === "undefined" || pendingHandoff === null) {
    return null;
  }

  if (isRecordExpired(pendingHandoff)) {
    pendingHandoff = null;
    return null;
  }

  if (pendingHandoff.targetLocale !== locale || pendingHandoff.scopeKey !== scopeKey) {
    return null;
  }

  return pendingHandoff;
}

function consumeHandoffRecord(record: AppShellHandoffRecord): void {
  if (pendingHandoff === record) {
    pendingHandoff = null;
  }
}

function discardStaleHandoffRecord(mountedLocale: Locale, mountedScopeKey: string): void {
  if (
    pendingHandoff !== null &&
    (pendingHandoff.targetLocale !== mountedLocale ||
      pendingHandoff.scopeKey !== mountedScopeKey ||
      isRecordExpired(pendingHandoff))
  ) {
    pendingHandoff = null;
  }
}

export function useAppShellHandoff({
  locale,
  defaults,
}: UseAppShellHandoffOptions): UseAppShellHandoffResult {
  const [scopeKey] = useState<string>(() => buildHandoffScopeKey(defaults));
  const [restoredHandoff] = useState<AppShellHandoffRecord | null>(() =>
    peekHandoffRecord(locale, scopeKey),
  );
  const initialMountLocaleRef = useRef(locale);
  const initialMountScopeKeyRef = useRef(scopeKey);
  const capturedRecordRef = useRef<AppShellHandoffRecord | null>(null);

  const [initialControls] = useState<PlanningControlsSnapshot>(() => ({
    mode: restoredHandoff?.state.mode ?? defaults.mode,
    vehicleType: restoredHandoff?.state.vehicleType ?? defaults.vehicleType,
    departureValue: restoredHandoff?.state.departureValue ?? "",
    tripDraft:
      restoredHandoff?.state.tripDraft ??
      (defaults.tripDraft ? { ...defaults.tripDraft } : INITIAL_TRIP_DRAFT),
    corridorDraft:
      restoredHandoff?.state.corridorDraft ??
      (defaults.corridorDraft ? { ...defaults.corridorDraft } : INITIAL_CORRIDOR_DRAFT),
  }));

  useEffect(() => {
    if (restoredHandoff !== null) {
      consumeHandoffRecord(restoredHandoff);
      return;
    }
    discardStaleHandoffRecord(initialMountLocaleRef.current, initialMountScopeKeyRef.current);
  }, [restoredHandoff]);

  useEffect(() => {
    if (capturedRecordRef.current !== null && capturedRecordRef.current.targetLocale === locale) {
      consumeHandoffRecord(capturedRecordRef.current);
      capturedRecordRef.current = null;
    }
  }, [locale]);

  const captureForLocaleSwitch = useCallback(
    (nextLocale: Locale, state: AppShellSessionState) => {
      capturedRecordRef.current = captureHandoffRecord(nextLocale, scopeKey, state);
    },
    [scopeKey],
  );

  return {
    initialControls,
    initialRequestState: restoredHandoff?.state.requestState ?? defaults.requestState,
    initialFocusedItem: restoredHandoff?.state.focusedItem ?? null,
    initialMobileView: restoredHandoff?.state.mobileView ?? "list",
    captureForLocaleSwitch,
  };
}

export function resetAppShellHandoff(): void {
  pendingHandoff = null;
}
