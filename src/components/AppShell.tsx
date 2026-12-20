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
  type SetStateAction,
} from "react";
import { useI18n } from "@/i18n/provider";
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
import type { AutobahnItem } from "@/modules/autobahn-feed/types";
import type { PlaceSuggestion } from "@/modules/route-engine/types";
import type { TripPlanRequest, TripPlanResponse } from "@/types/trip-plan";
import { AppHeader } from "./AppHeader";
import { FallbackMapSurface, FallbackResultsSurface } from "./AppShellFallbacks";
import {
  type AppShellMapSlotProps,
  type AppShellResultsSlotProps,
  type AppShellSlotProps,
  type AppShellWebcamSlotProps,
  type MapFocusKind,
  type MapFocusTarget,
} from "./app-shell-types";
import { CorridorPicker } from "./CorridorPicker";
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
import { WebcamModal } from "./WebcamModal";

export type {
  AppShellMapSlotProps,
  AppShellResultsSlotProps,
  AppShellSlotProps,
  AppShellWebcamSlotProps,
  AutobahnCatalogState,
  MapFocusKind,
  MapFocusTarget,
  PlanningMode,
  PlanRequestState,
  RunPlanRequestOptions,
};
export type MobileView = "list" | "map";

export interface TripDraftState {
  readonly originText: string;
  readonly originSuggestion: PlaceSuggestion | null;
  readonly destinationText: string;
  readonly destinationSuggestion: PlaceSuggestion | null;
}

export interface CorridorDraftState {
  readonly roadId: string;
}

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
  readonly renderResults?: (props: AppShellResultsSlotProps) => ReactNode;
  readonly renderMap?: (props: AppShellMapSlotProps) => ReactNode;
  readonly renderWebcamModal?: (props: AppShellWebcamSlotProps) => ReactNode;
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

interface PlanningControlsSectionProps {
  readonly initialMode: PlanningMode;
  readonly initialVehicleType: VehicleFuelType;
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
  const [departureValue, setDepartureValue] = useState<string>("");
  const [tripDraft, setTripDraft] = useState<TripDraftState>(INITIAL_TRIP_DRAFT);
  const [corridorDraft, setCorridorDraft] = useState<CorridorDraftState>(INITIAL_CORRIDOR_DRAFT);
  const { roadCatalog, retryRoads } = useAutobahnCatalog(
    mode === "corridor" && !renderCorridorPanel,
  );

