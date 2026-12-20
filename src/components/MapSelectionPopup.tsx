"use client";

import { memo, useEffect } from "react";
import { translateWeatherCondition } from "@/i18n";
import { useI18n, type I18nContextValue } from "@/i18n/provider";
import type { GeoPoint } from "@/lib/geo";
import type { AutobahnItem } from "@/modules/autobahn-feed/types";
import type { EvStop, FuelStop } from "@/modules/fuel-ev-stops/types";
import type { RouteContext } from "@/modules/route-engine/types";
import type { WeatherSegment } from "@/modules/trip-intelligence/types";
import type { TripPlanResponse } from "@/types/trip-plan";
import type { MapFocusTarget } from "./app-shell-types";
import {
  RoadEventDetails,
  WeatherSegmentDetails,
  type RoadEventCategory,
} from "./RouteTimelineCards";
import { EvStopDetails, FuelStopDetails, StopNavigationLinks } from "./StopCardList";

export type ResolvedMapSelection =
  | {
      readonly kind: "fuel_stop";
      readonly id: string;
      readonly point: GeoPoint;
      readonly stop: FuelStop;
      readonly routeMode: RouteContext["mode"];
      readonly isDemoPrices: boolean;
    }
  | {
      readonly kind: "ev_stop";
      readonly id: string;
      readonly point: GeoPoint;
      readonly stop: EvStop;
      readonly routeMode: RouteContext["mode"];
    }
  | {
      readonly kind: RoadEventCategory;
      readonly id: string;
      readonly point: GeoPoint;
      readonly item: AutobahnItem;
    }
  | {
      readonly kind: "weather_segment";
      readonly id: string;
      readonly point: GeoPoint;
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
        point: stop.point,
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
        point: stop.point,
        stop,
        routeMode: plan.route.mode,
      };
    }
    case "closure": {
      const item = plan.autobahn.closures.find((entry) => entry.id === focusedItem.id);
      return item ? { kind: "closure", id: item.id, point: item.point, item } : null;
    }
    case "warning": {
      const item = plan.autobahn.warnings.find((entry) => entry.id === focusedItem.id);
      return item ? { kind: "warning", id: item.id, point: item.point, item } : null;
    }
    case "roadwork": {
      const item = plan.autobahn.roadworks.find((entry) => entry.id === focusedItem.id);
      return item ? { kind: "roadwork", id: item.id, point: item.point, item } : null;
    }
    case "weather_segment": {
      const segment = plan.intelligence.weatherAlongRoute.find(
        (entry) => String(entry.waypointIndex) === focusedItem.id,
      );
      return segment
        ? {
            kind: "weather_segment",
            id: String(segment.waypointIndex),
            point: segment.point,
            segment,
          }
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

export interface MapSelectionPopupProps {
  readonly selection: ResolvedMapSelection | null;
  readonly onClose: () => void;
}

export const MapSelectionPopup = memo(function MapSelectionPopup({
  selection,
  onClose,
}: MapSelectionPopupProps) {
  const { locale, format, t } = useI18n();
  const isOpen = selection !== null;

  useEffect(() => {
    if (!isOpen) {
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
  }, [isOpen, onClose]);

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
              <>
                <FuelStopDetails stop={selection.stop} routeMode={selection.routeMode} />
                {selection.isDemoPrices ? (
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
                <StopNavigationLinks
                  stopName={selection.stop.name}
                  point={selection.stop.point}
                  asSection
                />
              </>
            ) : selection.kind === "ev_stop" ? (
              <>
                <EvStopDetails stop={selection.stop} routeMode={selection.routeMode} />
                <StopNavigationLinks
                  stopName={selection.stop.title}
                  point={selection.stop.point}
                  asSection
                />
              </>
            ) : selection.kind === "weather_segment" ? (
              <WeatherSegmentDetails
                segment={selection.segment}
                headingAs="h3"
                headerLayout="start"
              />
            ) : (
              <RoadEventDetails item={selection.item} categoryKind={selection.kind} />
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
