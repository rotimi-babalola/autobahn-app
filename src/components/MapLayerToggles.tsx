"use client";

import { memo } from "react";
import { useI18n } from "@/i18n/provider";
import type { MapLayerKey } from "@/lib/domain";
import { MAP_LAYER_KEYS, type MapLayerCounts, type MapLayerVisibility } from "./map-markers";

export interface MapLayerTogglesProps {
  readonly visibility: MapLayerVisibility;
  readonly counts: MapLayerCounts;
  readonly onToggleLayer: (layer: MapLayerKey) => void;
}

const LAYER_LABEL_KEYS = {
  closures: "map.layers.closures",
  warnings: "map.layers.warnings",
  roadworks: "map.layers.roadworks",
  stops: "map.layers.stops",
  weather: "map.layers.weather",
} as const satisfies Record<MapLayerKey, `map.layers.${MapLayerKey}`>;

function getLayerDotClassName(layer: MapLayerKey, isVisible: boolean): string {
  switch (layer) {
    case "closures":
      return "bg-status-closure";
    case "warnings":
      return "bg-status-warning";
    case "roadworks":
      return isVisible ? "bg-status-roadwork" : "bg-status-roadwork-text";
    case "stops":
      return "bg-status-go";
    case "weather":
      return isVisible ? "border border-canvas/70 bg-canvas" : "border border-ink bg-canvas";
  }
}

export const MapLayerToggles = memo(function MapLayerToggles({
  visibility,
  counts,
  onToggleLayer,
}: MapLayerTogglesProps) {
  const { format, t } = useI18n();

  return (
    <div
      role="group"
      aria-label={t("map.layersLabel")}
      className="pointer-events-auto flex max-w-full scroll-px-2 items-center gap-2 overflow-x-auto px-2 py-2 sm:flex-wrap sm:overflow-visible"
    >
      {MAP_LAYER_KEYS.map((layer) => {
        const isVisible = visibility[layer];
        const label = t(LAYER_LABEL_KEYS[layer]);
        const actionLabel = t(isVisible ? "map.toggleLayerHide" : "map.toggleLayerShow", {
          layer: label,
        });

        return (
          <button
            key={layer}
            type="button"
            aria-pressed={isVisible}
            aria-label={actionLabel}
            onClick={() => onToggleLayer(layer)}
            onFocus={(event) => {
              // Honor scroll-px-2 in the mobile horizontal overflow bar so the 2px+2px focus ring is not clipped.
              if (typeof event.currentTarget.scrollIntoView === "function") {
                event.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" });
              }
            }}
            className={`inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center gap-2 rounded-pill border px-3.5 py-2 text-xs font-medium shadow-float transition-colors ${
              isVisible
                ? "border-uber-black bg-uber-black text-canvas hover:bg-uber-black-elevated"
                : "border-surface-pressed bg-canvas text-ink hover:bg-surface-soft"
            }`}
          >
            <span
              aria-hidden="true"
              className={`h-2.5 w-2.5 shrink-0 rounded-full ${getLayerDotClassName(layer, isVisible)}`}
            />
            <span className="whitespace-nowrap">{label}</span>
            <span
              className={`tabular-nums inline-flex min-w-[20px] items-center justify-center rounded-pill px-1.5 py-0.5 text-[11px] font-medium leading-4 ${
                isVisible ? "bg-uber-black-elevated text-canvas" : "bg-surface-soft text-ink"
              }`}
            >
              {format.number(counts[layer])}
            </span>
          </button>
        );
      })}
    </div>
  );
});
