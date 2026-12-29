"use client";

import { memo, useId, useState, type ReactNode } from "react";
import { translateWeatherCondition, translateWeatherHazard } from "@/i18n";
import { useI18n } from "@/i18n/provider";
import type { AlertSeverity, RiskLevel, WeatherHazard } from "@/lib/domain";
import type { AutobahnItem } from "@/modules/autobahn-feed/types";
import type {
  HolidayAdvisory,
  OfficialAlert,
  WeatherSegment,
} from "@/modules/trip-intelligence/types";
import type { MapFocusTarget } from "./app-shell-types";

export type RoadEventCategory = "closure" | "warning" | "roadwork";

interface SemanticBadgeStyle {
  readonly badge: string;
  readonly dot: string;
}

const BADGE_TONES = {
  closure: {
    badge: "bg-status-closure-bg text-status-closure-text",
    dot: "bg-status-closure",
  },
  warning: {
    badge: "bg-status-warning-bg text-status-warning-text",
    dot: "bg-status-warning",
  },
  roadwork: {
    badge: "bg-status-roadwork-bg text-status-roadwork-text",
    dot: "bg-status-roadwork-text",
  },
  go: {
    badge: "bg-status-go-bg text-status-go-text",
    dot: "bg-status-go",
  },
  neutral: {
    badge: "border border-surface-pressed bg-surface-soft text-ink",
    dot: "bg-ink-body",
  },
} as const satisfies Record<string, SemanticBadgeStyle>;

const ROAD_EVENT_BADGE_STYLES: Readonly<Record<RoadEventCategory, SemanticBadgeStyle>> = {
  closure: BADGE_TONES.closure,
  warning: BADGE_TONES.warning,
  roadwork: BADGE_TONES.roadwork,
};

const ALERT_SEVERITY_STYLES: Readonly<Record<AlertSeverity, SemanticBadgeStyle>> = {
  extreme: BADGE_TONES.closure,
  severe: BADGE_TONES.closure,
  moderate: BADGE_TONES.warning,
  minor: BADGE_TONES.neutral,
};

const CONGESTION_RISK_STYLES: Readonly<Record<RiskLevel, SemanticBadgeStyle>> = {
  low: BADGE_TONES.go,
  moderate: BADGE_TONES.roadwork,
  high: BADGE_TONES.closure,
};

const FOCUS_BUTTON_BASE_CLASS =
  "inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-pill px-3.5 py-2 text-xs font-medium transition-colors";

const INLINE_DESCRIPTION_MAX_CHARS = 90;

function getValidDistanceKm(value: number | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

function formatFiniteMetric(value: number | null, formatter: (num: number) => string): string {
  return value !== null && Number.isFinite(value) ? formatter(value) : "--";
}

function getUsefulDescriptionLines(
  lines: readonly string[],
  title: string,
  subtitle: string,
): string[] {
  const seen = new Set<string>();
  const normalizedTitle = title.trim().toLowerCase();
  const normalizedSubtitle = subtitle.trim().toLowerCase();
  if (normalizedTitle.length > 0) {
    seen.add(normalizedTitle);
  }
  if (normalizedSubtitle.length > 0) {
    seen.add(normalizedSubtitle);
  }

  const result: string[] = [];
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (trimmed.length === 0) {
      continue;
    }
    const normalized = trimmed.toLowerCase();
    if (seen.has(normalized)) {
      continue;
    }
    seen.add(normalized);
    result.push(trimmed);
  }
  return result;
}

function getUniqueHazards(hazards: readonly WeatherHazard[]): WeatherHazard[] {
  const unique: WeatherHazard[] = [];
  const seen = new Set<WeatherHazard>();
  for (const hazard of hazards) {
    if (!seen.has(hazard)) {
      seen.add(hazard);
      unique.push(hazard);
    }
  }
  return unique;
}

type BadgeDataAttrs = Readonly<Record<`data-${string}`, string>>;

