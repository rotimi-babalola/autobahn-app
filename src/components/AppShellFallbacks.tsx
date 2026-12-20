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
