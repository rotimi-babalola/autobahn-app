"use client";

import {
  memo,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
  type RefObject,
  type SetStateAction,
} from "react";
import { useBeforeLocaleChange, useI18n } from "@/i18n/provider";
import { ensureValidDeparture, formatLocalDateTimeInput } from "@/lib/departure-time";
import type { VehicleFuelType } from "@/lib/domain";
import type { SavedEntry } from "@/lib/saved-trips";
import {
  mapCorridorApiError,
  mapTripApiError,
  submitCorridorPlan,
  submitTripPlan,
  type CorridorPlanParams,
} from "@/lib/trip-api";
import type { TripPlanRequest, TripPlanResponse } from "@/types/trip-plan";
import { AppHeader } from "./AppHeader";
import { FallbackResultsSurface } from "./AppShellFallbacks";
import { AutobahnMap } from "./AutobahnMap";
import {
  captureAppShellHandoff,
  consumeAppShellHandoff,
  discardStaleAppShellHandoff,
  peekAppShellHandoff,
  type AppShellHandoffRecord,
} from "./app-shell-handoff";
import {
  type AppShellSlotProps,
  type CorridorDraftState,
  type MapFocusKind,
  type MapFocusTarget,
  type MobileView,
  type TripDraftState,
} from "./app-shell-types";
import { CorridorPicker } from "./CorridorPicker";
import { MOBILE_VIEWPORT_BREAKPOINT_PX } from "./map-geometry";
import { ModeSwitcher, type PlanningMode } from "./ModeSwitcher";
import { SavedTripsBar } from "./SavedTripsBar";
import { SegmentedPillGroup } from "./SegmentedPillGroup";
import { TripPlannerForm } from "./TripPlannerForm";
import { TripResultsPanel } from "./TripResultsPanel";
import { useAutobahnCatalog, type AutobahnCatalogState } from "./useAutobahnCatalog";
import {
  usePlanRequest,
  type PlanRequestState,
  type RunPlanRequestOptions,
} from "./usePlanRequest";

export type {
  AppShellSlotProps,
  AutobahnCatalogState,
  CorridorDraftState,
  MapFocusKind,
  MapFocusTarget,
  MobileView,
  PlanningMode,
  PlanRequestState,
  RunPlanRequestOptions,
  TripDraftState,
};

export interface AppShellController {
  readonly mode: PlanningMode;
  readonly setMode: (nextMode: PlanningMode) => void;
  readonly vehicleType: VehicleFuelType;
  readonly setVehicleType: (nextVehicle: VehicleFuelType) => void;
  readonly departureValue: string;
  readonly setDepartureValue: (nextValue: string) => void;
  readonly tripDraft: TripDraftState;
  readonly setTripDraft: Dispatch<SetStateAction<TripDraftState>>;
  readonly corridorDraft: CorridorDraftState;
  readonly setCorridorDraft: Dispatch<SetStateAction<CorridorDraftState>>;
  readonly roadCatalog: AutobahnCatalogState;
  readonly retryRoads: () => void;
  readonly subscribeValidationReset: (listener: () => void) => () => void;
  readonly requestState: PlanRequestState;
  readonly submitTrip: (payload: TripPlanRequest) => Promise<TripPlanResponse | null>;
  readonly submitCorridor: (
    roadId: string,
    params: CorridorPlanParams,
  ) => Promise<TripPlanResponse | null>;
  readonly reloadSavedEntry: (entry: SavedEntry) => void;
  readonly runPlanRequest: (
    mode: PlanningMode,
    executor: (signal: AbortSignal) => Promise<TripPlanResponse>,
    options?: RunPlanRequestOptions,
  ) => Promise<TripPlanResponse | null>;
  readonly cancelActiveRequest: () => void;
  readonly setMobileView: (view: MobileView) => void;
}

