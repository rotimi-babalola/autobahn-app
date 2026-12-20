"use client";

import { memo } from "react";
import { useI18n } from "@/i18n/provider";
import type { GeoPoint } from "@/lib/geo";
import { buildAppleMapsDirectionsUrl, buildGoogleMapsDirectionsUrl } from "@/lib/navigation-links";
import type { EvStop, FuelEvStopsResult, FuelStop } from "@/modules/fuel-ev-stops/types";
import type { RouteContext } from "@/modules/route-engine/types";
import type { MapFocusTarget } from "./app-shell-types";
import { DemoPriceBadge } from "./DemoPriceBadge";

export interface StopCardListProps {
  readonly stops: FuelEvStopsResult;
  readonly routeMode: RouteContext["mode"];
  readonly focusedItem: MapFocusTarget | null;
  readonly onFocusItem: (target: MapFocusTarget | null) => void;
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

function getPositiveSavingsCents(savings: number | undefined): number | null {
  if (typeof savings === "number" && Number.isFinite(savings) && Math.round(savings * 10) > 0) {
    return savings;
  }
  return null;
}

function getPositivePowerKw(maxPowerKw: number | undefined): number | null {
  if (typeof maxPowerKw === "number" && Number.isFinite(maxPowerKw) && maxPowerKw > 0) {
    return maxPowerKw;
  }
  return null;
}

function getNonEmptyLines(lines: readonly string[]): string[] {
  const result: string[] = [];
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (line.length > 0) {
      result.push(line);
    }
  }
  return result;
}

function shouldShowOffRouteDistance(
  routeMode: RouteContext["mode"],
  distanceFromRouteKm: number,
): boolean {
  return Number.isFinite(distanceFromRouteKm) && (routeMode === "trip" || distanceFromRouteKm > 0);
}

function shouldShowRouteProgress(
  routeMode: RouteContext["mode"],
  routeProgressKm: number,
): boolean {
  return routeMode === "trip" && Number.isFinite(routeProgressKm) && routeProgressKm > 0;
}

function isStopFocused(
  focusedItem: MapFocusTarget | null,
  kind: "fuel_stop" | "ev_stop",
  id: string,
): boolean {
  return focusedItem !== null && focusedItem.kind === kind && focusedItem.id === id;
}

function StopCardActions({
  stopName,
  point,
  isFocused,
  onFocus,
}: {
  readonly stopName: string;
  readonly point: GeoPoint;
  readonly isFocused: boolean;
  readonly onFocus: () => void;
}) {
  const { t } = useI18n();
  const googleProvider = t("stops.googleMaps");
  const appleProvider = t("stops.appleMaps");

  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-surface-pressed pt-3">
      <button
        type="button"
        aria-pressed={isFocused}
        aria-label={t("stops.focusStopLabel", { name: stopName })}
        onClick={onFocus}
        className={`inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-pill px-3.5 py-2 text-xs font-medium transition-colors ${
          isFocused
            ? "bg-uber-black text-canvas"
            : "bg-surface-soft text-ink hover:bg-surface-pressed"
        }`}
      >
        {t("stops.focusOnMap")}
      </button>

      <a
        href={buildGoogleMapsDirectionsUrl(point)}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={t("stops.navigateWithProvider", {
          name: stopName,
          provider: googleProvider,
        })}
        className="inline-flex min-h-[44px] items-center justify-center rounded-pill border border-surface-pressed bg-canvas px-3.5 py-2 text-xs font-medium text-ink transition-colors hover:bg-surface-soft"
      >
        {googleProvider}
      </a>

      <a
        href={buildAppleMapsDirectionsUrl(point)}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={t("stops.navigateWithProvider", {
          name: stopName,
          provider: appleProvider,
        })}
        className="inline-flex min-h-[44px] items-center justify-center rounded-pill border border-surface-pressed bg-canvas px-3.5 py-2 text-xs font-medium text-ink transition-colors hover:bg-surface-soft"
      >
        {appleProvider}
      </a>
    </div>
  );
}

