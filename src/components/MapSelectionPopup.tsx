"use client";

import { memo, useEffect } from "react";
import { translateWeatherCondition, translateWeatherHazard } from "@/i18n";
import { useI18n, type I18nContextValue } from "@/i18n/provider";
import type { GeoPoint } from "@/lib/geo";
import { buildAppleMapsDirectionsUrl, buildGoogleMapsDirectionsUrl } from "@/lib/navigation-links";
import type { AutobahnItem } from "@/modules/autobahn-feed/types";
import type { EvStop, FuelStop } from "@/modules/fuel-ev-stops/types";
import type { RouteContext } from "@/modules/route-engine/types";
import type { WeatherSegment } from "@/modules/trip-intelligence/types";
import type { TripPlanResponse } from "@/types/trip-plan";
import type { MapFocusTarget } from "./app-shell-types";
import {
  BADGE_TONES,
  formatFiniteMetric,
  getTrimmedNonEmptyLines,
  getUniqueHazards,
  getValidDistanceKm,
  MetadataField,
  ROAD_EVENT_BADGE_STYLES,
  StatusBadge,
  WeatherMetricTile,
  type RoadEventCategory,
} from "./RouteTimelineCards";
import {
  formatFuelAddress,
  getConciseDescriptionLines,
  getDistinctBrand,
  NAV_LINK_CLASS,
} from "./StopCardList";

export type ResolvedMapSelection =
  | {
      readonly kind: "fuel_stop";
      readonly id: string;
      readonly stop: FuelStop;
      readonly routeMode: RouteContext["mode"];
      readonly isDemoPrices: boolean;
    }
  | {
      readonly kind: "ev_stop";
      readonly id: string;
      readonly stop: EvStop;
      readonly routeMode: RouteContext["mode"];
    }
  | {
      readonly kind: RoadEventCategory;
      readonly id: string;
      readonly item: AutobahnItem;
    }
  | {
      readonly kind: "weather_segment";
      readonly id: string;
      readonly segment: WeatherSegment;
    };

export function resolveMapSelection(
  plan: TripPlanResponse | null,
  focusedItem: MapFocusTarget | null,
): ResolvedMapSelection | null {
  if (plan === null || focusedItem === null) {
    return null;
  }

  switch (focusedItem.kind) {
    case "fuel_stop": {
      if (plan.stops.vehicleType === "ev") {
        return null;
      }
      const stop = plan.stops.fuelStops.find((entry) => entry.id === focusedItem.id);
      if (!stop) {
        return null;
      }
      return {
        kind: "fuel_stop",
        id: stop.id,
        stop,
        routeMode: plan.route.mode,
        isDemoPrices: plan.stops.isDemoPrices,
      };
    }
    case "ev_stop": {
      if (plan.stops.vehicleType !== "ev") {
        return null;
      }
      const stop = plan.stops.evStops.find((entry) => entry.id === focusedItem.id);
      if (!stop) {
        return null;
      }
      return {
        kind: "ev_stop",
        id: stop.id,
        stop,
        routeMode: plan.route.mode,
      };
    }
    case "closure": {
      const item = plan.autobahn.closures.find((entry) => entry.id === focusedItem.id);
      return item ? { kind: "closure", id: item.id, item } : null;
    }
    case "warning": {
      const item = plan.autobahn.warnings.find((entry) => entry.id === focusedItem.id);
      return item ? { kind: "warning", id: item.id, item } : null;
    }
    case "roadwork": {
      const item = plan.autobahn.roadworks.find((entry) => entry.id === focusedItem.id);
      return item ? { kind: "roadwork", id: item.id, item } : null;
    }
    case "weather_segment": {
      const segment = plan.intelligence.weatherAlongRoute.find(
        (entry) => String(entry.waypointIndex) === focusedItem.id,
      );
      return segment
        ? { kind: "weather_segment", id: String(segment.waypointIndex), segment }
        : null;
    }
  }
}

