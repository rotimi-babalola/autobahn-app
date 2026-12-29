"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useI18n, type I18nContextValue } from "@/i18n/provider";
import type { MapLayerKey } from "@/lib/domain";
import type { TripPlanResponse } from "@/types/trip-plan";
import type { AppShellSlotProps, MapFocusTarget } from "./app-shell-types";
import {
  createMapEngine,
  type AutobahnMapEngine,
  type MapFallbackReason,
  type MapFocusSyncPayload,
} from "./map-engine";
import {
  buildFocusedMarkerFeatureCollection,
  buildSelectedRouteSegment,
  prepareMapPlan,
  type PreparedMapPlan,
} from "./map-geometry";
import {
  DEFAULT_MAP_LAYER_VISIBILITY,
  getMapLayerForFocusKind,
  type MapLayerVisibility,
} from "./map-markers";
import { MapLayerToggles } from "./MapLayerToggles";
import { MapSelectionPopup, resolveMapSelection } from "./MapSelectionPopup";
import type { PlanRequestState } from "./usePlanRequest";

export type AutobahnMapProps = AppShellSlotProps;

function formatReadyAnnouncement(
  requestState: PlanRequestState,
  format: I18nContextValue["format"],
  t: I18nContextValue["t"],
): string | null {
  if (requestState.status !== "ready") {
    return null;
  }

  const { route } = requestState.plan;
  if (route.mode === "corridor") {
    const road = route.autobahnIds.length > 0 ? route.autobahnIds.join(", ") : t("app.none");
    return t("map.corridorReady", { road });
  }

  if (
    !Number.isFinite(route.distanceKm) ||
    route.distanceKm <= 0 ||
    !Number.isFinite(route.durationMinutes) ||
    route.durationMinutes <= 0
  ) {
    return route.autobahnIds.length > 0
      ? t("map.corridorReady", { road: route.autobahnIds.join(", ") })
      : null;
  }

  return t("map.routeReady", {
    distance: format.distanceKm(route.distanceKm),
    duration: format.durationMinutes(route.durationMinutes),
  });
}

interface MapFallbackSurfaceProps {
  readonly reason: MapFallbackReason;
  readonly requestState: PlanRequestState;
  readonly readyAnnouncement: string | null;
  readonly t: I18nContextValue["t"];
}

function MapFallbackSurface({
  reason,
  requestState,
  readyAnnouncement,
  t,
}: MapFallbackSurfaceProps) {
  const description = t(
    reason === "style" ? "map.styleFallbackDescription" : "map.webglFallbackDescription",
  );

  return (
    <div
      data-map-fallback={reason}
      className="flex h-full w-full items-center justify-center bg-surface-subtle p-6 pb-32 pt-28 text-center lg:p-6"
    >
      <div className="flex max-w-sm flex-col gap-3 rounded-card border border-surface-pressed bg-canvas p-6 shadow-float">
        <div className="flex flex-col gap-1">
          <h2 className="font-display text-base font-bold text-ink">
            {t("map.webglFallbackTitle")}
          </h2>
          <p className="text-sm leading-5 text-ink-body">{description}</p>
        </div>

        <div className="border-t border-surface-pressed pt-3">
          {requestState.status === "loading" ? (
            <p role="status" aria-live="polite" className="text-sm font-medium text-ink">
              {requestState.requestMode === "corridor"
                ? t("corridorForm.submitting")
                : t("tripForm.submitting")}
            </p>
          ) : requestState.status === "ready" ? (
            <div className="flex flex-col gap-1">
              {requestState.plan.route.autobahnIds.length > 0 ? (
                <p className="font-display tabular-nums flex flex-wrap items-center justify-center gap-x-2 text-sm font-bold text-ink">
                  {requestState.plan.route.autobahnIds.map((id) => (
                    <span key={id}>{id}</span>
                  ))}
                </p>
              ) : null}
              {readyAnnouncement ? (
                <p role="status" aria-live="polite" className="tabular-nums text-sm text-ink-body">
                  {readyAnnouncement}
                </p>
              ) : null}
            </div>
          ) : (
            <p className="text-sm leading-5 text-ink-body">{t("map.empty")}</p>
          )}
        </div>
      </div>
    </div>
  );
}

