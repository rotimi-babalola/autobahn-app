"use client";

import { memo } from "react";
import { useI18n } from "@/i18n/provider";
import type { AppShellSlotProps } from "./app-shell-types";
import type { PlanRequestState } from "./usePlanRequest";

export type FallbackResultsRequestState = Exclude<PlanRequestState, { readonly status: "ready" }>;

export interface FallbackResultsSurfaceProps {
  readonly requestState: FallbackResultsRequestState;
}

export const FallbackResultsSurface = memo(function FallbackResultsSurface({
  requestState,
}: FallbackResultsSurfaceProps) {
  const { t } = useI18n();

  if (requestState.status === "loading") {
    const submittingCopy =
      requestState.requestMode === "corridor"
        ? t("corridorForm.submitting")
        : t("tripForm.submitting");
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

  if (requestState.status === "error") {
    return (
      <section
        aria-label={t("app.resultsRegionLabel")}
        className="rounded-card border border-uber-black bg-surface-soft p-5"
      >
        <div role="alert">
          <h2 className="font-display text-base font-bold text-ink">
            {t("app.resultsErrorHeading")}
          </h2>
          <p className="mt-1.5 text-sm leading-5 text-ink-body">{requestState.error}</p>
        </div>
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
});

export const FallbackMapSurface = memo(function FallbackMapSurface({
  requestState,
}: Pick<AppShellSlotProps, "requestState">) {
  const { format, t } = useI18n();

  return (
    <div className="flex h-full w-full items-center justify-center p-6 text-center">
      <div className="max-w-sm rounded-card border border-surface-pressed bg-canvas p-6 shadow-float">
        {requestState.status === "loading" ? (
          <p role="status" aria-live="polite" className="text-sm font-medium text-ink">
            {t("map.loading")}
          </p>
        ) : requestState.status === "ready" ? (
          <div className="flex flex-col gap-1.5">
            {requestState.plan.route.autobahnIds.length > 0 ? (
              <p className="font-display tabular-nums text-base font-bold text-ink">
                {requestState.plan.route.autobahnIds.join(" · ")}
              </p>
            ) : null}
            <p className="tabular-nums text-sm leading-5 text-ink-body">
              {requestState.plan.route.mode === "corridor"
                ? t("map.corridorReady", {
                    road:
                      requestState.plan.route.autobahnIds.length > 0
                        ? requestState.plan.route.autobahnIds.join(", ")
                        : t("app.none"),
                  })
                : t("map.routeReady", {
                    distance: format.distanceKm(requestState.plan.route.distanceKm),
                    duration: format.durationMinutes(requestState.plan.route.durationMinutes),
                  })}
            </p>
          </div>
        ) : (
          <p className="text-sm leading-5 text-ink-body">{t("map.empty")}</p>
        )}
      </div>
    </div>
  );
});
