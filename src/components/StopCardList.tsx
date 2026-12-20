"use client";

import { memo, type ReactNode } from "react";
import { useI18n } from "@/i18n/provider";
import type { GeoPoint } from "@/lib/geo";
import { buildAppleMapsDirectionsUrl, buildGoogleMapsDirectionsUrl } from "@/lib/navigation-links";
import type { EvStop, FuelEvStopsResult, FuelStop } from "@/modules/fuel-ev-stops/types";
import type { RouteContext } from "@/modules/route-engine/types";
import type { MapFocusTarget } from "./app-shell-types";
import { DemoPriceBadge } from "./DemoPriceBadge";

export const MAX_EV_DESCRIPTION_LINES = 3;

const NAV_LINK_CLASS =
  "inline-flex min-h-[44px] items-center justify-center rounded-pill border border-surface-pressed bg-canvas px-3.5 py-2 text-xs font-medium text-ink transition-colors hover:bg-surface-soft";

export interface StopCardListProps {
  readonly stops: FuelEvStopsResult;
  readonly routeMode: RouteContext["mode"];
  readonly focusedItem: MapFocusTarget | null;
  readonly onFocusItem: (target: MapFocusTarget | null) => void;
}

type StopKind = "fuel_stop" | "ev_stop";

interface StopCardFrameProps {
  readonly kind: StopKind;
  readonly id: string;
  readonly stopName: string;
  readonly point: GeoPoint;
  readonly isFocused: boolean;
  readonly onFocusItem: (target: MapFocusTarget | null) => void;
  readonly children: ReactNode;
}

function getDistinctBrand(name: string, brand: string): string | null {
  const trimmedBrand = brand.trim();
  if (trimmedBrand.length === 0) {
    return null;
  }
  if (trimmedBrand.toLowerCase() === name.trim().toLowerCase()) {
    return null;
  }
  return trimmedBrand;
}

function formatFuelAddress(stop: Pick<FuelStop, "street" | "postCode" | "place">): string {
  const street = stop.street.trim();
  const cityLine = [stop.postCode.trim(), stop.place.trim()].filter(Boolean).join(" ");
  return [street, cityLine].filter(Boolean).join(", ");
}

function getConciseDescriptionLines(lines: readonly string[]): string[] {
  const result: string[] = [];
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (line.length > 0) {
      result.push(line);
      if (result.length >= MAX_EV_DESCRIPTION_LINES) {
        break;
      }
    }
  }
  return result;
}

function StopRouteMetaRow({
  routeMode,
  distanceFromRouteKm,
  routeProgressKm,
  leadingMeta,
}: {
  readonly routeMode: RouteContext["mode"];
  readonly distanceFromRouteKm: number;
  readonly routeProgressKm: number;
  readonly leadingMeta?: ReactNode;
}) {
  const { format, t } = useI18n();
  const showOffRoute =
    Number.isFinite(distanceFromRouteKm) &&
    (routeMode === "trip" ? distanceFromRouteKm >= 0 : distanceFromRouteKm > 0);
  const showProgress =
    routeMode === "trip" && Number.isFinite(routeProgressKm) && routeProgressKm > 0;

  if (leadingMeta === undefined && !showOffRoute && !showProgress) {
    return null;
  }

  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
      {leadingMeta}
      {showOffRoute ? (
        <span className="tabular-nums text-xs text-ink-body">
          {t("stops.offRouteDistance", {
            distance: format.distanceKm(distanceFromRouteKm),
          })}
        </span>
      ) : null}
      {showProgress ? (
        <span className="tabular-nums text-xs text-ink-body">
          {t("stops.routeProgress", {
            distance: format.distanceKm(routeProgressKm),
          })}
        </span>
      ) : null}
    </div>
  );
}

export function StopNavigationLinks({
  stopName,
  point,
  asSection = false,
}: {
  readonly stopName: string;
  readonly point: GeoPoint;
  readonly asSection?: boolean;
}) {
  const { t } = useI18n();
  const googleMapsUrl = buildGoogleMapsDirectionsUrl(point);
  const appleMapsUrl = buildAppleMapsDirectionsUrl(point);

  if (googleMapsUrl === null && appleMapsUrl === null) {
    return null;
  }

  const googleProvider = t("stops.googleMaps");
  const appleProvider = t("stops.appleMaps");

  const links = (
    <>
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
    </>
  );

  if (!asSection) {
    return links;
  }

  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-surface-pressed pt-3">
      {links}
    </div>
  );
}

export function FuelStopDetails({
  stop,
  routeMode,
  isDemoPrices = false,
}: {
  readonly stop: FuelStop;
  readonly routeMode: RouteContext["mode"];
  readonly isDemoPrices?: boolean;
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

  return (
    <>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="break-words text-sm font-bold leading-5 text-ink">{stop.name}</h3>
          {distinctBrand !== null ? (
            <p
              data-stop-brand="true"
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
              data-savings-badge="true"
              className="tabular-nums mt-1 inline-flex items-center rounded-pill bg-status-go-bg px-2.5 py-0.5 text-xs font-medium text-status-go-text"
            >
              {t("stops.savingsBadge", {
                savings: format.savingsCents(savingsCents),
              })}
            </span>
          ) : null}
        </div>
      </div>

      <StopRouteMetaRow
        routeMode={routeMode}
        distanceFromRouteKm={stop.distanceFromRouteKm}
        routeProgressKm={stop.routeProgressKm}
        leadingMeta={
          <span
            className={`inline-flex items-center rounded-pill border border-surface-pressed px-2.5 py-0.5 text-xs font-medium ${
              stop.isOpen ? "bg-surface-soft text-ink" : "bg-surface-subtle text-ink-body"
            }`}
          >
            {stop.isOpen ? t("stops.openBadge") : t("stops.closedBadge")}
          </span>
        }
      />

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
    </>
  );
}

export function EvStopDetails({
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
        <ul data-ev-description="true" className="mt-2 space-y-1 text-xs leading-4 text-ink-body">
          {descriptionLines.map((line, index) => (
            <li key={`${stop.id}-desc-${index}`} className="break-words">
              {line}
            </li>
          ))}
        </ul>
      ) : null}

      <StopRouteMetaRow
        routeMode={routeMode}
        distanceFromRouteKm={stop.distanceFromRouteKm}
        routeProgressKm={stop.routeProgressKm}
      />
    </>
  );
}

