"use client";

import { memo, useEffect, useRef, useState } from "react";
import { useI18n } from "@/i18n/provider";
import type { TripPlanResponse } from "@/types/trip-plan";
import type { AppShellSlotProps } from "./app-shell-types";
import { createMapEngine, type AutobahnMapEngine } from "./map-engine";

export type AutobahnMapProps = AppShellSlotProps;

export const AutobahnMap = memo(function AutobahnMap({ requestState }: AutobahnMapProps) {
  const { format, t } = useI18n();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<AutobahnMapEngine | null>(null);
  const latestSyncedPlanRef = useRef<TripPlanResponse | null>(
    requestState.status === "ready" ? requestState.plan : null,
  );
  const [isFallback, setIsFallback] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }

    const controller = new AbortController();

    void createMapEngine({
      container,
      signal: controller.signal,
    }).then((engine) => {
      if (controller.signal.aborted) {
        engine?.destroy();
        return;
      }

      if (!engine) {
        setIsFallback(true);
        return;
      }

      engineRef.current = engine;
      engine.syncPlan(latestSyncedPlanRef.current);
    });

    return () => {
      controller.abort();
      engineRef.current?.destroy();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (requestState.status === "loading") {
      return;
    }
    const nextPlan = requestState.status === "ready" ? requestState.plan : null;
    latestSyncedPlanRef.current = nextPlan;
    engineRef.current?.syncPlan(nextPlan);
  }, [requestState]);

  const readyAnnouncement =
    requestState.status === "ready"
      ? requestState.plan.route.mode === "corridor"
        ? t("map.corridorReady", {
            road:
              requestState.plan.route.autobahnIds.length > 0
                ? requestState.plan.route.autobahnIds.join(", ")
                : t("app.none"),
          })
        : t("map.routeReady", {
            distance: format.distanceKm(requestState.plan.route.distanceKm),
            duration: format.durationMinutes(requestState.plan.route.durationMinutes),
          })
      : null;

  if (isFallback) {
    return (
      <div
        data-map-fallback="webgl"
        className="flex h-full w-full items-center justify-center bg-surface-subtle p-6 text-center"
      >
        <div className="flex max-w-sm flex-col gap-3 rounded-card border border-surface-pressed bg-canvas p-6 shadow-float">
          <div className="flex flex-col gap-1">
            <h2 className="font-display text-base font-bold text-ink">
              {t("map.webglFallbackTitle")}
            </h2>
            <p className="text-sm leading-5 text-ink-body">{t("map.webglFallbackDescription")}</p>
          </div>

          <div className="border-t border-surface-pressed pt-3">
            {requestState.status === "loading" ? (
              <p role="status" aria-live="polite" className="text-sm font-medium text-ink">
                {t("map.loading")}
              </p>
            ) : requestState.status === "ready" ? (
              <div className="flex flex-col gap-1">
                {requestState.plan.route.autobahnIds.length > 0 ? (
                  <p className="font-display tabular-nums text-sm font-bold text-ink">
                    {requestState.plan.route.autobahnIds.join(" · ")}
                  </p>
                ) : null}
                <p role="status" aria-live="polite" className="tabular-nums text-sm text-ink-body">
                  {readyAnnouncement}
                </p>
              </div>
            ) : (
              <p className="text-sm leading-5 text-ink-body">{t("map.empty")}</p>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-full w-full overflow-hidden bg-surface-subtle">
      <div ref={containerRef} data-map-canvas="true" className="h-full w-full" />

      {requestState.status === "loading" ? (
        <div className="pointer-events-none absolute inset-x-0 top-4 z-10 flex justify-center px-4">
          <p
            role="status"
            aria-live="polite"
            className="rounded-pill border border-surface-pressed bg-canvas px-4 py-2 text-sm font-medium text-ink shadow-float"
          >
            {t("map.loading")}
          </p>
        </div>
      ) : null}

      {requestState.status === "idle" || requestState.status === "error" ? (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-6 text-center">
          <p className="max-w-sm rounded-card border border-surface-pressed bg-canvas/95 px-5 py-4 text-sm leading-5 text-ink-body shadow-float">
            {t("map.empty")}
          </p>
        </div>
      ) : null}

      {readyAnnouncement ? (
        <p role="status" aria-live="polite" className="sr-only">
          {readyAnnouncement}
        </p>
      ) : null}
    </div>
  );
});