  useEffect(() => {
    dictionaryRef.current = dictionary;
  }, [dictionary]);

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

interface ResultsSlotBoundaryProps extends AppShellResultsSlotProps {
  readonly renderResults?: (props: AppShellResultsSlotProps) => ReactNode;
}

const ResultsSlotBoundary = memo(function ResultsSlotBoundary({
  requestState,
  focusedItem,
  onFocusItem,
  onOpenWebcam,
  renderResults,
}: ResultsSlotBoundaryProps) {
  if (renderResults) {
    return <>{renderResults({ requestState, focusedItem, onFocusItem, onOpenWebcam })}</>;
  }
  if (requestState.status === "ready") {
    return (
      <TripResultsPanel
        plan={requestState.plan}
        focusedItem={focusedItem}
        onFocusItem={onFocusItem}
        onOpenWebcam={onOpenWebcam}
      />
    );
  }
  return <FallbackResultsSurface requestState={requestState} />;
});

interface MapSlotBoundaryProps extends AppShellMapSlotProps {
  readonly renderMap?: (props: AppShellMapSlotProps) => ReactNode;
}

const MapSlotBoundary = memo(function MapSlotBoundary({
  requestState,
  focusedItem,
  onFocusItem,
  onOpenWebcam,
  renderMap,
}: MapSlotBoundaryProps) {
  if (renderMap) {
    return <>{renderMap({ requestState, focusedItem, onFocusItem, onOpenWebcam })}</>;
  }
  return <FallbackMapSurface requestState={requestState} />;
});

interface WebcamModalSlotBoundaryProps extends AppShellWebcamSlotProps {
  readonly renderWebcamModal?: (props: AppShellWebcamSlotProps) => ReactNode;
}

const WebcamModalSlotBoundary = memo(function WebcamModalSlotBoundary({
  webcam,
  onClose,
  renderWebcamModal,
}: WebcamModalSlotBoundaryProps) {
  if (renderWebcamModal) {
    return <>{renderWebcamModal({ webcam, onClose })}</>;
  }
  return <WebcamModal webcam={webcam} onClose={onClose} />;
});

type ReadyPlanRequestState = Extract<PlanRequestState, { readonly status: "ready" }>;

interface PlanCoordinationState {
  readonly readyState: ReadyPlanRequestState | null;
  readonly focusedItem: MapFocusTarget | null;
  readonly activeWebcam: AutobahnItem | null;
}

function usePlanCoordination(requestState: PlanRequestState) {
  const readyState = requestState.status === "ready" ? requestState : null;
  const [coordination, setCoordination] = useState<PlanCoordinationState>(() => ({
    readyState,
    focusedItem: null,
    activeWebcam: null,
  }));

  if (coordination.readyState !== readyState) {
    setCoordination({
      readyState,
      focusedItem: null,
      activeWebcam: null,
    });
  }

  const focusedItem = coordination.readyState === readyState ? coordination.focusedItem : null;
  const activeWebcam = coordination.readyState === readyState ? coordination.activeWebcam : null;

  const handleFocusItem = useCallback((target: MapFocusTarget | null) => {
    setCoordination((prev) => {
      if (prev.focusedItem === target || (target !== null && prev.readyState === null)) {
        return prev;
      }
      return { ...prev, focusedItem: target };
    });
  }, []);

  const handleOpenWebcam = useCallback((webcam: AutobahnItem) => {
    setCoordination((prev) => {
      if (prev.readyState === null || prev.activeWebcam === webcam) {
        return prev;
      }
      return { ...prev, activeWebcam: webcam };
    });
  }, []);

  const handleCloseWebcam = useCallback(() => {
    setCoordination((prev) =>
      prev.activeWebcam === null ? prev : { ...prev, activeWebcam: null },
    );
  }, []);

  return {
    focusedItem,
    activeWebcam,
    handleFocusItem,
    handleOpenWebcam,
    handleCloseWebcam,
  };
}

export function AppShell({
  renderTripPanel,
  renderCorridorPanel,
  renderSavedTripsBar,
  renderResults,
  renderMap,
  renderWebcamModal,
  initialMode = "trip",
  initialVehicleType = "e10",
  initialRequestState,
}: AppShellProps) {
  const { t } = useI18n();
  const sheetBodyId = useId();
  const [mobileView, setMobileView] = useState<MobileView>("list");

  const { requestState, runPlanRequest, cancelActiveRequest } = usePlanRequest({
    initialState: initialRequestState,
    defaultErrorMessage: t("tripForm.errors.generic"),
  });

  const { focusedItem, activeWebcam, handleFocusItem, handleOpenWebcam, handleCloseWebcam } =
    usePlanCoordination(requestState);

  const isSheetExpanded = mobileView === "list";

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
            <button
              type="button"
              aria-expanded={isSheetExpanded}
              aria-controls={sheetBodyId}
              aria-label={isSheetExpanded ? t("app.collapseSheet") : t("app.expandSheet")}
              onClick={() => setMobileView(isSheetExpanded ? "map" : "list")}
              className="flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-t-card"
            >
              <span aria-hidden="true" className="block h-1 w-10 rounded-pill bg-surface-pressed" />
            </button>

            <div className="flex w-full items-center justify-center px-4 pb-3">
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
            } min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pb-5 pt-1 lg:flex lg:p-5`}
          >
            <PlanningControlsSection
              initialMode={initialMode}
              initialVehicleType={initialVehicleType}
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
              onFocusItem={handleFocusItem}
              onOpenWebcam={handleOpenWebcam}
              renderResults={renderResults}
            />
          </div>
        </aside>

        <section
          aria-label={t("app.mapRegionLabel")}
          className="absolute inset-0 z-0 flex min-h-0 min-w-0 flex-1 bg-surface-subtle lg:static lg:z-auto lg:h-full"
        >
          <MapSlotBoundary
            requestState={requestState}
            focusedItem={focusedItem}
            onFocusItem={handleFocusItem}
            onOpenWebcam={handleOpenWebcam}
            renderMap={renderMap}
          />
        </section>
      </main>

      <WebcamModalSlotBoundary
        webcam={activeWebcam}
        onClose={handleCloseWebcam}
        renderWebcamModal={renderWebcamModal}
      />
    </div>
  );
}
