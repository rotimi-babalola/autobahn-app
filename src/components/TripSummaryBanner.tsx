"use client";

import { memo, type ReactNode } from "react";
import { translateDegradedSource, translateTripReason, type Locale } from "@/i18n";
import { useI18n } from "@/i18n/provider";
import type { RiskLevel, TripReasonKey } from "@/lib/domain";
import type { TripPlanResponse } from "@/types/trip-plan";

const CLEAR_CONDITIONS_REASON: TripReasonKey = "clear_conditions";

export interface TripSummaryBannerProps {
  readonly plan: TripPlanResponse;
}

interface RiskVisualTokens {
  readonly cardBorder: string;
  readonly headerSurface: string;
  readonly pill: string;
  readonly dot: string;
}

const RISK_VISUAL_TOKENS: Readonly<Record<RiskLevel, RiskVisualTokens>> = {
  low: {
    cardBorder: "border-status-go",
    headerSurface: "bg-status-go-bg",
    pill: "border-status-go bg-status-go-bg text-status-go-text",
    dot: "bg-status-go",
  },
  moderate: {
    cardBorder: "border-status-roadwork",
    headerSurface: "bg-status-roadwork-bg",
    pill: "border-status-roadwork bg-status-roadwork-bg text-status-roadwork-text",
    dot: "bg-status-roadwork",
  },
  high: {
    cardBorder: "border-status-closure",
    headerSurface: "bg-status-closure-bg",
    pill: "border-status-closure bg-status-closure-bg text-status-closure-text",
    dot: "bg-status-closure",
  },
};

function getActiveRiskReasons(reasons: readonly string[]): string[] {
  const active: string[] = [];
  const seen = new Set<string>();

  for (const rawReason of reasons) {
    const reason = rawReason.trim();
    if (reason.length === 0 || reason === CLEAR_CONDITIONS_REASON || seen.has(reason)) {
      continue;
    }
    seen.add(reason);
    active.push(reason);
  }

  return active;
}

function getDegradedSourceLabels(locale: Locale, degradedSources: readonly string[]): string[] {
  const labels: string[] = [];
  const seen = new Set<string>();

  for (const rawKey of degradedSources) {
    const key = rawKey.trim();
    if (key.length === 0) {
      continue;
    }
    const label = translateDegradedSource(locale, key);
    if (!seen.has(label)) {
      seen.add(label);
      labels.push(label);
    }
  }

  return labels;
}

function MetricTile({
  label,
  children,
  ddClassName = "mt-1",
}: {
  readonly label: string;
  readonly children: ReactNode;
  readonly ddClassName?: string;
}) {
  return (
    <div className="min-w-0 rounded-input bg-surface-subtle p-3">
      <dt className="text-xs text-ink-body">{label}</dt>
      <dd className={ddClassName}>{children}</dd>
    </div>
  );
}

function AutobahnPills({
  autobahnIds,
  emptyLabel,
}: {
  readonly autobahnIds: readonly string[];
  readonly emptyLabel: string;
}) {
  if (autobahnIds.length === 0) {
    return <span className="text-sm font-medium text-ink">{emptyLabel}</span>;
  }

  return (
    <span className="flex flex-wrap items-center gap-1.5">
      {autobahnIds.map((roadId, index) => (
        <span
          key={`${roadId}-${index}`}
          data-autobahn-pill={roadId}
          className="tabular-nums inline-flex items-center rounded-pill border border-surface-pressed bg-canvas px-2.5 py-0.5 text-xs font-medium text-ink"
        >
          {roadId}
          {index < autobahnIds.length - 1 ? <span className="sr-only">{", "}</span> : null}
        </span>
      ))}
    </span>
  );
}