export interface AppShellProps {
  readonly renderTripPanel?: (controller: AppShellController) => ReactNode;
  readonly renderCorridorPanel?: (controller: AppShellController) => ReactNode;
  readonly renderSavedTripsBar?: (controller: AppShellController) => ReactNode;
  readonly renderResults?: (props: AppShellSlotProps) => ReactNode;
  readonly renderMap?: (props: AppShellSlotProps) => ReactNode;
  readonly initialMode?: PlanningMode;
  readonly initialVehicleType?: VehicleFuelType;
  readonly initialRequestState?: PlanRequestState;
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

interface PlanningControlsSnapshot {
  readonly mode: PlanningMode;
  readonly vehicleType: VehicleFuelType;
  readonly departureValue: string;
  readonly tripDraft: TripDraftState;
  readonly corridorDraft: CorridorDraftState;
}

interface PlanningControlsSectionProps {
  readonly initialMode: PlanningMode;
  readonly initialVehicleType: VehicleFuelType;
  readonly initialDepartureValue: string;
  readonly initialTripDraft: TripDraftState;
  readonly initialCorridorDraft: CorridorDraftState;
  readonly controlsSnapshotRef: RefObject<PlanningControlsSnapshot>;
  readonly requestState: PlanRequestState;
  readonly runPlanRequest: AppShellController["runPlanRequest"];
  readonly cancelActiveRequest: () => void;
  readonly setMobileView: (view: MobileView) => void;
  readonly renderTripPanel?: (controller: AppShellController) => ReactNode;
  readonly renderCorridorPanel?: (controller: AppShellController) => ReactNode;
  readonly renderSavedTripsBar?: (controller: AppShellController) => ReactNode;
}

const PlanningControlsSection = memo(function PlanningControlsSection({
  initialMode,
  initialVehicleType,
  initialDepartureValue,
  initialTripDraft,
  initialCorridorDraft,
  controlsSnapshotRef,
  requestState,
  runPlanRequest,
  cancelActiveRequest,
  setMobileView,
  renderTripPanel,
  renderCorridorPanel,
  renderSavedTripsBar,
}: PlanningControlsSectionProps) {
  const { dictionary } = useI18n();
  const dictionaryRef = useRef(dictionary);
  const validationResetListenersRef = useRef<Set<() => void> | null>(null);
  const baseId = useId();
  const tripTabId = `${baseId}-tab-trip`;
  const corridorTabId = `${baseId}-tab-corridor`;
  const tripPanelId = `${baseId}-panel-trip`;
  const corridorPanelId = `${baseId}-panel-corridor`;

  const [mode, setMode] = useState<PlanningMode>(initialMode);
  const [vehicleType, setVehicleType] = useState<VehicleFuelType>(initialVehicleType);
  const [departureValue, setDepartureValue] = useState<string>(initialDepartureValue);
  const [tripDraft, setTripDraft] = useState<TripDraftState>(initialTripDraft);
  const [corridorDraft, setCorridorDraft] = useState<CorridorDraftState>(initialCorridorDraft);
  const { roadCatalog, retryRoads } = useAutobahnCatalog(
    mode === "corridor" && !renderCorridorPanel,
  );

  useEffect(() => {
    dictionaryRef.current = dictionary;
  }, [dictionary]);

  useEffect(() => {
    controlsSnapshotRef.current = {
      mode,
      vehicleType,
      departureValue,
      tripDraft,
      corridorDraft,
    };
  }, [controlsSnapshotRef, mode, vehicleType, departureValue, tripDraft, corridorDraft]);

  useEffect(() => {
    setDepartureValue((current) =>
      current.length > 0 ? current : formatLocalDateTimeInput(new Date()),
    );
  }, []);

  const subscribeValidationReset = useCallback((listener: () => void) => {
    if (validationResetListenersRef.current === null) {
      validationResetListenersRef.current = new Set();
    }
    const listeners = validationResetListenersRef.current;
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  const clearValidationErrors = useCallback(() => {
    if (validationResetListenersRef.current === null) {
      return;
    }
    for (const listener of validationResetListenersRef.current) {
      listener();
    }
  }, []);

  const submitTrip = useCallback(
    (payload: TripPlanRequest) =>
      runPlanRequest("trip", (signal) => submitTripPlan(payload, signal), {
        formatError: (error) => mapTripApiError(error, dictionaryRef.current.tripForm.errors),
      }),
    [runPlanRequest],
  );

  const submitCorridor = useCallback(
    (roadId: string, params: CorridorPlanParams) =>
      runPlanRequest("corridor", (signal) => submitCorridorPlan(roadId, params, signal), {
        formatError: (error) =>
          mapCorridorApiError(error, dictionaryRef.current.corridorForm.errors),
      }),
    [runPlanRequest],
  );

  const reloadSavedEntry = useCallback(
    (entry: SavedEntry) => {
      clearValidationErrors();

      const resolvedDeparture = ensureValidDeparture(departureValue);
      if (resolvedDeparture.updated) {
        setDepartureValue(resolvedDeparture.localValue);
      }

      setVehicleType(entry.vehicleType);

      if (entry.kind === "trip") {
        setMode("trip");
        setTripDraft({
          originText: entry.origin.label,
          originSuggestion: entry.origin,
          destinationText: entry.destination.label,
          destinationSuggestion: entry.destination,
        });

        void submitTrip({
          origin: entry.origin.point,
          destination: entry.destination.point,
          departureIso: resolvedDeparture.iso,
          vehicleType: entry.vehicleType,
        });
        return;
      }

      setMode("corridor");
      setCorridorDraft({ roadId: entry.roadId });

      void submitCorridor(entry.roadId, {
        departureIso: resolvedDeparture.iso,
        vehicleType: entry.vehicleType,
      });
    },
    [departureValue, clearValidationErrors, submitTrip, submitCorridor],
  );

  const controller = useMemo<AppShellController>(
    () => ({
      mode,
      setMode,
      vehicleType,
      setVehicleType,
      departureValue,
      setDepartureValue,
      tripDraft,
      setTripDraft,
      corridorDraft,
      setCorridorDraft,
      roadCatalog,
      retryRoads,
      subscribeValidationReset,
      requestState,
      submitTrip,
      submitCorridor,
      reloadSavedEntry,
      runPlanRequest,
      cancelActiveRequest,
      setMobileView,
    }),
    [
      mode,
      vehicleType,
      departureValue,
      tripDraft,
      corridorDraft,
      roadCatalog,
      retryRoads,
      subscribeValidationReset,
      requestState,
      submitTrip,
      submitCorridor,
      reloadSavedEntry,
      runPlanRequest,
      cancelActiveRequest,
      setMobileView,
    ],
  );

  return (
    <>
      <ModeSwitcher
        mode={mode}
        onModeChange={setMode}
        tripTabId={tripTabId}
        corridorTabId={corridorTabId}
        tripPanelId={tripPanelId}
        corridorPanelId={corridorPanelId}
      />

      <section
        id={tripPanelId}
        role="tabpanel"
        aria-labelledby={tripTabId}
        hidden={mode !== "trip"}
      >
        {renderTripPanel ? (
          renderTripPanel(controller)
        ) : (
          <TripPlannerForm controller={controller} />
        )}
      </section>

      <section
        id={corridorPanelId}
        role="tabpanel"
        aria-labelledby={corridorTabId}
        hidden={mode !== "corridor"}
      >
        {renderCorridorPanel ? (
          renderCorridorPanel(controller)
        ) : (
          <CorridorPicker controller={controller} />
        )}
      </section>

      {renderSavedTripsBar ? (
        renderSavedTripsBar(controller)
      ) : (
        <SavedTripsBar controller={controller} />
      )}
    </>
  );
});

interface ResultsSlotBoundaryProps extends AppShellSlotProps {
  readonly renderResults?: (props: AppShellSlotProps) => ReactNode;
}

const ResultsSlotBoundary = memo(function ResultsSlotBoundary({
  requestState,
  focusedItem,
  onFocusItem,
  renderResults,
}: ResultsSlotBoundaryProps) {
  if (renderResults) {
    return <>{renderResults({ requestState, focusedItem, onFocusItem })}</>;
  }
  if (requestState.status === "ready") {
    return (
      <TripResultsPanel
        plan={requestState.plan}
        focusedItem={focusedItem}
        onFocusItem={onFocusItem}
      />
    );
  }
  return <FallbackResultsSurface requestState={requestState} />;
});

interface MapSlotBoundaryProps extends AppShellSlotProps {
  readonly renderMap?: (props: AppShellSlotProps) => ReactNode;
}

const MapSlotBoundary = memo(function MapSlotBoundary({
  requestState,
  focusedItem,
  onFocusItem,
  renderMap,
}: MapSlotBoundaryProps) {
  if (renderMap) {
    return <>{renderMap({ requestState, focusedItem, onFocusItem })}</>;
  }
  return (
    <AutobahnMap requestState={requestState} focusedItem={focusedItem} onFocusItem={onFocusItem} />
  );
});

type ReadyPlanRequestState = Extract<PlanRequestState, { readonly status: "ready" }>;

interface FocusedItemEntry {
  readonly readyState: ReadyPlanRequestState;
  readonly target: MapFocusTarget;
}

function useFocusedMapItem(
  requestState: PlanRequestState,
  initialFocusedItem: MapFocusTarget | null = null,
) {
  const readyState = requestState.status === "ready" ? requestState : null;
  const [entry, setEntry] = useState<FocusedItemEntry | null>(() =>
    readyState !== null && initialFocusedItem !== null
      ? { readyState, target: initialFocusedItem }
      : null,
  );

  const focusedItem = entry !== null && entry.readyState === readyState ? entry.target : null;

  const handleFocusItem = useCallback(
    (target: MapFocusTarget | null) => {
      setEntry((prev) => {
        if (target === null || readyState === null) {
          return prev === null ? prev : null;
        }
        if (prev !== null && prev.readyState === readyState && prev.target === target) {
          return prev;
        }
        return { readyState, target };
      });
    },
    [readyState],
  );

  return {
    focusedItem,
    handleFocusItem,
  };
}

function useCompactViewport(): boolean {
  const [isCompact, setIsCompact] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }

    const mediaQuery = window.matchMedia(`(max-width: ${MOBILE_VIEWPORT_BREAKPOINT_PX - 1}px)`);
    const updateMatch = () => {
      setIsCompact(mediaQuery.matches);
    };

    updateMatch();
    if (typeof mediaQuery.addEventListener === "function") {
      mediaQuery.addEventListener("change", updateMatch);
      return () => {
        mediaQuery.removeEventListener("change", updateMatch);
      };
    }

    return undefined;
  }, []);

