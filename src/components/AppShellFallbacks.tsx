"use client";

import { memo } from "react";
import { useI18n } from "@/i18n/provider";
import type { PlanRequestState } from "./usePlanRequest";

export interface AppShellSlotProps {
  readonly requestState: PlanRequestState;
}

export const FallbackResultsSurface = memo(function FallbackResultsSurface({
  requestState,
}: AppShellSlotProps) {
  const { dictionary, format, t } = useI18n();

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

  if (requestState.status === "ready") {
    const { plan } = requestState;
    const isCorridor = plan.route.mode === "corridor";
    const heading = isCorridor ? t("app.corridorSummaryHeading") : t("app.resultsLoadedHeading");
    const autobahnenSummary =
      plan.route.autobahnIds.length > 0 ? plan.route.autobahnIds.join(", ") : t("app.none");
    const statesSummary =
      plan.route.statesCrossed.length > 0
        ? plan.route.statesCrossed.map((code) => dictionary.states[code]).join(", ")
        : t("app.none");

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
              {dictionary.fuelTypes[plan.stops.vehicleType]}
            </span>
          </div>
        </div>

        {isCorridor ? (
          <dl className="mt-4 grid grid-cols-2 gap-3">
            <div className="rounded-input bg-surface-subtle p-3">
              <dt className="text-xs text-ink-body">{t("corridorForm.roadLabel")}</dt>
              <dd className="tabular-nums mt-1 text-base font-bold text-ink">
                {autobahnenSummary}
              </dd>
            </div>
            <div className="rounded-input bg-surface-subtle p-3">
              <dt className="text-xs text-ink-body">{t("timeline.closuresTab")}</dt>
              <dd className="tabular-nums mt-1 text-base font-bold text-ink">
                {format.number(plan.autobahn.closures.length)}
              </dd>
            </div>
            <div className="rounded-input bg-surface-subtle p-3">
              <dt className="text-xs text-ink-body">{t("timeline.roadworksTab")}</dt>
              <dd className="tabular-nums mt-1 text-base font-bold text-ink">
                {format.number(plan.autobahn.roadworks.length)}
              </dd>
            </div>
            <div className="rounded-input bg-surface-subtle p-3">
              <dt className="text-xs text-ink-body">{t("timeline.warningsTab")}</dt>
              <dd className="tabular-nums mt-1 text-base font-bold text-ink">
                {format.number(plan.autobahn.warnings.length)}
              </dd>
            </div>
          </dl>
        ) : (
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
              <dd className="tabular-nums mt-1 text-sm font-medium text-ink">
                {autobahnenSummary}
              </dd>
            </div>
            <div className="rounded-input bg-surface-subtle p-3">
              <dt className="text-xs text-ink-body">{t("risk.statesCrossedLabel")}</dt>
              <dd className="mt-1 text-sm font-medium text-ink">{statesSummary}</dd>
            </div>
          </dl>
        )}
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
}: AppShellSlotProps) {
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
