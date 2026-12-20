"use client";

import { memo } from "react";
import type { Locale } from "@/i18n";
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

const DATE_TIME_FORMATTERS: Readonly<Record<Locale, Intl.DateTimeFormat>> = {
  en: new Intl.DateTimeFormat("en-US", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: "Europe/Berlin",
  }),
  de: new Intl.DateTimeFormat("de-DE", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: "Europe/Berlin",
  }),
};

const CIVIL_DATE_FORMATTERS: Readonly<Record<Locale, Intl.DateTimeFormat>> = {
  en: new Intl.DateTimeFormat("en-US", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }),
  de: new Intl.DateTimeFormat("de-DE", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "UTC",
  }),
};

const COMPACT_OFFSET_REGEX = /([+-]\d{2})(\d{2})$/;
const CIVIL_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

function formatDateTimeWithFallback(
  locale: Locale,
  rawTimestamp: string | undefined,
): string | null {
  if (typeof rawTimestamp !== "string") {
    return null;
  }
  const trimmed = rawTimestamp.trim();
  if (trimmed.length === 0) {
    return null;
  }
  const normalized = trimmed.replace(COMPACT_OFFSET_REGEX, "$1:$2");
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) {
    return trimmed;
  }
  return DATE_TIME_FORMATTERS[locale].format(parsed);
}

function formatCivilDateWithFallback(locale: Locale, rawDate: string): string {
  const trimmed = rawDate.trim();
  const match = CIVIL_DATE_REGEX.exec(trimmed);
  if (!match) {
    return trimmed;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return trimmed;
  }
  return CIVIL_DATE_FORMATTERS[locale].format(date);
}

function formatCivilDateRange(locale: Locale, startDate: string, endDate: string): string {
  const startTrimmed = startDate.trim();
  const endTrimmed = endDate.trim();
  const formattedStart = formatCivilDateWithFallback(locale, startTrimmed);
  if (endTrimmed.length === 0 || endTrimmed === startTrimmed) {
    return formattedStart;
  }
  const formattedEnd = formatCivilDateWithFallback(locale, endTrimmed);
  return `${formattedStart} – ${formattedEnd}`;
}

function getTrimmedNonEmptyLines(lines: readonly string[]): string[] {
  const result: string[] = [];
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (trimmed.length > 0) {
      result.push(trimmed);
    }
  }
  return result;
}

function lookupOwnString(
  record: Readonly<Record<string, string>>,
  key: string,
): string | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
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

interface SemanticBadgeStyle {
  readonly badge: string;
  readonly dot: string;
}

const ROAD_EVENT_BADGE_STYLES: Readonly<Record<RoadEventCategory, SemanticBadgeStyle>> = {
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
    dot: "bg-status-roadwork",
  },
};

const ALERT_SEVERITY_STYLES: Readonly<Record<AlertSeverity, SemanticBadgeStyle>> = {
  extreme: {
    badge: "bg-status-closure-bg text-status-closure-text",
    dot: "bg-status-closure",
  },
  severe: {
    badge: "bg-status-closure-bg text-status-closure-text",
    dot: "bg-status-closure",
  },
  moderate: {
    badge: "bg-status-warning-bg text-status-warning-text",
    dot: "bg-status-warning",
  },
  minor: {
    badge: "border border-surface-pressed bg-surface-soft text-ink",
    dot: "bg-ink-body",
  },
};

const CONGESTION_RISK_STYLES: Readonly<Record<RiskLevel, SemanticBadgeStyle>> = {
  low: {
    badge: "bg-status-go-bg text-status-go-text",
    dot: "bg-status-go",
  },
  moderate: {
    badge: "bg-status-roadwork-bg text-status-roadwork-text",
    dot: "bg-status-roadwork",
  },
  high: {
    badge: "bg-status-closure-bg text-status-closure-text",
    dot: "bg-status-closure",
  },
};

const FOCUS_BUTTON_BASE_CLASS =
  "inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-pill px-3.5 py-2 text-xs font-medium transition-colors";

function getFocusButtonClass(isFocused: boolean): string {
  return `${FOCUS_BUTTON_BASE_CLASS} ${
    isFocused ? "bg-uber-black text-canvas" : "bg-surface-soft text-ink hover:bg-surface-pressed"
  }`;
}

function getCardFrameClass(isFocused: boolean): string {
  return `min-w-0 rounded-card border bg-canvas p-4 transition-colors ${
    isFocused ? "border-ink ring-1 ring-ink" : "border-surface-pressed"
  }`;
}