  return isCompact;
}

export function AppShell({
  renderTripPanel,
  renderCorridorPanel,
  renderSavedTripsBar,
  renderResults,
  renderMap,
  initialMode = "trip",
  initialVehicleType = "e10",
  initialRequestState,
}: AppShellProps) {
  const { locale, t } = useI18n();
  const sheetBodyId = useId();
  const [restoredHandoff] = useState<AppShellHandoffRecord | null>(() =>
    peekAppShellHandoff(locale),
  );
  const initialMountLocaleRef = useRef(locale);
  const capturedRecordRef = useRef<AppShellHandoffRecord | null>(null);

  const resolvedInitialMode = restoredHandoff?.state.mode ?? initialMode;
  const resolvedInitialVehicleType = restoredHandoff?.state.vehicleType ?? initialVehicleType;
  const resolvedInitialDepartureValue = restoredHandoff?.state.departureValue ?? "";
  const resolvedInitialTripDraft = restoredHandoff?.state.tripDraft ?? INITIAL_TRIP_DRAFT;
  const resolvedInitialCorridorDraft =
    restoredHandoff?.state.corridorDraft ?? INITIAL_CORRIDOR_DRAFT;
  const resolvedInitialRequestState = restoredHandoff?.state.requestState ?? initialRequestState;
  const resolvedInitialFocusedItem = restoredHandoff?.state.focusedItem ?? null;

  const controlsSnapshotRef = useRef<PlanningControlsSnapshot>({
    mode: resolvedInitialMode,
    vehicleType: resolvedInitialVehicleType,
    departureValue: resolvedInitialDepartureValue,
    tripDraft: resolvedInitialTripDraft,
    corridorDraft: resolvedInitialCorridorDraft,
  });

  const [mobileView, setMobileView] = useState<MobileView>(
    () => restoredHandoff?.state.mobileView ?? "list",
  );

  const { requestState, runPlanRequest, cancelActiveRequest } = usePlanRequest({
    initialState: resolvedInitialRequestState,
    defaultErrorMessage: t("tripForm.errors.generic"),
  });

  const { focusedItem, handleFocusItem } = useFocusedMapItem(
    requestState,
    resolvedInitialFocusedItem,
  );
  const isReady = requestState.status === "ready";

  const shellStateRef = useRef({
    requestState,
    focusedItem,
    mobileView,
  });

  useEffect(() => {
    shellStateRef.current = {
      requestState,
      focusedItem,
      mobileView,
    };
  }, [requestState, focusedItem, mobileView]);

  useEffect(() => {
    if (restoredHandoff !== null) {
      consumeAppShellHandoff(restoredHandoff);
      return;
    }
    discardStaleAppShellHandoff(initialMountLocaleRef.current);
  }, [restoredHandoff]);

  useEffect(() => {
    if (capturedRecordRef.current !== null && capturedRecordRef.current.targetLocale === locale) {
      consumeAppShellHandoff(capturedRecordRef.current);
      capturedRecordRef.current = null;
    }
  }, [locale]);

  useBeforeLocaleChange((nextLocale) => {
    const record = captureAppShellHandoff(nextLocale, {
      ...controlsSnapshotRef.current,
      ...shellStateRef.current,
    });
    capturedRecordRef.current = record;
  });

  const handleResultsFocusItem = useCallback(
    (target: MapFocusTarget | null) => {
      handleFocusItem(target);
      if (target !== null && isReady) {
        setMobileView("map");
      }
    },
    [handleFocusItem, isReady],
  );

  const isCompactViewport = useCompactViewport();
  const isSheetExpanded = mobileView === "list";
  const isMapObscuredOnMobile = isCompactViewport && isSheetExpanded;

  return (
    <div className="relative flex h-dvh w-full flex-col overflow-x-hidden bg-canvas text-ink">
      <AppHeader />

      <main className="relative flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
        <aside
          aria-label={t("app.controlsPanelLabel")}
          data-mobile-view={mobileView}
          className={`absolute inset-x-0 bottom-0 z-20 flex w-full flex-col rounded-t-card border-t border-surface-pressed bg-canvas shadow-card lg:static lg:inset-auto lg:z-auto lg:h-full lg:max-h-none lg:w-[400px] lg:shrink-0 lg:rounded-none lg:border-t-0 lg:border-r lg:border-surface-pressed lg:shadow-none ${
            isSheetExpanded ? "max-h-[calc(100dvh-6rem)]" : "max-h-fit"
          }`}
        >
          <div className="flex shrink-0 flex-col items-center lg:hidden">
            <div className="flex w-full px-2 pt-1">
              <button
                type="button"
                aria-expanded={isSheetExpanded}
                aria-controls={sheetBodyId}
                aria-label={isSheetExpanded ? t("app.collapseSheet") : t("app.expandSheet")}
                onClick={() => setMobileView(isSheetExpanded ? "map" : "list")}
                className="flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-card-sm"
              >
                <span aria-hidden="true" className="block h-1 w-10 rounded-pill bg-ink-hairline" />
              </button>
            </div>

            <div className="flex w-full items-center justify-center px-4 pb-2">
              <SegmentedPillGroup
                ariaLabel={t("app.mobileViewSwitcherLabel")}
                value={mobileView}
                onChange={setMobileView}
                className="border border-surface-pressed shadow-float"
                optionClassName="min-w-[76px] px-4"
                options={[
                  { value: "list", label: t("app.mobileListView") },
                  { value: "map", label: t("app.mobileMapView") },
                ]}
              />
            </div>
          </div>

          <div
            id={sheetBodyId}
            className={`${
              isSheetExpanded ? "flex" : "hidden"
            } min-h-0 flex-1 scroll-py-2 flex-col gap-4 overflow-y-auto px-4 pb-5 pt-2 lg:flex lg:p-5`}
          >
            <PlanningControlsSection
              initialMode={resolvedInitialMode}
              initialVehicleType={resolvedInitialVehicleType}
              initialDepartureValue={resolvedInitialDepartureValue}
              initialTripDraft={resolvedInitialTripDraft}
              initialCorridorDraft={resolvedInitialCorridorDraft}
              controlsSnapshotRef={controlsSnapshotRef}
              requestState={requestState}
              runPlanRequest={runPlanRequest}
              cancelActiveRequest={cancelActiveRequest}
              setMobileView={setMobileView}
              renderTripPanel={renderTripPanel}
              renderCorridorPanel={renderCorridorPanel}
              renderSavedTripsBar={renderSavedTripsBar}
            />

            <ResultsSlotBoundary
              requestState={requestState}
              focusedItem={focusedItem}
              onFocusItem={handleResultsFocusItem}
              renderResults={renderResults}
            />
          </div>
        </aside>

        <section
          aria-label={t("app.mapRegionLabel")}
          inert={isMapObscuredOnMobile}
          className="absolute inset-0 z-0 flex min-h-0 min-w-0 flex-1 bg-surface-subtle lg:static lg:z-auto lg:h-full"
        >
          <MapSlotBoundary
            requestState={requestState}
            focusedItem={focusedItem}
            onFocusItem={handleFocusItem}
            renderMap={renderMap}
          />
        </section>
      </main>
    </div>
  );
}