export const AutobahnMap = memo(function AutobahnMap({
  requestState,
  focusedItem,
  onFocusItem,
}: AutobahnMapProps) {
  const { format, t } = useI18n();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const layerControlsRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<AutobahnMapEngine | null>(null);
  const [layerVisibility, setLayerVisibility] = useState<MapLayerVisibility>(
    DEFAULT_MAP_LAYER_VISIBILITY,
  );
  const [lastResolvedPlan, setLastResolvedPlan] = useState<TripPlanResponse | null>(() =>
    requestState.status === "ready" ? requestState.plan : null,
  );
  const [lastHandledFocus, setLastHandledFocus] = useState<MapFocusTarget | null>(focusedItem);

  const activePlan =
    requestState.status === "ready"
      ? requestState.plan
      : requestState.status === "loading"
        ? lastResolvedPlan
        : null;

  if (requestState.status !== "loading" && lastResolvedPlan !== activePlan) {
    setLastResolvedPlan(activePlan);
  }

  const preparedPlan = useMemo(() => prepareMapPlan(activePlan), [activePlan]);
  const syncedPlan = activePlan === null ? null : preparedPlan;

  const resolvedSelection = useMemo(
    () => resolveMapSelection(activePlan, focusedItem),
    [activePlan, focusedItem],
  );

  if (focusedItem !== lastHandledFocus) {
    setLastHandledFocus(focusedItem);
    if (resolvedSelection !== null) {
      const requiredLayer = getMapLayerForFocusKind(resolvedSelection.kind);
      if (!layerVisibility[requiredLayer]) {
        setLayerVisibility((prev) =>
          prev[requiredLayer] ? prev : { ...prev, [requiredLayer]: true },
        );
      }
    }
  }

  const canonicalFocusTarget = useMemo<MapFocusTarget | null>(
    () =>
      resolvedSelection === null
        ? null
        : {
            kind: resolvedSelection.kind,
            id: resolvedSelection.id,
            point: resolvedSelection.point,
          },
    [resolvedSelection],
  );

  const focusSyncPayload = useMemo<MapFocusSyncPayload>(
    () => ({
      target: canonicalFocusTarget,
      selectedSegment: buildSelectedRouteSegment(
        activePlan,
        canonicalFocusTarget,
        preparedPlan.routePolyline,
      ),
      focusedMarker: buildFocusedMarkerFeatureCollection(canonicalFocusTarget),
    }),
    [activePlan, canonicalFocusTarget, preparedPlan.routePolyline],
  );

  const latestActivePlanRef = useRef<TripPlanResponse | null>(activePlan);
  const latestSyncedPlanRef = useRef<PreparedMapPlan | null>(syncedPlan);
  const latestVisibilityRef = useRef<MapLayerVisibility>(layerVisibility);
  const latestFocusedItemRef = useRef<MapFocusTarget | null>(focusedItem);
  const latestFocusPayloadRef = useRef<MapFocusSyncPayload>(focusSyncPayload);
  const onFocusItemRef = useRef(onFocusItem);
  const [fallbackReason, setFallbackReason] = useState<MapFallbackReason | null>(null);

  useEffect(() => {
    onFocusItemRef.current = onFocusItem;
  }, [onFocusItem]);

  useEffect(() => {
    latestActivePlanRef.current = activePlan;
  }, [activePlan]);

  useEffect(() => {
    latestFocusedItemRef.current = focusedItem;
  }, [focusedItem]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }

    const controller = new AbortController();
    const enterFallback = (reason: MapFallbackReason = "webgl") => {
      if (controller.signal.aborted) {
        return;
      }
      engineRef.current = null;
      setFallbackReason(reason);
    };

    void createMapEngine({
      container,
      signal: controller.signal,
      onFatalError: enterFallback,
      onMarkerSelect: (target) => {
        const resolved = resolveMapSelection(latestActivePlanRef.current, target);
        onFocusItemRef.current(
          resolved === null
            ? null
            : {
                kind: resolved.kind,
                id: resolved.id,
                point: resolved.point,
              },
        );
      },
      onEmptyMapClick: () => {
        if (latestFocusedItemRef.current !== null) {
          onFocusItemRef.current(null);
        }
      },
    })
      .then((engine) => {
        if (controller.signal.aborted) {
          engine?.destroy();
          return;
        }

        if (!engine) {
          enterFallback("webgl");
          return;
        }

        engineRef.current = engine;
        engine.syncLayerVisibility(latestVisibilityRef.current);
        engine.syncPlan(latestSyncedPlanRef.current);
        engine.syncFocus(latestFocusPayloadRef.current);
      })
      .catch(() => {
        enterFallback("webgl");
      });

    return () => {
      controller.abort();
      engineRef.current?.destroy();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    latestSyncedPlanRef.current = syncedPlan;
    engineRef.current?.syncPlan(syncedPlan);
  }, [syncedPlan]);

  useEffect(() => {
    latestVisibilityRef.current = layerVisibility;
    engineRef.current?.syncLayerVisibility(layerVisibility);
  }, [layerVisibility]);

  useEffect(() => {
    latestFocusPayloadRef.current = focusSyncPayload;
    engineRef.current?.syncFocus(focusSyncPayload);
  }, [focusSyncPayload]);

  const handleToggleLayer = useCallback((layer: MapLayerKey) => {
    const nextVisible = !latestVisibilityRef.current[layer];
    latestVisibilityRef.current = {
      ...latestVisibilityRef.current,
      [layer]: nextVisible,
    };
    setLayerVisibility((prev) =>
      prev[layer] === nextVisible ? prev : { ...prev, [layer]: nextVisible },
    );
    const currentFocus = latestFocusedItemRef.current;
    if (
      !nextVisible &&
      currentFocus !== null &&
      getMapLayerForFocusKind(currentFocus.kind) === layer
    ) {
      onFocusItemRef.current(null);
    }
  }, []);

  const handleClosePopup = useCallback(() => {
    onFocusItem(null);
  }, [onFocusItem]);

  const readyAnnouncement = formatReadyAnnouncement(requestState, format, t);

  if (fallbackReason !== null) {
    return (
      <MapFallbackSurface
        reason={fallbackReason}
        requestState={requestState}
        readyAnnouncement={readyAnnouncement}
        t={t}
      />
    );
  }

  return (
    <div className="relative h-full w-full overflow-hidden bg-surface-subtle">
      <div ref={containerRef} data-map-canvas="true" className="h-full w-full" />

      <div
        ref={layerControlsRef}
        className="pointer-events-none absolute inset-x-0 top-24 z-20 flex flex-col items-start gap-2 px-3 sm:px-4 lg:top-4"
      >
        <MapLayerToggles
          visibility={layerVisibility}
          counts={preparedPlan.layerCounts}
          onToggleLayer={handleToggleLayer}
        />

        {requestState.status === "loading" ? (
          <div className="flex w-full justify-center lg:hidden">
            <p
              role="status"
              aria-live="polite"
              className="rounded-pill border border-surface-pressed bg-canvas px-4 py-2 text-sm font-medium text-ink shadow-float"
            >
              {requestState.requestMode === "corridor"
                ? t("corridorForm.submitting")
                : t("tripForm.submitting")}
            </p>
          </div>
        ) : null}
      </div>

      {requestState.status === "idle" || requestState.status === "error" ? (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-6 pb-32 pt-40 text-center lg:hidden">
          <p className="max-w-sm rounded-card border border-surface-pressed bg-canvas/95 px-5 py-4 text-sm leading-5 text-ink-body shadow-float">
            {t("map.empty")}
          </p>
        </div>
      ) : null}

      <MapSelectionPopup
        selection={resolvedSelection}
        onClose={handleClosePopup}
        fallbackFocusContainerRef={layerControlsRef}
      />

      {readyAnnouncement ? (
        <p role="status" aria-live="polite" className="sr-only">
          {readyAnnouncement}
        </p>
      ) : null}
    </div>
  );
});
