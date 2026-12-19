"use client";

import {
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
import { formatLocalDateTimeInput } from "@/lib/departure-time";
import type { VehicleFuelType } from "@/lib/domain";
import type { PlaceSuggestion } from "@/modules/route-engine/types";
import type { TripPlanResponse } from "@/types/trip-plan";
import { AppHeader } from "./AppHeader";
import { ModeSwitcher, type PlanningMode } from "./ModeSwitcher";

export type { PlanningMode };
export type MobileView = "list" | "map";
export type RoadsCatalogStatus = "idle" | "loading" | "ready" | "error";

export interface TripDraftState {
  readonly originText: string;
  readonly originSuggestion: PlaceSuggestion | null;
  readonly destinationText: string;
  readonly destinationSuggestion: PlaceSuggestion | null;
}

export interface CorridorDraftState {
  readonly roadId: string;
}

export interface CorridorCatalogState {
  readonly roads: readonly string[];
  readonly status: RoadsCatalogStatus;
  readonly error: string | null;
}

export interface AppShellResultsSlotProps {
  readonly plan: TripPlanResponse | null;
  readonly isSubmitting: boolean;
  readonly error: string | null;
  readonly vehicleType: VehicleFuelType;
  readonly mode: PlanningMode;
}

export interface AppShellMapSlotProps {
  readonly plan: TripPlanResponse | null;
  readonly mode: PlanningMode;
  readonly isSubmitting: boolean;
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
  readonly corridorCatalog: CorridorCatalogState;
  readonly setCorridorCatalog: Dispatch<SetStateAction<CorridorCatalogState>>;
  readonly activePlan: TripPlanResponse | null;
  readonly setActivePlan: (plan: TripPlanResponse | null) => void;
  readonly isSubmitting: boolean;
  readonly setIsSubmitting: (submitting: boolean) => void;
  readonly submitError: string | null;
  readonly setSubmitError: (error: string | null) => void;
  readonly beginRequest: () => AbortSignal;
  readonly cancelActiveRequest: () => void;
  readonly isCurrentRequest: (signal: AbortSignal) => boolean;
  readonly mobileView: MobileView;
  readonly setMobileView: (view: MobileView) => void;
}

export interface AppShellProps {
  readonly renderTripPanel?: (controller: AppShellController) => ReactNode;
  readonly renderCorridorPanel?: (controller: AppShellController) => ReactNode;
  readonly renderSavedTripsBar?: (controller: AppShellController) => ReactNode;
  readonly renderResults?: (props: AppShellResultsSlotProps) => ReactNode;
  readonly renderMap?: (props: AppShellMapSlotProps) => ReactNode;
  readonly initialMode?: PlanningMode;
  readonly initialPlan?: TripPlanResponse | null;
  readonly initialIsSubmitting?: boolean;
  readonly initialError?: string | null;
  readonly initialVehicleType?: VehicleFuelType;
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

const INITIAL_CORRIDOR_CATALOG: CorridorCatalogState = {
  roads: [],
  status: "idle",
  error: null,
};

function FallbackResultsSurface({
  plan,
  isSubmitting,
  error,
  vehicleType,
  mode,
}: AppShellResultsSlotProps) {
  const { dictionary, format, t } = useI18n();

  if (isSubmitting) {
    const submittingCopy =
      mode === "corridor" ? t("corridorForm.submitting") : t("tripForm.submitting");
    return (
      <section
        aria-label={t("app.resultsRegionLabel")}
        className="rounded-card border border-surface-pressed bg-surface-subtle p-5"
      >
        <div role="status" aria-live="polite" className="flex flex-col gap-3">
          <p className="text-sm font-medium text-ink">{submittingCopy}</p>
          <div aria-hidden="true" className="grid grid-cols-2 gap-3">
            <div className="h-12 rounded-input bg-surface-pressed" />
            <div className="h-12 rounded-input bg-surface-pressed" />
          </div>
        </div>
      </section>
    );
  }

  if (error !== null) {
    return (
      <section
        aria-label={t("app.resultsRegionLabel")}
        className="rounded-card border border-uber-black bg-surface-soft p-5"
      >
        <div role="alert">
          <h2 className="font-display text-base font-bold text-ink">
            {t("app.resultsErrorHeading")}
          </h2>
          <p className="mt-1.5 text-sm leading-5 text-ink-body">{error}</p>
        </div>
      </section>
    );
  }

  if (plan !== null) {
    const heading =
      mode === "corridor" ? t("app.corridorSummaryHeading") : t("app.resultsLoadedHeading");
    const autobahnenSummary =
      plan.route.autobahnIds.length > 0 ? plan.route.autobahnIds.join(", ") : t("app.noAutobahnen");
    const statesSummary =
      plan.route.statesCrossed.length > 0
        ? plan.route.statesCrossed.map((code) => dictionary.states[code]).join(", ")
        : t("app.noAutobahnen");

    return (
      <section
        aria-label={t("app.resultsRegionLabel")}
        className="rounded-card border border-surface-pressed bg-canvas p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-base font-bold text-ink">{heading}</h2>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center rounded-pill bg-uber-black px-3 py-1 text-xs font-medium text-canvas">
              {dictionary.risk.levels[plan.intelligence.summary.overallRisk]}
            </span>
            <span className="inline-flex items-center rounded-pill bg-surface-soft px-3 py-1 text-xs font-medium text-ink">
              {dictionary.fuelTypes[vehicleType]}
            </span>
          </div>
        </div>

        <dl className="mt-4 grid grid-cols-2 gap-3">
          <div className="rounded-input bg-surface-subtle p-3">
            <dt className="text-xs text-ink-body">{t("risk.distanceLabel")}</dt>
            <dd className="tabular-nums mt-1 text-base font-bold text-ink">
              {format.distanceKm(plan.route.distanceKm)}
            </dd>
          </div>
          <div className="rounded-input bg-surface-subtle p-3">
            <dt className="text-xs text-ink-body">{t("risk.durationLabel")}</dt>
            <dd className="tabular-nums mt-1 text-base font-bold text-ink">
              {format.durationMinutes(plan.route.durationMinutes)}
            </dd>
          </div>
          <div className="rounded-input bg-surface-subtle p-3">
            <dt className="text-xs text-ink-body">{t("risk.autobahnenLabel")}</dt>
            <dd className="tabular-nums mt-1 text-sm font-medium text-ink">{autobahnenSummary}</dd>
          </div>
          <div className="rounded-input bg-surface-subtle p-3">
            <dt className="text-xs text-ink-body">{t("risk.statesCrossedLabel")}</dt>
            <dd className="mt-1 text-sm font-medium text-ink">{statesSummary}</dd>
          </div>
        </dl>
      </section>
    );
  }

  return (
    <section
      aria-label={t("app.resultsRegionLabel")}
      className="rounded-card border border-surface-pressed bg-surface-subtle p-5"
    >
      <h2 className="font-display text-base font-bold text-ink">{t("app.resultsEmptyHeading")}</h2>
      <p className="mt-1.5 text-sm leading-5 text-ink-body">{t("app.resultsEmptyDescription")}</p>
    </section>
  );
}

function FallbackMapSurface({ plan, isSubmitting }: AppShellMapSlotProps) {
  const { format, t } = useI18n();

  return (
    <div className="flex h-full w-full items-center justify-center p-6 text-center">
      <div className="max-w-sm rounded-card border border-surface-pressed bg-canvas p-6 shadow-float">
        {isSubmitting ? (
          <p role="status" aria-live="polite" className="text-sm font-medium text-ink">
            {t("map.loading")}
          </p>
        ) : plan !== null ? (
          <div className="flex flex-col gap-1.5">
            {plan.route.autobahnIds.length > 0 ? (
              <p className="font-display tabular-nums text-base font-bold text-ink">
                {plan.route.autobahnIds.join(" · ")}
              </p>
            ) : null}
            <p className="tabular-nums text-sm leading-5 text-ink-body">
              {t("map.routeReady", {
                distance: format.distanceKm(plan.route.distanceKm),
                duration: format.durationMinutes(plan.route.durationMinutes),
              })}
            </p>
          </div>
        ) : (
          <p className="text-sm leading-5 text-ink-body">{t("map.empty")}</p>
        )}
      </div>
    </div>
  );
}

export function AppShell({
  renderTripPanel,
  renderCorridorPanel,
  renderSavedTripsBar,
  renderResults,
  renderMap,
  initialMode = "trip",
  initialPlan = null,
  initialIsSubmitting = false,
  initialError = null,
  initialVehicleType = "e10",
}: AppShellProps) {
  const { t } = useI18n();
  const baseId = useId();
  const tripTabId = `${baseId}-tab-trip`;
  const corridorTabId = `${baseId}-tab-corridor`;
  const tripPanelId = `${baseId}-panel-trip`;
  const corridorPanelId = `${baseId}-panel-corridor`;
  const sheetBodyId = `${baseId}-sheet-body`;

  const [mode, setMode] = useState<PlanningMode>(initialMode);
  const [vehicleType, setVehicleType] = useState<VehicleFuelType>(initialVehicleType);
  const [departureValue, setDepartureValue] = useState<string>("");
  const [tripDraft, setTripDraft] = useState<TripDraftState>(INITIAL_TRIP_DRAFT);
  const [corridorDraft, setCorridorDraft] = useState<CorridorDraftState>(INITIAL_CORRIDOR_DRAFT);
  const [corridorCatalog, setCorridorCatalog] =
    useState<CorridorCatalogState>(INITIAL_CORRIDOR_CATALOG);
  const [activePlan, setActivePlan] = useState<TripPlanResponse | null>(initialPlan);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(initialIsSubmitting);
  const [submitError, setSubmitError] = useState<string | null>(initialError);
  const [mobileView, setMobileView] = useState<MobileView>("list");

  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    setDepartureValue((current) =>
      current.length > 0 ? current : formatLocalDateTimeInput(new Date()),
    );
  }, []);

  const cancelActiveRequest = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
  }, []);

  const beginRequest = useCallback((): AbortSignal => {
    cancelActiveRequest();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    return controller.signal;
  }, [cancelActiveRequest]);

  const isCurrentRequest = useCallback((signal: AbortSignal): boolean => {
    return abortControllerRef.current?.signal === signal && !signal.aborted;
  }, []);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    };
  }, []);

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
      corridorCatalog,
      setCorridorCatalog,
      activePlan,
      setActivePlan,
      isSubmitting,
      setIsSubmitting,
      submitError,
      setSubmitError,
      beginRequest,
      cancelActiveRequest,
      isCurrentRequest,
      mobileView,
      setMobileView,
    }),
    [
      mode,
      vehicleType,
      departureValue,
      tripDraft,
      corridorDraft,
      corridorCatalog,
      activePlan,
      isSubmitting,
      submitError,
      beginRequest,
      cancelActiveRequest,
      isCurrentRequest,
      mobileView,
    ],
  );

  const isSheetExpanded = mobileView === "list";

  return (
    <div className="relative flex h-dvh w-full flex-col overflow-x-hidden bg-canvas text-ink">
      <AppHeader />

      <main className="relative flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
        <aside
          aria-label={t("app.controlsPanelLabel")}
          data-mobile-view={mobileView}
          className={`absolute inset-x-0 bottom-0 z-20 flex w-full flex-col rounded-t-card border-t border-surface-pressed bg-canvas shadow-card lg:static lg:inset-auto lg:z-auto lg:h-full lg:max-h-none lg:w-[400px] lg:min-w-[380px] lg:max-w-[420px] lg:shrink-0 lg:rounded-none lg:border-t-0 lg:border-r lg:border-surface-pressed lg:shadow-none ${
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
              <div
                role="group"
                aria-label={t("app.mobileViewSwitcherLabel")}
                className="inline-flex items-center gap-1 rounded-pill border border-surface-pressed bg-surface-soft p-1 shadow-float"
              >
                <button
                  type="button"
                  aria-pressed={mobileView === "list"}
                  onClick={() => setMobileView("list")}
                  className={`inline-flex min-h-[44px] min-w-[76px] cursor-pointer items-center justify-center rounded-pill px-4 text-sm font-medium transition-colors ${
                    mobileView === "list"
                      ? "bg-uber-black text-canvas hover:bg-uber-black-elevated"
                      : "bg-surface-soft text-ink hover:bg-surface-pressed"
                  }`}
                >
                  {t("app.mobileListView")}
                </button>
                <button
                  type="button"
                  aria-pressed={mobileView === "map"}
                  onClick={() => setMobileView("map")}
                  className={`inline-flex min-h-[44px] min-w-[76px] cursor-pointer items-center justify-center rounded-pill px-4 text-sm font-medium transition-colors ${
                    mobileView === "map"
                      ? "bg-uber-black text-canvas hover:bg-uber-black-elevated"
                      : "bg-surface-soft text-ink hover:bg-surface-pressed"
                  }`}
                >
                  {t("app.mobileMapView")}
                </button>
              </div>
            </div>
          </div>

          <div
            id={sheetBodyId}
            className={`${
              isSheetExpanded ? "flex" : "hidden"
            } min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pb-5 pt-1 lg:flex lg:p-5`}
          >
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
                <div className="rounded-card border border-surface-pressed bg-canvas p-4">
                  <h2 className="font-display text-base font-bold text-ink">
                    {t("modes.tripPlanner")}
                  </h2>
                  <p className="mt-1.5 text-sm leading-5 text-ink-body">{t("app.tripPanelHint")}</p>
                </div>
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
                <div className="rounded-card border border-surface-pressed bg-canvas p-4">
                  <h2 className="font-display text-base font-bold text-ink">
                    {t("modes.corridorExplorer")}
                  </h2>
                  <p className="mt-1.5 text-sm leading-5 text-ink-body">
                    {t("app.corridorPanelHint")}
                  </p>
                </div>
              )}
            </section>

            {renderSavedTripsBar ? renderSavedTripsBar(controller) : null}

            {renderResults ? (
              renderResults({
                plan: activePlan,
                isSubmitting,
                error: submitError,
                vehicleType,
                mode,
              })
            ) : (
              <FallbackResultsSurface
                plan={activePlan}
                isSubmitting={isSubmitting}
                error={submitError}
                vehicleType={vehicleType}
                mode={mode}
              />
            )}
          </div>
        </aside>

        <section
          aria-label={t("app.mapRegionLabel")}
          className="absolute inset-0 z-0 flex min-h-0 min-w-0 flex-1 bg-surface-subtle lg:static lg:z-auto lg:h-full"
        >
          {renderMap ? (
            renderMap({ plan: activePlan, mode, isSubmitting })
          ) : (
            <FallbackMapSurface plan={activePlan} mode={mode} isSubmitting={isSubmitting} />
          )}
        </section>
      </main>
    </div>
  );
}