export const TripSummaryBanner = memo(function TripSummaryBanner({ plan }: TripSummaryBannerProps) {
  const { locale, dictionary, format, t } = useI18n();
  const isCorridor = plan.route.mode === "corridor";
  const heading = isCorridor ? t("app.corridorSummaryHeading") : t("app.resultsLoadedHeading");
  const overallRisk = plan.intelligence.summary.overallRisk;
  const riskTokens = RISK_VISUAL_TOKENS[overallRisk];
  const activeReasons = getActiveRiskReasons(plan.intelligence.summary.reasons);
  const showLowRiskReassurance = overallRisk === "low" && activeReasons.length === 0;
  const degradedSourceLabels = getDegradedSourceLabels(locale, plan.degradedSources);

  const statesSummary =
    plan.route.statesCrossed.length > 0
      ? plan.route.statesCrossed.map((code) => dictionary.states[code]).join(", ")
      : t("app.none");

  return (
    <section
      aria-label={t("risk.bannerLabel")}
      data-risk-level={overallRisk}
      className={`min-w-0 overflow-hidden rounded-card border bg-canvas ${riskTokens.cardBorder}`}
    >
      <div className={`min-w-0 px-5 py-4 ${riskTokens.headerSurface}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-base font-bold text-ink">{heading}</h2>
          <span className="inline-flex items-center rounded-pill border border-surface-pressed bg-canvas px-3 py-1 text-xs font-medium text-ink">
            {dictionary.fuelTypes[plan.stops.vehicleType]}
          </span>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span
            data-risk-pill={overallRisk}
            className={`inline-flex max-w-full items-center gap-2 rounded-pill border px-3 py-1 text-sm font-medium leading-5 ${riskTokens.pill}`}
          >
            <span
              aria-hidden="true"
              className={`h-2.5 w-2.5 shrink-0 rounded-full ${riskTokens.dot}`}
            />
            <span className="break-words">{dictionary.risk.levels[overallRisk]}</span>
          </span>
        </div>
      </div>

      <div className="min-w-0 p-5">
        {isCorridor ? (
          <dl className="grid grid-cols-2 gap-3">
            <MetricTile label={t("corridorForm.roadLabel")} ddClassName="mt-1.5">
              <AutobahnPills autobahnIds={plan.route.autobahnIds} emptyLabel={t("app.none")} />
            </MetricTile>
            <MetricTile
              label={t("timeline.closuresTab")}
              ddClassName="font-display tabular-nums mt-1 text-base font-bold text-ink"
            >
              {format.number(plan.autobahn.closures.length)}
            </MetricTile>
            <MetricTile
              label={t("timeline.roadworksTab")}
              ddClassName="font-display tabular-nums mt-1 text-base font-bold text-ink"
            >
              {format.number(plan.autobahn.roadworks.length)}
            </MetricTile>
            <MetricTile
              label={t("timeline.warningsTab")}
              ddClassName="font-display tabular-nums mt-1 text-base font-bold text-ink"
            >
              {format.number(plan.autobahn.warnings.length)}
            </MetricTile>
          </dl>
        ) : (
          <dl className="grid grid-cols-2 gap-3">
            <MetricTile
              label={t("risk.distanceLabel")}
              ddClassName="font-display tabular-nums mt-1 text-base font-bold text-ink"
            >
              {format.distanceKm(plan.route.distanceKm)}
            </MetricTile>
            <MetricTile
              label={t("risk.durationLabel")}
              ddClassName="font-display tabular-nums mt-1 text-base font-bold text-ink"
            >
              {format.durationMinutes(plan.route.durationMinutes)}
            </MetricTile>
            <MetricTile label={t("risk.autobahnenLabel")} ddClassName="mt-1.5">
              <AutobahnPills autobahnIds={plan.route.autobahnIds} emptyLabel={t("app.none")} />
            </MetricTile>
            <MetricTile
              label={t("risk.statesCrossedLabel")}
              ddClassName="mt-1 break-words text-sm font-medium text-ink"
            >
              {statesSummary}
            </MetricTile>
          </dl>
        )}

        {showLowRiskReassurance ? (
          <p className="mt-4 text-sm leading-5 text-ink-body">{t("risk.noRisksReassurance")}</p>
        ) : activeReasons.length > 0 ? (
          <div className="mt-4">
            <h3 className="text-xs font-medium text-ink">{t("risk.topReasonsHeading")}</h3>
            <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-5 text-ink-body">
              {activeReasons.map((reasonKey) => (
                <li key={reasonKey} className="break-words">
                  {translateTripReason(locale, reasonKey)}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {degradedSourceLabels.length > 0 ? (
          <div
            role="status"
            aria-live="polite"
            className="mt-4 min-w-0 rounded-card-sm border border-surface-pressed bg-surface-subtle p-3.5"
          >
            <p className="text-xs font-medium text-ink">{t("degradedSources.bannerTitle")}</p>
            <p className="mt-1 break-words text-xs leading-5 text-ink-body">
              {t("degradedSources.bannerDescription", {
                sources: degradedSourceLabels.join(", "),
              })}
            </p>
          </div>
        ) : null}
      </div>
    </section>
  );
});