function FuelStopCard({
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
  const { format, t } = useI18n();
  const distinctBrand = getDistinctBrand(stop.name, stop.brand);
  const address = formatFuelAddress(stop);
  const savingsCents = getPositiveSavingsCents(stop.savingsVsRouteAvgCents);
  const showOffRoute = shouldShowOffRouteDistance(routeMode, stop.distanceFromRouteKm);
  const showProgress = shouldShowRouteProgress(routeMode, stop.routeProgressKm);

  return (
    <article
      data-stop-card="fuel_stop"
      data-stop-id={stop.id}
      data-focused={isFocused ? "true" : "false"}
      className={`min-w-0 rounded-card border bg-canvas p-4 transition-colors ${
        isFocused ? "border-ink ring-1 ring-ink" : "border-surface-pressed"
      }`}
    >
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

      <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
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

      <StopCardActions
        stopName={stop.name}
        point={stop.point}
        isFocused={isFocused}
        onFocus={() =>
          onFocusItem({
            kind: "fuel_stop",
            id: stop.id,
            point: stop.point,
          })
        }
      />
    </article>
  );
}

function EvStopCard({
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
  const { format, t } = useI18n();
  const roadId = stop.roadId.trim();
  const subtitle = stop.subtitle?.trim() ?? "";
  const descriptionLines = getNonEmptyLines(stop.description);
  const maxPowerKw = getPositivePowerKw(stop.maxPowerKw);
  const showOffRoute = shouldShowOffRouteDistance(routeMode, stop.distanceFromRouteKm);
  const showProgress = shouldShowRouteProgress(routeMode, stop.routeProgressKm);

  return (
    <article
      data-stop-card="ev_stop"
      data-stop-id={stop.id}
      data-focused={isFocused ? "true" : "false"}
      className={`min-w-0 rounded-card border bg-canvas p-4 transition-colors ${
        isFocused ? "border-ink ring-1 ring-ink" : "border-surface-pressed"
      }`}
    >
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
        <ul className="mt-2 space-y-1 text-xs leading-4 text-ink-body">
          {descriptionLines.map((line, index) => (
            <li key={`${stop.id}-desc-${index}`} className="break-words">
              {line}
            </li>
          ))}
        </ul>
      ) : null}

      {showOffRoute || showProgress ? (
        <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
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

      <StopCardActions
        stopName={stop.title}
        point={stop.point}
        isFocused={isFocused}
        onFocus={() =>
          onFocusItem({
            kind: "ev_stop",
            id: stop.id,
            point: stop.point,
          })
        }
      />
    </article>
  );
}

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

      {isEvMode ? (
        stops.evStops.length === 0 ? (
          <p className="rounded-card border border-surface-pressed bg-surface-subtle p-4 text-sm leading-5 text-ink-body">
            {t("stops.emptyEv")}
          </p>
        ) : (
          <ul className="flex min-w-0 flex-col gap-3">
            {stops.evStops.map((stop) => (
              <li key={stop.id} className="min-w-0">
                <EvStopCard
                  stop={stop}
                  routeMode={routeMode}
                  isFocused={isStopFocused(focusedItem, "ev_stop", stop.id)}
                  onFocusItem={onFocusItem}
                />
              </li>
            ))}
          </ul>
        )
      ) : (
        <>
          <DemoPriceBadge isDemoPrices={stops.isDemoPrices} />
          {stops.fuelStops.length === 0 ? (
            <p className="rounded-card border border-surface-pressed bg-surface-subtle p-4 text-sm leading-5 text-ink-body">
              {t("stops.emptyFuel")}
            </p>
          ) : (
            <ul className="flex min-w-0 flex-col gap-3">
              {stops.fuelStops.map((stop) => (
                <li key={stop.id} className="min-w-0">
                  <FuelStopCard
                    stop={stop}
                    routeMode={routeMode}
                    isFocused={isStopFocused(focusedItem, "fuel_stop", stop.id)}
                    onFocusItem={onFocusItem}
                  />
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
});