export function TimelineEmptyState({ message }: { readonly message: string }) {
  return (
    <p className="rounded-card border border-surface-pressed bg-surface-subtle p-4 text-sm leading-5 text-ink-body">
      {message}
    </p>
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
  const { locale, format, t } = useI18n();
  const badgeStyle = ROAD_EVENT_BADGE_STYLES[categoryKind];
  const badgeLabel =
    categoryKind === "closure"
      ? t("timeline.closureBadge")
      : categoryKind === "warning"
        ? t("timeline.warningBadge")
        : t("timeline.roadworkBadge");

  const roadId = item.roadId.trim();
  const subtitle = item.subtitle?.trim() ?? "";
  const extent = item.extent?.trim() ?? "";
  const formattedStart = formatDateTimeWithFallback(locale, item.startTimestamp);
  const showDistance =
    typeof item.distanceToRouteKm === "number" &&
    Number.isFinite(item.distanceToRouteKm) &&
    item.distanceToRouteKm >= 0;
  const descriptionLines = getTrimmedNonEmptyLines(item.description);

  return (
    <article
      data-timeline-card={categoryKind}
      data-timeline-id={item.id}
      data-focused={isFocused ? "true" : "false"}
      className={getCardFrameClass(isFocused)}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <span
          data-category-badge={categoryKind}
          className={`inline-flex items-center gap-1.5 rounded-pill px-2.5 py-0.5 text-xs font-medium ${badgeStyle.badge}`}
        >
          <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${badgeStyle.dot}`} />
          <span>{badgeLabel}</span>
        </span>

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

      <h3 className="mt-2 break-words text-sm font-bold leading-5 text-ink">{item.title}</h3>
      {subtitle.length > 0 ? (
        <p className="mt-0.5 break-words text-xs font-medium text-ink-body">{subtitle}</p>
      ) : null}

      {extent.length > 0 || formattedStart !== null || showDistance ? (
        <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-body">
          {extent.length > 0 ? (
            <span className="tabular-nums break-words">
              <span className="font-medium text-ink">{t("timeline.extentLabel")}: </span>
              {extent}
            </span>
          ) : null}
          {formattedStart !== null ? (
            <span className="tabular-nums break-words">
              <span className="font-medium text-ink">{t("timeline.startLabel")}: </span>
              {formattedStart}
            </span>
          ) : null}
          {showDistance ? (
            <span className="tabular-nums">
              {t("timeline.offRouteLabel", {
                distance: format.distanceKm(item.distanceToRouteKm!),
              })}
            </span>
          ) : null}
        </div>
      ) : null}

      {descriptionLines.length > 0 ? (
        <ul className="mt-2.5 space-y-1 text-xs leading-4 text-ink-body">
          {descriptionLines.map((line, index) => (
            <li key={`${item.id}-desc-${index}`} className="break-words">
              {line}
            </li>
          ))}
        </ul>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-surface-pressed pt-3">
        <button
          type="button"
          aria-pressed={isFocused}
          aria-label={t("timeline.focusItemLabel", { title: item.title })}
          onClick={() => onFocusItem({ kind: categoryKind, id: item.id, point: item.point })}
          className={getFocusButtonClass(isFocused)}
        >
          {t("timeline.focusOnMap")}
        </button>
      </div>
    </article>
  );
});

export const AlertCard = memo(function AlertCard({ alert }: { readonly alert: OfficialAlert }) {
  const { locale, dictionary, t } = useI18n();
  const severityStyle = ALERT_SEVERITY_STYLES[alert.severity];
  const description = alert.description?.trim() ?? "";
  const stateName = alert.state ? dictionary.states[alert.state] : null;
  const formattedEffective = formatDateTimeWithFallback(locale, alert.effectiveIso);
  const formattedExpires = formatDateTimeWithFallback(locale, alert.expiresIso);

  return (
    <article
      data-timeline-card="alert"
      data-timeline-id={alert.id}
      className="min-w-0 rounded-card border border-surface-pressed bg-canvas p-4"
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <span
          data-severity-badge={alert.severity}
          className={`inline-flex items-center gap-1.5 rounded-pill px-2.5 py-0.5 text-xs font-medium ${severityStyle.badge}`}
        >
          <span
            aria-hidden="true"
            className={`h-2 w-2 shrink-0 rounded-full ${severityStyle.dot}`}
          />
          <span>{dictionary.alerts.severities[alert.severity]}</span>
        </span>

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
        <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-body">
          {formattedEffective !== null ? (
            <span className="tabular-nums break-words">
              <span className="font-medium text-ink">{t("alerts.effectiveLabel")}: </span>
              {formattedEffective}
            </span>
          ) : null}
          {formattedExpires !== null ? (
            <span className="tabular-nums break-words">
              <span className="font-medium text-ink">{t("alerts.expiresLabel")}: </span>
              {formattedExpires}
            </span>
          ) : null}
        </div>
      ) : null}
    </article>
  );
});

export const HolidayCard = memo(function HolidayCard({
  advisory,
}: {
  readonly advisory: HolidayAdvisory;
}) {
  const { locale, dictionary, t } = useI18n();
  const riskStyle = CONGESTION_RISK_STYLES[advisory.congestionRisk];
  const dateRange = formatCivilDateRange(locale, advisory.startDate, advisory.endDate);

  return (
    <article
      data-timeline-card="holiday"
      className="min-w-0 rounded-card border border-surface-pressed bg-canvas p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center rounded-pill border border-surface-pressed bg-surface-soft px-2.5 py-0.5 text-xs font-medium text-ink">
            {dictionary.states[advisory.state]}
          </span>
          <span className="inline-flex items-center rounded-pill border border-surface-pressed bg-canvas px-2.5 py-0.5 text-xs font-medium text-ink-body">
            {dictionary.holidays.kinds[advisory.kind]}
          </span>
        </div>

        <span
          data-congestion-risk={advisory.congestionRisk}
          className={`inline-flex items-center gap-1.5 rounded-pill px-2.5 py-0.5 text-xs font-medium ${riskStyle.badge}`}
        >
          <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${riskStyle.dot}`} />
          <span>
            {t("holidays.congestionRiskLabel")}: {dictionary.risk.levels[advisory.congestionRisk]}
          </span>
        </span>
      </div>

      <h3 className="mt-2 break-words text-sm font-bold leading-5 text-ink">{advisory.name}</h3>
      <p className="tabular-nums mt-1 text-xs text-ink-body">{dateRange}</p>
    </article>
  );
});