function getAccessibleSelectionTitle(
  selection: ResolvedMapSelection,
  locale: I18nContextValue["locale"],
  format: I18nContextValue["format"],
  t: I18nContextValue["t"],
): string {
  switch (selection.kind) {
    case "fuel_stop":
      return selection.stop.name;
    case "ev_stop":
      return selection.stop.title;
    case "closure":
    case "warning":
    case "roadwork":
      return selection.item.title;
    case "weather_segment": {
      const eta = format.etaTime(selection.segment.etaIso);
      const condition = translateWeatherCondition(locale, selection.segment.condition);
      return `${t("weather.etaLabel")} ${eta} — ${condition}`;
    }
  }
}

function StopNavigationActions({
  stopName,
  point,
}: {
  readonly stopName: string;
  readonly point: GeoPoint;
}) {
  const { t } = useI18n();
  const googleMapsUrl = buildGoogleMapsDirectionsUrl(point);
  const appleMapsUrl = buildAppleMapsDirectionsUrl(point);

  if (googleMapsUrl === null && appleMapsUrl === null) {
    return null;
  }

  const googleProvider = t("stops.googleMaps");
  const appleProvider = t("stops.appleMaps");

  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-surface-pressed pt-3">
      {googleMapsUrl !== null ? (
        <a
          href={googleMapsUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={t("stops.navigateWithProvider", {
            name: stopName,
            provider: googleProvider,
          })}
          className={NAV_LINK_CLASS}
        >
          {googleProvider}
        </a>
      ) : null}

      {appleMapsUrl !== null ? (
        <a
          href={appleMapsUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={t("stops.navigateWithProvider", {
            name: stopName,
            provider: appleProvider,
          })}
          className={NAV_LINK_CLASS}
        >
          {appleProvider}
        </a>
      ) : null}
    </div>
  );
}

function FuelStopPopupBody({
  stop,
  routeMode,
  isDemoPrices,
}: {
  readonly stop: FuelStop;
  readonly routeMode: RouteContext["mode"];
  readonly isDemoPrices: boolean;
}) {
  const { format, t } = useI18n();
  const distinctBrand = getDistinctBrand(stop.name, stop.brand);
  const address = formatFuelAddress(stop);
  const savingsCents =
    typeof stop.savingsVsRouteAvgCents === "number" &&
    Number.isFinite(stop.savingsVsRouteAvgCents) &&
    Math.round(stop.savingsVsRouteAvgCents * 10) > 0
      ? stop.savingsVsRouteAvgCents
      : null;

  const showOffRoute =
    Number.isFinite(stop.distanceFromRouteKm) &&
    (routeMode === "trip" ? stop.distanceFromRouteKm >= 0 : stop.distanceFromRouteKm > 0);
  const showProgress =
    routeMode === "trip" && Number.isFinite(stop.routeProgressKm) && stop.routeProgressKm > 0;

  return (
    <>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="break-words text-sm font-bold leading-5 text-ink">{stop.name}</h3>
          {distinctBrand !== null ? (
            <p
              data-popup-brand="true"
              className="mt-0.5 break-words text-xs font-medium text-ink-body"
            >
              {distinctBrand}
            </p>
          ) : null}
          {address.length > 0 ? (
            <p className="mt-1 break-words text-xs leading-4 text-ink-body">{address}</p>
          ) : null}
        </div>

        <div className="flex shrink-0 flex-col items-end text-right">
          <p className="font-display tabular-nums text-lg font-bold leading-6 text-ink">
            {format.fuelPrice(stop.priceEur)}
          </p>
          {savingsCents !== null ? (
            <span
              data-popup-savings="true"
              className="tabular-nums mt-1 inline-flex items-center rounded-pill bg-status-go-bg px-2.5 py-0.5 text-xs font-medium text-status-go-text"
            >
              {t("stops.savingsBadge", {
                savings: format.savingsCents(savingsCents),
              })}
            </span>
          ) : null}
        </div>
      </div>

      <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
        <span
          className={`inline-flex items-center rounded-pill border border-surface-pressed px-2.5 py-0.5 text-xs font-medium ${
            stop.isOpen ? "bg-surface-soft text-ink" : "bg-surface-subtle text-ink-body"
          }`}
        >
          {stop.isOpen ? t("stops.openBadge") : t("stops.closedBadge")}
        </span>
        {showOffRoute ? (
          <span className="tabular-nums text-xs text-ink-body">
            {t("stops.offRouteDistance", {
              distance: format.distanceKm(stop.distanceFromRouteKm),
            })}
          </span>
        ) : null}
        {showProgress ? (
          <span className="tabular-nums text-xs text-ink-body">
            {t("stops.routeProgress", {
              distance: format.distanceKm(stop.routeProgressKm),
            })}
          </span>
        ) : null}
      </div>

      {isDemoPrices ? (
        <div
          data-popup-demo-prices="true"
          className="mt-2.5 flex flex-wrap items-center gap-2 rounded-input border border-surface-pressed bg-surface-subtle px-2.5 py-1.5"
        >
          <span className="inline-flex items-center rounded-pill border border-surface-pressed bg-surface-soft px-2 py-0.5 text-[11px] font-medium text-ink">
            {t("demoPrices.badge")}
          </span>
          <span className="text-xs text-ink-body">{t("demoPrices.title")}</span>
        </div>
      ) : null}

      <StopNavigationActions stopName={stop.name} point={stop.point} />
    </>
  );
}

function EvStopPopupBody({
  stop,
  routeMode,
}: {
  readonly stop: EvStop;
  readonly routeMode: RouteContext["mode"];
}) {
  const { format, t } = useI18n();
  const roadId = stop.roadId.trim();
  const subtitle = stop.subtitle?.trim() ?? "";
  const descriptionLines = getConciseDescriptionLines(stop.description);
  const maxPowerKw =
    typeof stop.maxPowerKw === "number" && Number.isFinite(stop.maxPowerKw) && stop.maxPowerKw > 0
      ? stop.maxPowerKw
      : null;
  const showOffRoute =
    Number.isFinite(stop.distanceFromRouteKm) &&
    (routeMode === "trip" ? stop.distanceFromRouteKm >= 0 : stop.distanceFromRouteKm > 0);
  const showProgress =
    routeMode === "trip" && Number.isFinite(stop.routeProgressKm) && stop.routeProgressKm > 0;

  return (
    <>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          {roadId.length > 0 ? (
            <span
              data-ev-road-badge={roadId}
              className="tabular-nums mb-1.5 inline-flex items-center rounded-pill border border-surface-pressed bg-surface-soft px-2.5 py-0.5 text-xs font-medium text-ink"
            >
              {roadId}
            </span>
          ) : null}
          <h3 className="break-words text-sm font-bold leading-5 text-ink">{stop.title}</h3>
          {subtitle.length > 0 ? (
            <p className="mt-0.5 break-words text-xs font-medium text-ink-body">{subtitle}</p>
          ) : null}
        </div>

        {maxPowerKw !== null ? (
          <div className="flex shrink-0 flex-col items-end text-right">
            <span className="text-[11px] leading-4 text-ink-body">{t("stops.maxPowerLabel")}</span>
            <p className="font-display tabular-nums text-base font-bold leading-5 text-ink">
              {format.powerKw(maxPowerKw)}
            </p>
          </div>
        ) : null}
      </div>

      {descriptionLines.length > 0 ? (
        <ul
          data-popup-ev-description="true"
          className="mt-2 space-y-1 text-xs leading-4 text-ink-body"
        >
          {descriptionLines.map((line, index) => (
            <li key={`${stop.id}-popup-desc-${index}`} className="break-words">
              {line}
            </li>
          ))}
        </ul>
      ) : null}

      {showOffRoute || showProgress ? (
        <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
          {showOffRoute ? (
            <span className="tabular-nums text-xs text-ink-body">
              {t("stops.offRouteDistance", {
                distance: format.distanceKm(stop.distanceFromRouteKm),
              })}
            </span>
          ) : null}
          {showProgress ? (
            <span className="tabular-nums text-xs text-ink-body">
              {t("stops.routeProgress", {
                distance: format.distanceKm(stop.routeProgressKm),
              })}
            </span>
          ) : null}
        </div>
      ) : null}

      <StopNavigationActions stopName={stop.title} point={stop.point} />
    </>
  );
}

function RoadEventPopupBody({
  item,
  categoryKind,
}: {
  readonly item: AutobahnItem;
  readonly categoryKind: RoadEventCategory;
}) {
  const { format, t } = useI18n();
  const badgeLabel =
    categoryKind === "closure"
      ? t("timeline.closureBadge")
      : categoryKind === "warning"
        ? t("timeline.warningBadge")
        : t("timeline.roadworkBadge");

  const roadId = item.roadId.trim();
  const subtitle = item.subtitle?.trim() ?? "";
  const extent = item.extent?.trim() ?? "";
  const formattedStart = format.dateTime(item.startTimestamp);
  const distanceKm = getValidDistanceKm(item.distanceToRouteKm);
  const descriptionLines = getTrimmedNonEmptyLines(item.description);

  return (
    <>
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

      <h3 className="mt-2 break-words text-sm font-bold leading-5 text-ink">{item.title}</h3>
      {subtitle.length > 0 ? (
        <p className="mt-0.5 break-words text-xs font-medium text-ink-body">{subtitle}</p>
      ) : null}

      {extent.length > 0 || formattedStart !== null || distanceKm !== null ? (
        <div className="mt-2.5 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-body">
          {extent.length > 0 ? (
            <MetadataField label={t("timeline.extentLabel")} value={extent} />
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
        <ul className="mt-2.5 space-y-1 text-xs leading-4 text-ink-body">
          {descriptionLines.map((line, index) => (
            <li key={`${item.id}-popup-desc-${index}`} className="break-words">
              {line}
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}

function WeatherSegmentPopupBody({ segment }: { readonly segment: WeatherSegment }) {
  const { locale, format, t } = useI18n();
  const formattedEta = format.etaTime(segment.etaIso);
  const conditionLabel = translateWeatherCondition(locale, segment.condition);
  const hazards = getUniqueHazards(segment.hazards);

  return (
    <>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="tabular-nums inline-flex items-center rounded-pill border border-surface-pressed bg-surface-soft px-2.5 py-0.5 text-xs font-medium text-ink">
          {t("weather.etaLabel")} {formattedEta}
        </span>
        <h3 className="min-w-0 max-w-full break-words [overflow-wrap:anywhere] text-sm font-bold text-ink">
          {conditionLabel}
        </h3>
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

export interface MapSelectionPopupProps {
  readonly selection: ResolvedMapSelection | null;
  readonly onClose: () => void;
}

export const MapSelectionPopup = memo(function MapSelectionPopup({
  selection,
  onClose,
}: MapSelectionPopupProps) {
  const { locale, format, t } = useI18n();

  useEffect(() => {
    if (selection === null) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey) {
        return;
      }
      if (event.key === "Escape" && !event.defaultPrevented) {
        onClose();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [selection, onClose]);

  if (selection === null) {
    return null;
  }

  const accessibleTitle = getAccessibleSelectionTitle(selection, locale, format, t);

  return (
    <div className="pointer-events-none absolute inset-x-3 bottom-[124px] z-20 flex justify-center sm:inset-x-4 lg:bottom-4 lg:justify-start">
      <div
        role="dialog"
        aria-modal="false"
        aria-label={t("map.popupLabel", { title: accessibleTitle })}
        data-map-popup={selection.kind}
        data-map-popup-id={selection.id}
        className="pointer-events-auto relative max-h-[calc(100dvh-16rem)] w-full max-w-md min-w-0 overflow-y-auto rounded-card border border-surface-pressed bg-canvas p-4 shadow-card lg:max-h-[calc(100%-6rem)]"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            {selection.kind === "fuel_stop" ? (
              <FuelStopPopupBody
                stop={selection.stop}
                routeMode={selection.routeMode}
                isDemoPrices={selection.isDemoPrices}
              />
            ) : selection.kind === "ev_stop" ? (
              <EvStopPopupBody stop={selection.stop} routeMode={selection.routeMode} />
            ) : selection.kind === "weather_segment" ? (
              <WeatherSegmentPopupBody segment={selection.segment} />
            ) : (
              <RoadEventPopupBody item={selection.item} categoryKind={selection.kind} />
            )}
          </div>

          <button
            type="button"
            aria-label={t("map.popupClose")}
            onClick={onClose}
            className="-mr-1 -mt-1 inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-pill text-ink-body transition-colors hover:bg-surface-soft hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-uber-black"
          >
            <svg
              aria-hidden="true"
              width="16"
              height="16"
              viewBox="0 0 16 16"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <path
                d="M4 4L12 12M12 4L4 12"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>
      </div>
    </div>
  );
});
