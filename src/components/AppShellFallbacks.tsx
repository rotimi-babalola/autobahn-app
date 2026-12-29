"use client";

import { memo } from "react";
import { useI18n } from "@/i18n/provider";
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
      <section aria-label={t("app.resultsRegionLabel")} className="flex min-w-0 flex-col gap-4">
        <div
          role="status"
          aria-live="polite"
          className="overflow-hidden rounded-card border border-surface-pressed bg-canvas"
        >
          <div className="bg-surface-subtle px-5 py-4">
            <p className="text-sm font-medium text-ink">{submittingCopy}</p>
            <div aria-hidden="true" className="mt-3 h-7 w-28 rounded-pill bg-surface-pressed" />
          </div>
          <div aria-hidden="true" className="grid grid-cols-2 gap-3 p-5">
            <div className="h-16 rounded-input bg-surface-subtle" />
            <div className="h-16 rounded-input bg-surface-subtle" />
            <div className="h-16 rounded-input bg-surface-subtle" />
            <div className="h-16 rounded-input bg-surface-subtle" />
          </div>
        </div>
        <div
          aria-hidden="true"
          className="rounded-card border border-surface-pressed bg-canvas p-4"
        >
          <div className="h-4 w-40 rounded-input bg-surface-subtle" />
          <div className="mt-3 h-10 w-full rounded-input bg-surface-subtle" />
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