export const WeatherSegmentCard = memo(function WeatherSegmentCard({
  segment,
  isFocused,
  onFocusItem,
}: {
  readonly segment: WeatherSegment;
  readonly isFocused: boolean;
  readonly onFocusItem: (target: MapFocusTarget | null) => void;
}) {
  const { dictionary, format, t } = useI18n();
  const focusId = String(segment.waypointIndex);
  const formattedEta = format.etaTime(segment.etaIso);
  const rawCondition = segment.condition.trim();
  const conditionLabel =
    lookupOwnString(dictionary.weather.conditions, rawCondition.toLowerCase()) ??
    (rawCondition.length > 0 ? rawCondition : "--");

  const temperatureText =
    segment.temperatureC !== null && Number.isFinite(segment.temperatureC)
      ? format.temperatureC(segment.temperatureC)
      : "--";
  const precipitationText =
    segment.precipitationMm !== null && Number.isFinite(segment.precipitationMm)
      ? format.precipitationMm(segment.precipitationMm)
      : "--";
  const windText =
    segment.windSpeedKmh !== null && Number.isFinite(segment.windSpeedKmh)
      ? format.windSpeedKmh(segment.windSpeedKmh)
      : "--";
  const visibilityText =
    segment.visibilityM !== null && Number.isFinite(segment.visibilityM)
      ? format.visibility(segment.visibilityM)
      : "--";

  const hazards = getUniqueHazards(segment.hazards);

  return (
    <article
      data-timeline-card="weather_segment"
      data-timeline-id={focusId}
      data-focused={isFocused ? "true" : "false"}
      className={getCardFrameClass(isFocused)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="tabular-nums inline-flex items-center rounded-pill border border-surface-pressed bg-surface-soft px-2.5 py-0.5 text-xs font-medium text-ink">
          {t("weather.etaLabel")} {formattedEta}
        </span>
        <span className="break-words text-sm font-bold text-ink">{conditionLabel}</span>
      </div>

      <dl className="mt-3 grid grid-cols-2 gap-2">
        <div className="min-w-0 rounded-input bg-surface-subtle px-3 py-2">
          <dt className="text-[11px] leading-4 text-ink-body">{t("weather.temperatureLabel")}</dt>
          <dd className="tabular-nums mt-0.5 text-xs font-bold text-ink">{temperatureText}</dd>
        </div>
        <div className="min-w-0 rounded-input bg-surface-subtle px-3 py-2">
          <dt className="text-[11px] leading-4 text-ink-body">{t("weather.precipitationLabel")}</dt>
          <dd className="tabular-nums mt-0.5 text-xs font-bold text-ink">{precipitationText}</dd>
        </div>
        <div className="min-w-0 rounded-input bg-surface-subtle px-3 py-2">
          <dt className="text-[11px] leading-4 text-ink-body">{t("weather.windLabel")}</dt>
          <dd className="tabular-nums mt-0.5 text-xs font-bold text-ink">{windText}</dd>
        </div>
        <div className="min-w-0 rounded-input bg-surface-subtle px-3 py-2">
          <dt className="text-[11px] leading-4 text-ink-body">{t("weather.visibilityLabel")}</dt>
          <dd className="tabular-nums mt-0.5 text-xs font-bold text-ink">{visibilityText}</dd>
        </div>
      </dl>

      {hazards.length > 0 ? (
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          {hazards.map((hazard) => {
            const isIce = hazard === "ice_risk";
            const hazardLabel = lookupOwnString(dictionary.weather.hazards, hazard) ?? hazard;
            return (
              <span
                key={hazard}
                data-hazard-pill={hazard}
                className={`inline-flex items-center gap-1.5 rounded-pill px-2.5 py-0.5 text-xs font-medium ${
                  isIce
                    ? "bg-status-closure-bg text-status-closure-text"
                    : "bg-status-warning-bg text-status-warning-text"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`h-2 w-2 shrink-0 rounded-full ${
                    isIce ? "bg-status-closure" : "bg-status-warning"
                  }`}
                />
                <span>{hazardLabel}</span>
              </span>
            );
          })}
        </div>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-surface-pressed pt-3">
        <button
          type="button"
          aria-pressed={isFocused}
          aria-label={t("timeline.focusWeatherLabel", { eta: formattedEta })}
          onClick={() =>
            onFocusItem({ kind: "weather_segment", id: focusId, point: segment.point })
          }
          className={getFocusButtonClass(isFocused)}
        >
          {t("timeline.focusOnMap")}
        </button>
      </div>
    </article>
  );
});

export const WebcamCard = memo(function WebcamCard({
  item,
  isFocused,
  onFocusItem,
  onOpenWebcam,
}: {
  readonly item: AutobahnItem;
  readonly isFocused: boolean;
  readonly onFocusItem: (target: MapFocusTarget | null) => void;
  readonly onOpenWebcam: (webcam: AutobahnItem) => void;
}) {
  const { format, t } = useI18n();
  const roadId = item.roadId.trim();
  const title = item.title.trim() || t("webcamModal.dialogLabel");
  const subtitle = item.subtitle?.trim() ?? "";
  const showDistance =
    typeof item.distanceToRouteKm === "number" &&
    Number.isFinite(item.distanceToRouteKm) &&
    item.distanceToRouteKm >= 0;

  return (
    <article
      data-timeline-card="webcam"
      data-timeline-id={item.id}
      data-focused={isFocused ? "true" : "false"}
      className={getCardFrameClass(isFocused)}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        {roadId.length > 0 ? (
          <span
            data-webcam-road-tag={roadId}
            className="tabular-nums inline-flex items-center gap-1.5 rounded-pill bg-status-webcam-bg px-2.5 py-0.5 text-xs font-medium text-status-webcam-text"
          >
            <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-status-webcam" />
            <span>{roadId}</span>
          </span>
        ) : null}

        {showDistance ? (
          <span className="tabular-nums text-xs text-ink-body">
            {t("timeline.offRouteLabel", {
              distance: format.distanceKm(item.distanceToRouteKm!),
            })}
          </span>
        ) : null}
      </div>

      <h3 className="mt-2 break-words text-sm font-bold leading-5 text-ink">{title}</h3>
      {subtitle.length > 0 ? (
        <p className="mt-0.5 break-words text-xs font-medium text-ink-body">{subtitle}</p>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-surface-pressed pt-3">
        <button
          type="button"
          aria-label={t("timeline.previewWebcamLabel", { title })}
          onClick={() => onOpenWebcam(item)}
          className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-pill bg-uber-black px-4 py-2 text-xs font-medium text-canvas transition-colors hover:bg-uber-black-elevated"
        >
          {t("timeline.previewWebcam")}
        </button>

        <button
          type="button"
          aria-pressed={isFocused}
          aria-label={t("timeline.focusItemLabel", { title })}
          onClick={() => onFocusItem({ kind: "webcam", id: item.id, point: item.point })}
          className={getFocusButtonClass(isFocused)}
        >
          {t("timeline.focusOnMap")}
        </button>
      </div>
    </article>
  );
});