function StopCardFrame({
  kind,
  id,
  stopName,
  point,
  isFocused,
  onFocusItem,
  children,
}: StopCardFrameProps) {
  const { t } = useI18n();

  return (
    <article
      data-stop-card={kind}
      data-stop-id={id}
      data-focused={isFocused ? "true" : "false"}
      className={`min-w-0 rounded-card border bg-canvas p-4 transition-colors ${
        isFocused ? "border-ink ring-1 ring-ink" : "border-surface-pressed"
      }`}
    >
      {children}

      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-surface-pressed pt-3">
        <button
          type="button"
          aria-pressed={isFocused}
          aria-label={t("stops.focusStopLabel", { name: stopName })}
          onClick={() => onFocusItem({ kind, id, point })}
          className={`inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-pill px-3.5 py-2 text-xs font-medium transition-colors ${
            isFocused
              ? "bg-uber-black text-canvas"
              : "bg-surface-soft text-ink hover:bg-surface-pressed"
          }`}
        >
          {t("stops.focusOnMap")}
        </button>

        <StopNavigationLinks stopName={stopName} point={point} />
      </div>
    </article>
  );
}

const FuelStopCard = memo(function FuelStopCard({
  stop,
  routeMode,
  isFocused,
  onFocusItem,
}: {
  readonly stop: FuelStop;
  readonly routeMode: RouteContext["mode"];
  readonly isFocused: boolean;
  readonly onFocusItem: (target: MapFocusTarget | null) => void;
}) {
  return (
    <StopCardFrame
      kind="fuel_stop"
      id={stop.id}
      stopName={stop.name}
      point={stop.point}
      isFocused={isFocused}
      onFocusItem={onFocusItem}
    >
      <FuelStopDetails stop={stop} routeMode={routeMode} />
    </StopCardFrame>
  );
});

const EvStopCard = memo(function EvStopCard({
  stop,
  routeMode,
  isFocused,
  onFocusItem,
}: {
  readonly stop: EvStop;
  readonly routeMode: RouteContext["mode"];
  readonly isFocused: boolean;
  readonly onFocusItem: (target: MapFocusTarget | null) => void;
}) {
  return (
    <StopCardFrame
      kind="ev_stop"
      id={stop.id}
      stopName={stop.title}
      point={stop.point}
      isFocused={isFocused}
      onFocusItem={onFocusItem}
    >
      <EvStopDetails stop={stop} routeMode={routeMode} />
    </StopCardFrame>
  );
});

export const StopCardList = memo(function StopCardList({
  stops,
  routeMode,
  focusedItem,
  onFocusItem,
}: StopCardListProps) {
  const { dictionary, format, t } = useI18n();
  const isEvMode = stops.vehicleType === "ev";
  const heading = isEvMode ? t("stops.evHeading") : t("stops.fuelHeading");
  const routeAveragePriceEur =
    !isEvMode &&
    typeof stops.routeAveragePriceEur === "number" &&
    Number.isFinite(stops.routeAveragePriceEur)
      ? stops.routeAveragePriceEur
      : null;

  const stopItems = isEvMode
    ? stops.evStops.map((stop) => (
        <li key={stop.id} className="min-w-0">
          <EvStopCard
            stop={stop}
            routeMode={routeMode}
            isFocused={focusedItem?.kind === "ev_stop" && focusedItem.id === stop.id}
            onFocusItem={onFocusItem}
          />
        </li>
      ))
    : stops.fuelStops.map((stop) => (
        <li key={stop.id} className="min-w-0">
          <FuelStopCard
            stop={stop}
            routeMode={routeMode}
            isFocused={focusedItem?.kind === "fuel_stop" && focusedItem.id === stop.id}
            onFocusItem={onFocusItem}
          />
        </li>
      ));

  return (
    <section aria-label={heading} className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-base font-bold text-ink">{heading}</h2>
        {!isEvMode ? (
          <div className="flex flex-wrap items-center gap-2">
            {routeAveragePriceEur !== null ? (
              <span className="tabular-nums text-xs text-ink-body">
                {t("stops.routeAverageValue", {
                  price: format.fuelPrice(routeAveragePriceEur),
                })}
              </span>
            ) : null}
            <span className="inline-flex items-center rounded-pill border border-surface-pressed bg-surface-soft px-2.5 py-0.5 text-xs font-medium text-ink">
              {dictionary.fuelTypes[stops.vehicleType]}
            </span>
          </div>
        ) : null}
      </div>

      {!isEvMode ? <DemoPriceBadge isDemoPrices={stops.isDemoPrices} /> : null}

      {stopItems.length === 0 ? (
        <p className="rounded-card border border-surface-pressed bg-surface-subtle p-4 text-sm leading-5 text-ink-body">
          {isEvMode ? t("stops.emptyEv") : t("stops.emptyFuel")}
        </p>
      ) : (
        <ul className="flex min-w-0 flex-col gap-3">{stopItems}</ul>
      )}
    </section>
  );
});
