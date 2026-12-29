"use client";

import { usePathname } from "next/navigation";
import { Fragment, memo, type ReactNode } from "react";
import { translateDegradedSource, translateTripReason, type Locale } from "@/i18n";
import { useI18n } from "@/i18n/provider";
import {
  normalizeAutobahnId,
  toAutobahnSlug,
  type RiskLevel,
  type TripReasonKey,
} from "@/lib/domain";
import { buildLocalizedPath, stripLocaleFromPathname } from "@/lib/locale-routing";
import type { TripPlanResponse } from "@/types/trip-plan";
import { OnDemandLink } from "./OnDemandLink";
import { Pill } from "./Pill";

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
    cardBorder: "border-status-roadwork-text",
    headerSurface: "bg-status-roadwork-bg",
    pill: "border-status-roadwork-text bg-status-roadwork-bg text-status-roadwork-text",
    dot: "bg-status-roadwork-text",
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

const METRIC_TILE_DD_CLASSES = {
  metric: "font-display tabular-nums mt-1 text-base font-bold text-ink",
  primaryMetric: "font-display tabular-nums mt-1 text-2xl font-bold leading-tight text-ink",
  pills: "mt-1.5",
  text: "mt-1 break-words text-sm font-medium text-ink",
} as const;

type MetricTileVariant = keyof typeof METRIC_TILE_DD_CLASSES;

function MetricTile({
  label,
  children,
  variant = "metric",
  className = "",
}: {
  readonly label: string;
  readonly children: ReactNode;
  readonly variant?: MetricTileVariant;
  readonly className?: string;
}) {
  return (
    <div className={`min-w-0 rounded-input bg-surface-subtle p-3 ${className}`.trim()}>
      <dt className="text-xs text-ink-body">{label}</dt>
      <dd className={METRIC_TILE_DD_CLASSES[variant]}>{children}</dd>
    </div>
  );
}

function AutobahnPills({
  autobahnIds,
  emptyLabel,
  locale,
  normalizedPathname,
}: {
  readonly autobahnIds: readonly string[];
  readonly emptyLabel: string;
  readonly locale: Locale;
  readonly normalizedPathname: string;
}) {
  if (autobahnIds.length === 0) {
    return <span className="text-sm font-medium text-ink">{emptyLabel}</span>;
  }

  return (
    <span className="flex flex-wrap items-center gap-1.5">
      {autobahnIds.map((roadId, index) => {
        const normalizedRoadId = normalizeAutobahnId(roadId);
        const separator =
          index < autobahnIds.length - 1 ? <span className="sr-only">{", "}</span> : null;

        if (normalizedRoadId === undefined) {
          return (
            <Fragment key={`${roadId}-${index}`}>
              <Pill tone="canvas" tabular data-autobahn-pill={roadId}>
                {roadId}
              </Pill>
              {separator}
            </Fragment>
          );
        }

        const corridorSubPath = `/autobahn/${toAutobahnSlug(normalizedRoadId)}`;
        const isCurrentCorridor = normalizedPathname === corridorSubPath;

        return (
          <Fragment key={`${roadId}-${index}`}>
            <OnDemandLink
              href={buildLocalizedPath(locale, corridorSubPath)}
              data-autobahn-pill={roadId}
              aria-current={isCurrentCorridor ? "page" : undefined}
              className={`tabular-nums inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-pill border px-3 text-xs font-medium transition-colors ${
                isCurrentCorridor
                  ? "border-uber-black bg-uber-black text-canvas hover:bg-uber-black-elevated has-[[data-link-pending=true]]:bg-uber-black-elevated"
                  : "border-surface-pressed bg-canvas text-ink hover:border-uber-black hover:bg-surface-soft has-[[data-link-pending=true]]:border-uber-black has-[[data-link-pending=true]]:bg-surface-soft"
              }`}
            >
              {roadId}
            </OnDemandLink>
            {separator}
          </Fragment>
        );
      })}
    </span>
  );
}

export const TripSummaryBanner = memo(function TripSummaryBanner({ plan }: TripSummaryBannerProps) {
  const { locale, dictionary, format, t } = useI18n();
  const pathname = usePathname();
  const normalizedPathname = pathname !== null ? stripLocaleFromPathname(pathname) : "";
  const isCorridor = plan.route.mode === "corridor";
  const heading = isCorridor ? t("app.corridorSummaryHeading") : t("app.resultsLoadedHeading");
  const overallRisk = plan.intelligence.summary.overallRisk;
  const riskTokens = RISK_VISUAL_TOKENS[overallRisk];
  const activeReasons = getActiveRiskReasons(plan.intelligence.summary.reasons);
  const showLowRiskReassurance = overallRisk === "low" && activeReasons.length === 0;
  const degradedSourceLabels = getDegradedSourceLabels(locale, plan.degradedSources);

  const hasComputedDistance = Number.isFinite(plan.route.distanceKm) && plan.route.distanceKm > 0;
  const hasComputedDuration =
    Number.isFinite(plan.route.durationMinutes) && plan.route.durationMinutes > 0;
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
          <Pill tone="canvas" size="md">
            {dictionary.fuelTypes[plan.stops.vehicleType]}
          </Pill>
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
            <MetricTile label={t("corridorForm.roadLabel")} variant="pills" className="col-span-2">
              <AutobahnPills
                autobahnIds={plan.route.autobahnIds}
                emptyLabel={t("app.none")}
                locale={locale}
                normalizedPathname={normalizedPathname}
              />
            </MetricTile>
            <MetricTile
              label={t("timeline.closuresTab")}
              variant="primaryMetric"
              className="col-span-2"
            >
              {format.number(plan.autobahn.closures.length)}
            </MetricTile>
            <MetricTile label={t("timeline.roadworksTab")}>
              {format.number(plan.autobahn.roadworks.length)}
            </MetricTile>
            <MetricTile label={t("timeline.warningsTab")}>
              {format.number(plan.autobahn.warnings.length)}
            </MetricTile>
          </dl>
        ) : (
          <dl className="grid grid-cols-2 gap-3">
            <MetricTile label={t("risk.distanceLabel")}>
              {hasComputedDistance ? format.distanceKm(plan.route.distanceKm) : "—"}
            </MetricTile>
            <MetricTile label={t("risk.durationLabel")}>
              {hasComputedDuration ? format.durationMinutes(plan.route.durationMinutes) : "—"}
            </MetricTile>
            <MetricTile label={t("risk.autobahnenLabel")} variant="pills">
              <AutobahnPills
                autobahnIds={plan.route.autobahnIds}
                emptyLabel={t("app.none")}
                locale={locale}
                normalizedPathname={normalizedPathname}
              />
            </MetricTile>
            <MetricTile label={t("risk.statesCrossedLabel")} variant="text">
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
            className="mt-4 min-w-0 rounded-card-sm bg-surface-subtle p-3.5"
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