function StatusBadge({
  style,
  children,
  dataAttrs,
}: {
  readonly style: SemanticBadgeStyle;
  readonly children: ReactNode;
  readonly dataAttrs?: BadgeDataAttrs;
}) {
  return (
    <span
      {...dataAttrs}
      className={`inline-flex max-w-full items-center gap-1.5 rounded-pill px-2.5 py-0.5 text-xs font-medium ${style.badge}`}
    >
      <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${style.dot}`} />
      <span className="min-w-0 break-words">{children}</span>
    </span>
  );
}

function MetadataField({ label, value }: { readonly label: string; readonly value: string }) {
  return (
    <span className="min-w-0 max-w-full tabular-nums break-words [overflow-wrap:anywhere]">
      <span className="font-medium text-ink">{label}: </span>
      {value}
    </span>
  );
}

interface CardFocusAction {
  readonly target: MapFocusTarget;
  readonly isFocused: boolean;
  readonly ariaLabel: string;
  readonly onFocusItem: (target: MapFocusTarget | null) => void;
}

function TimelineCardFrame({
  cardKind,
  cardId,
  focusAction,
  children,
}: {
  readonly cardKind: string;
  readonly cardId?: string;
  readonly focusAction?: CardFocusAction;
  readonly children: ReactNode;
}) {
  const { t } = useI18n();
  const isFocused = focusAction?.isFocused ?? false;

  return (
    <article
      data-timeline-card={cardKind}
      data-timeline-id={cardId}
      data-focused={focusAction ? (isFocused ? "true" : "false") : undefined}
      className={`min-w-0 rounded-card border bg-canvas p-4 transition-colors ${
        isFocused ? "border-ink ring-1 ring-ink" : "border-surface-pressed"
      }`}
    >
      {children}

      {focusAction !== undefined ? (
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-surface-pressed pt-3">
          <button
            type="button"
            aria-pressed={focusAction.isFocused}
            aria-label={focusAction.ariaLabel}
            onClick={() => focusAction.onFocusItem(focusAction.target)}
            className={`${FOCUS_BUTTON_BASE_CLASS} ${
              focusAction.isFocused
                ? "bg-uber-black text-canvas"
                : "bg-surface-soft text-ink hover:bg-surface-pressed"
            }`}
          >
            {t("timeline.focusOnMap")}
          </button>
        </div>
      ) : null}
    </article>
  );
}

function WeatherMetricTile({ label, value }: { readonly label: string; readonly value: string }) {
  return (
    <div className="min-w-0 rounded-input bg-surface-subtle px-3 py-2">
      <dt className="text-[11px] leading-4 text-ink-body">{label}</dt>
      <dd className="tabular-nums mt-0.5 text-xs font-bold text-ink">{value}</dd>
    </div>
  );
}

export function TimelineEmptyState({ message }: { readonly message: string }) {
  return (
    <p className="rounded-card border border-surface-pressed bg-surface-subtle p-4 text-sm leading-5 text-ink-body">
      {message}
    </p>
  );
}

function MapPinIcon() {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path
        d="M8 14.25S3 10.1 3 6.25a5 5 0 1 1 10 0C13 10.1 8 14.25 8 14.25Z"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="8" cy="6.25" r="1.75" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

function ChevronDownIcon({ expanded }: { readonly expanded: boolean }) {
  return (
    <svg
      aria-hidden="true"
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`shrink-0 transition-transform duration-150 motion-reduce:transition-none ${
        expanded ? "rotate-180" : ""
      }`}
    >
      <path
        d="M4 6l4 4 4-4"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function RoadEventDetails({
  item,
  categoryKind,
  collapsibleDescription = false,
  headerAction,
}: {
  readonly item: AutobahnItem;
  readonly categoryKind: RoadEventCategory;
  readonly collapsibleDescription?: boolean;
  readonly headerAction?: ReactNode;
}) {
  const { format, t } = useI18n();
  const detailsId = useId();
  const [isExpanded, setIsExpanded] = useState(false);

  const badgeLabel =
    categoryKind === "closure"
      ? t("timeline.closureBadge")
      : categoryKind === "warning"
        ? t("timeline.warningBadge")
        : t("timeline.roadworkBadge");

  const roadId = item.roadId.trim();
  const subtitle = item.subtitle?.trim() ?? "";
  const formattedExtent = format.extent(item.extent, item.point);
  const formattedStart = format.dateTime(item.startTimestamp);
  const distanceKm = getValidDistanceKm(item.distanceToRouteKm);
  const descriptionLines = getUsefulDescriptionLines(item.description, item.title, subtitle);
  const shouldCollapseDescription =
    collapsibleDescription &&
    (descriptionLines.length > 1 ||
      (descriptionLines.length === 1 && descriptionLines[0].length > INLINE_DESCRIPTION_MAX_CHARS));

  return (
    <>
      <div className="flex min-w-0 items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <StatusBadge
              style={ROAD_EVENT_BADGE_STYLES[categoryKind]}
              dataAttrs={{ "data-category-badge": categoryKind }}
            >
              {badgeLabel}
            </StatusBadge>

            {roadId.length > 0 ? (
              <span className="tabular-nums inline-flex items-center rounded-pill border border-surface-pressed bg-surface-soft px-2.5 py-0.5 text-xs font-medium text-ink">
                {roadId}
              </span>
            ) : null}

            {item.isBlocked ? (
              <span
                data-blocked-badge="true"
                className="inline-flex items-center rounded-pill bg-status-closure-bg px-2.5 py-0.5 text-xs font-medium text-status-closure-text"
              >
                {t("timeline.blockedBadge")}
              </span>
            ) : null}
          </div>

          <h3 className="mt-1.5 break-words text-sm font-bold leading-5 text-ink">{item.title}</h3>
          {subtitle.length > 0 ? (
            <p className="mt-0.5 break-words text-xs font-medium text-ink-body">{subtitle}</p>
          ) : null}
        </div>

        {headerAction !== undefined ? <div className="shrink-0">{headerAction}</div> : null}
      </div>

      {formattedExtent !== null || formattedStart !== null || distanceKm !== null ? (
        <div className="mt-2 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-body">
          {formattedExtent !== null ? (
            <MetadataField label={t("timeline.extentLabel")} value={formattedExtent} />
          ) : null}
          {formattedStart !== null ? (
            <MetadataField label={t("timeline.startLabel")} value={formattedStart} />
          ) : null}
          {distanceKm !== null ? (
            <span className="min-w-0 max-w-full tabular-nums">
              {t("timeline.offRouteLabel", { distance: format.distanceKm(distanceKm) })}
            </span>
          ) : null}
        </div>
      ) : null}

      {descriptionLines.length > 0 ? (
        shouldCollapseDescription ? (
          <div className="mt-1">
            <button
              type="button"
              data-details-toggle="true"
              aria-expanded={isExpanded}
              aria-controls={detailsId}
              onClick={() => setIsExpanded((prev) => !prev)}
              className="-ms-2.5 inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center gap-1.5 rounded-pill px-2.5 py-2 text-xs font-medium text-ink transition-colors hover:bg-surface-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-uber-black"
            >
              <ChevronDownIcon expanded={isExpanded} />
              <span>
                {isExpanded
                  ? t("timeline.detailsHide")
                  : t("timeline.detailsShow", { count: format.number(descriptionLines.length) })}
              </span>
            </button>

            {isExpanded ? (
              <ul
                id={detailsId}
                data-details-list="true"
                className="mt-1 space-y-1 border-t border-surface-pressed pt-2 text-xs leading-4 text-ink-body"
              >
                {descriptionLines.map((line, index) => (
                  <li key={`${item.id}-desc-${index}`} className="break-words">
                    {line}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : descriptionLines.length === 1 && collapsibleDescription ? (
          <p className="mt-2 break-words text-xs leading-4 text-ink-body">{descriptionLines[0]}</p>
        ) : (
          <ul className="mt-2.5 space-y-1 text-xs leading-4 text-ink-body">
            {descriptionLines.map((line, index) => (
              <li key={`${item.id}-desc-${index}`} className="break-words">
                {line}
              </li>
            ))}
          </ul>
        )
      ) : null}
    </>
  );
}

export const RoadEventCard = memo(function RoadEventCard({
  item,
  categoryKind,
  isFocused,
  onFocusItem,
}: {
  readonly item: AutobahnItem;
  readonly categoryKind: RoadEventCategory;
  readonly isFocused: boolean;
  readonly onFocusItem: (target: MapFocusTarget | null) => void;
}) {
  const { t } = useI18n();
  const focusLabel = t("timeline.focusItemLabel", { title: item.title });

  return (
    <article
      data-timeline-card={categoryKind}
      data-timeline-id={item.id}
      data-focused={isFocused ? "true" : "false"}
      className={`min-w-0 rounded-card border bg-canvas p-3.5 transition-colors ${
        isFocused ? "border-ink ring-1 ring-ink" : "border-surface-pressed"
      }`}
    >
      <RoadEventDetails
        item={item}
        categoryKind={categoryKind}
        collapsibleDescription
        headerAction={
          <button
            type="button"
            aria-pressed={isFocused}
            aria-label={focusLabel}
            title={t("timeline.focusOnMap")}
            onClick={() => onFocusItem({ kind: categoryKind, id: item.id, point: item.point })}
            className={`inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-pill transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-uber-black ${
              isFocused
                ? "bg-uber-black text-canvas"
                : "bg-surface-soft text-ink hover:bg-surface-pressed"
            }`}
          >
            <MapPinIcon />
          </button>
        }
      />
    </article>
  );
});

export const AlertCard = memo(function AlertCard({ alert }: { readonly alert: OfficialAlert }) {
  const { dictionary, format, t } = useI18n();
  const description = alert.description?.trim() ?? "";
  const stateName = alert.state ? dictionary.states[alert.state] : null;
  const formattedEffective = format.dateTime(alert.effectiveIso);
  const formattedExpires = format.dateTime(alert.expiresIso);

  return (
    <TimelineCardFrame cardKind="alert" cardId={alert.id}>
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        <StatusBadge
          style={ALERT_SEVERITY_STYLES[alert.severity]}
          dataAttrs={{ "data-severity-badge": alert.severity }}
        >
          {dictionary.alerts.severities[alert.severity]}
        </StatusBadge>

        <span className="inline-flex items-center rounded-pill border border-surface-pressed bg-surface-soft px-2.5 py-0.5 text-xs font-medium text-ink">
          {dictionary.alerts.sources[alert.source]}
        </span>

        {stateName !== null ? (
          <span className="inline-flex items-center rounded-pill border border-surface-pressed bg-canvas px-2.5 py-0.5 text-xs font-medium text-ink-body">
            {stateName}
          </span>
        ) : null}
      </div>

      <h3 className="mt-2 break-words text-sm font-bold leading-5 text-ink">{alert.headline}</h3>
      {description.length > 0 ? (
        <p className="mt-1 break-words text-xs leading-5 text-ink-body">{description}</p>
      ) : null}

      {formattedEffective !== null || formattedExpires !== null ? (
        <div className="mt-2.5 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-body">
          {formattedEffective !== null ? (
            <MetadataField label={t("alerts.effectiveLabel")} value={formattedEffective} />
          ) : null}
          {formattedExpires !== null ? (
            <MetadataField label={t("alerts.expiresLabel")} value={formattedExpires} />
          ) : null}
        </div>
      ) : null}
    </TimelineCardFrame>
  );
});

export const HolidayCard = memo(function HolidayCard({
  advisory,
}: {
  readonly advisory: HolidayAdvisory;
}) {
  const { dictionary, format, t } = useI18n();
  const dateRange = format.civilDateRange(advisory.startDate, advisory.endDate);

  return (
    <TimelineCardFrame cardKind="holiday">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center rounded-pill border border-surface-pressed bg-surface-soft px-2.5 py-0.5 text-xs font-medium text-ink">
            {dictionary.states[advisory.state]}
          </span>
          <span className="inline-flex items-center rounded-pill border border-surface-pressed bg-canvas px-2.5 py-0.5 text-xs font-medium text-ink-body">
            {dictionary.holidays.kinds[advisory.kind]}
          </span>
        </div>

        <StatusBadge
          style={CONGESTION_RISK_STYLES[advisory.congestionRisk]}
          dataAttrs={{ "data-congestion-risk": advisory.congestionRisk }}
        >
          {t("holidays.congestionRiskLabel")}: {dictionary.risk.levels[advisory.congestionRisk]}
        </StatusBadge>
      </div>

      <h3 className="mt-2 break-words text-sm font-bold leading-5 text-ink">{advisory.name}</h3>
      <p className="tabular-nums mt-1 min-w-0 break-words [overflow-wrap:anywhere] text-xs text-ink-body">
        {dateRange}
      </p>
    </TimelineCardFrame>
  );
});

export function WeatherSegmentDetails({
  segment,
  headingAs = "span",
  headerLayout = "between",
}: {
  readonly segment: WeatherSegment;
  readonly headingAs?: "span" | "h3";
  readonly headerLayout?: "between" | "start";
}) {
  const { locale, format, t } = useI18n();
  const formattedEta = format.etaTime(segment.etaIso);
  const conditionLabel = translateWeatherCondition(locale, segment.condition);
  const hazards = getUniqueHazards(segment.hazards);
  const ConditionTag = headingAs;

  return (
    <>
      <div
        className={`flex min-w-0 flex-wrap items-center gap-2 ${
          headerLayout === "between" ? "justify-between" : ""
        }`}
      >
        <span className="tabular-nums inline-flex items-center rounded-pill border border-surface-pressed bg-surface-soft px-2.5 py-0.5 text-xs font-medium text-ink">
          {t("weather.etaLabel")} {formattedEta}
        </span>
        <ConditionTag className="min-w-0 max-w-full break-words [overflow-wrap:anywhere] text-sm font-bold text-ink">
          {conditionLabel}
        </ConditionTag>
      </div>

      <dl className="mt-3 grid grid-cols-2 gap-2">
        <WeatherMetricTile
          label={t("weather.temperatureLabel")}
          value={formatFiniteMetric(segment.temperatureC, format.temperatureC)}
        />
        <WeatherMetricTile
          label={t("weather.precipitationLabel")}
          value={formatFiniteMetric(segment.precipitationMm, format.precipitationMm)}
        />
        <WeatherMetricTile
          label={t("weather.windLabel")}
          value={formatFiniteMetric(segment.windSpeedKmh, format.windSpeedKmh)}
        />
        <WeatherMetricTile
          label={t("weather.visibilityLabel")}
          value={formatFiniteMetric(segment.visibilityM, format.visibility)}
        />
      </dl>

      {hazards.length > 0 ? (
        <div className="mt-2.5 flex min-w-0 flex-wrap items-center gap-1.5">
          {hazards.map((hazard) => (
            <StatusBadge
              key={hazard}
              style={hazard === "ice_risk" ? BADGE_TONES.closure : BADGE_TONES.warning}
              dataAttrs={{ "data-hazard-pill": hazard }}
            >
              {translateWeatherHazard(locale, hazard)}
            </StatusBadge>
          ))}
        </div>
      ) : null}
    </>
  );
}

export const WeatherSegmentCard = memo(function WeatherSegmentCard({
  segment,
  isFocused,
  onFocusItem,
}: {
  readonly segment: WeatherSegment;
  readonly isFocused: boolean;
  readonly onFocusItem: (target: MapFocusTarget | null) => void;
}) {
  const { format, t } = useI18n();
  const focusId = String(segment.waypointIndex);
  const formattedEta = format.etaTime(segment.etaIso);

  return (
    <TimelineCardFrame
      cardKind="weather_segment"
      cardId={focusId}
      focusAction={{
        target: { kind: "weather_segment", id: focusId, point: segment.point },
        isFocused,
        ariaLabel: t("timeline.focusWeatherLabel", { eta: formattedEta }),
        onFocusItem,
      }}
    >
      <WeatherSegmentDetails segment={segment} />
    </TimelineCardFrame>
  );
});
