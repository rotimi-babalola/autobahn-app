"use client";

import type { AddLayerObject, Map as MapLibreMap } from "maplibre-gl";
import type { MapLayerKey } from "@/lib/domain";
import {
  FOCUSED_MARKER_RING_LAYER_ID,
  FOCUSED_MARKER_SOURCE_ID,
  ROUTE_CASING_LAYER_ID,
  ROUTE_DESTINATION_LAYER_ID,
  ROUTE_ENDPOINTS_SOURCE_ID,
  ROUTE_ORIGIN_LAYER_ID,
  ROUTE_SELECTED_LAYER_ID,
  ROUTE_SELECTED_SOURCE_ID,
  ROUTE_SOURCE_ID,
  ROUTE_STROKE_LAYER_ID,
  ROUTE_STYLE,
} from "./map-geometry";
import {
  createDestinationSquareImage,
  createMarkerIconImages,
  DESTINATION_SQUARE_IMAGE_ID,
  MAP_ICON_IDS,
} from "./map-icons";
import {
  createEmptyFeatureCollection,
  getMapLayerMapLibreIds,
  MAP_CLUSTER_CONFIG,
  MAP_LAYER_IDS,
  MAP_LAYER_INTERACTION_ORDER,
  MAP_LAYER_KEYS,
  MAP_LAYER_RENDER_ORDER,
  MAP_LAYER_SOURCE_IDS,
  MAP_MARKER_COLORS,
  type ClusteredMapLayerIds,
  type ClusteredMapLayerKey,
  type MapLayerVisibility,
} from "./map-markers";

type SymbolIconImage = NonNullable<
  Extract<AddLayerObject, { readonly type: "symbol" }>["layout"]
>["icon-image"];

interface ClusteredLayerSpec {
  readonly key: ClusteredMapLayerKey;
  readonly sourceId: string;
  readonly ids: ClusteredMapLayerIds;
  readonly colors: (typeof MAP_MARKER_COLORS)[ClusteredMapLayerKey];
  readonly iconImage: SymbolIconImage;
}

const CLUSTERED_LAYER_SPECS: Readonly<Record<ClusteredMapLayerKey, ClusteredLayerSpec>> = {
  closures: {
    key: "closures",
    sourceId: MAP_LAYER_SOURCE_IDS.closures,
    ids: MAP_LAYER_IDS.closures,
    colors: MAP_MARKER_COLORS.closures,
    iconImage: MAP_ICON_IDS.closure,
  },
  warnings: {
    key: "warnings",
    sourceId: MAP_LAYER_SOURCE_IDS.warnings,
    ids: MAP_LAYER_IDS.warnings,
    colors: MAP_MARKER_COLORS.warnings,
    iconImage: MAP_ICON_IDS.warning,
  },
  roadworks: {
    key: "roadworks",
    sourceId: MAP_LAYER_SOURCE_IDS.roadworks,
    ids: MAP_LAYER_IDS.roadworks,
    colors: MAP_MARKER_COLORS.roadworks,
    iconImage: MAP_ICON_IDS.roadwork,
  },
  stops: {
    key: "stops",
    sourceId: MAP_LAYER_SOURCE_IDS.stops,
    ids: MAP_LAYER_IDS.stops,
    colors: MAP_MARKER_COLORS.stops,
    iconImage: ["match", ["get", "kind"], "ev_stop", MAP_ICON_IDS.evStop, MAP_ICON_IDS.fuelStop],
  },
};

export type InteractiveLayerMetadata =
  | {
      readonly role: "cluster";
      readonly key: ClusteredMapLayerKey;
      readonly sourceId: string;
      readonly layerId: string;
      readonly priority: number;
    }
  | {
      readonly role: "marker";
      readonly key: MapLayerKey;
      readonly sourceId: string;
      readonly layerId: string;
      readonly priority: number;
    };

function buildTopDownInteractiveLayers(): readonly InteractiveLayerMetadata[] {
  const entries: InteractiveLayerMetadata[] = [];
  let priority = 0;

  for (const key of MAP_LAYER_INTERACTION_ORDER) {
    const sourceId = MAP_LAYER_SOURCE_IDS[key];
    if (key === "weather") {
      const ids = MAP_LAYER_IDS.weather;
      entries.push(
        { role: "marker", key, sourceId, layerId: ids.icons, priority: priority++ },
        { role: "marker", key, sourceId, layerId: ids.points, priority: priority++ },
      );
      continue;
    }
    const ids = MAP_LAYER_IDS[key];
    entries.push(
      { role: "cluster", key, sourceId, layerId: ids.clusterCount, priority: priority++ },
      { role: "cluster", key, sourceId, layerId: ids.clusters, priority: priority++ },
      { role: "marker", key, sourceId, layerId: ids.icons, priority: priority++ },
      { role: "marker", key, sourceId, layerId: ids.points, priority: priority++ },
    );
  }

  return entries;
}

export const TOP_DOWN_INTERACTIVE_LAYERS: readonly InteractiveLayerMetadata[] =
  buildTopDownInteractiveLayers();

export const INTERACTIVE_LAYER_BY_ID: ReadonlyMap<string, InteractiveLayerMetadata> = new Map(
  TOP_DOWN_INTERACTIVE_LAYERS.map((entry) => [entry.layerId, entry]),
);

export function ensureBaseRouteLayers(map: MapLibreMap): void {
  if (!map.hasImage(DESTINATION_SQUARE_IMAGE_ID)) {
    map.addImage(DESTINATION_SQUARE_IMAGE_ID, createDestinationSquareImage(), {
      pixelRatio: 2,
    });
  }

  if (!map.getSource(ROUTE_SOURCE_ID)) {
    map.addSource(ROUTE_SOURCE_ID, {
      type: "geojson",
      data: createEmptyFeatureCollection<GeoJSON.LineString>(),
    });
  }

  if (!map.getSource(ROUTE_SELECTED_SOURCE_ID)) {
    map.addSource(ROUTE_SELECTED_SOURCE_ID, {
      type: "geojson",
      data: createEmptyFeatureCollection<GeoJSON.LineString>(),
    });
  }

  if (!map.getSource(ROUTE_ENDPOINTS_SOURCE_ID)) {
    map.addSource(ROUTE_ENDPOINTS_SOURCE_ID, {
      type: "geojson",
      data: createEmptyFeatureCollection<GeoJSON.Point>(),
    });
  }

  if (!map.getLayer(ROUTE_CASING_LAYER_ID)) {
    map.addLayer({
      id: ROUTE_CASING_LAYER_ID,
      type: "line",
      source: ROUTE_SOURCE_ID,
      layout: {
        "line-cap": "round",
        "line-join": "round",
      },
      paint: {
        "line-color": ROUTE_STYLE.casingColor,
        "line-width": ROUTE_STYLE.casingWidth,
      },
    });
  }

  if (!map.getLayer(ROUTE_STROKE_LAYER_ID)) {
    map.addLayer({
      id: ROUTE_STROKE_LAYER_ID,
      type: "line",
      source: ROUTE_SOURCE_ID,
      layout: {
        "line-cap": "round",
        "line-join": "round",
      },
      paint: {
        "line-color": ROUTE_STYLE.strokeColor,
        "line-width": ROUTE_STYLE.strokeWidth,
      },
    });
  }

  if (!map.getLayer(ROUTE_SELECTED_LAYER_ID)) {
    map.addLayer({
      id: ROUTE_SELECTED_LAYER_ID,
      type: "line",
      source: ROUTE_SELECTED_SOURCE_ID,
      layout: {
        "line-cap": "round",
        "line-join": "round",
      },
      paint: {
        "line-color": ROUTE_STYLE.selectedColor,
        "line-width": ROUTE_STYLE.selectedWidth,
      },
    });
  }

  if (!map.getLayer(ROUTE_ORIGIN_LAYER_ID)) {
    map.addLayer({
      id: ROUTE_ORIGIN_LAYER_ID,
      type: "circle",
      source: ROUTE_ENDPOINTS_SOURCE_ID,
      filter: ["==", ["get", "role"], "origin"],
      paint: {
        "circle-radius": ROUTE_STYLE.originRadius,
        "circle-color": ROUTE_STYLE.endpointFillColor,
        "circle-stroke-color": ROUTE_STYLE.endpointHaloColor,
        "circle-stroke-width": ROUTE_STYLE.originStrokeWidth,
      },
    });
  }

  if (!map.getLayer(ROUTE_DESTINATION_LAYER_ID)) {
    map.addLayer({
      id: ROUTE_DESTINATION_LAYER_ID,
      type: "symbol",
      source: ROUTE_ENDPOINTS_SOURCE_ID,
      filter: ["==", ["get", "role"], "destination"],
      layout: {
        "icon-image": DESTINATION_SQUARE_IMAGE_ID,
        "icon-allow-overlap": true,
        "icon-ignore-placement": true,
      },
    });
  }
}

function ensureWeatherLayers(
  map: MapLibreMap,
  sourceId: string,
  mapVisibility: "visible" | "none",
): void {
  if (!map.getSource(sourceId)) {
    map.addSource(sourceId, {
      type: "geojson",
      data: createEmptyFeatureCollection<GeoJSON.Point>(),
      cluster: false,
    });
  }

  const ids = MAP_LAYER_IDS.weather;
  if (!map.getLayer(ids.points)) {
    map.addLayer({
      id: ids.points,
      type: "circle",
      source: sourceId,
      layout: {
        visibility: mapVisibility,
      },
      paint: {
        "circle-radius": 11,
        "circle-color": MAP_MARKER_COLORS.weather.surface,
        "circle-stroke-color": [
          "match",
          ["get", "hazardTone"],
          "ice",
          MAP_MARKER_COLORS.weather.iceAccent,
          "hazard",
          MAP_MARKER_COLORS.weather.hazardAccent,
          MAP_MARKER_COLORS.weather.ink,
        ],
        "circle-stroke-width": ["match", ["get", "hazardTone"], "none", 2, 2.5],
      },
    });
  }

  if (!map.getLayer(ids.icons)) {
    map.addLayer({
      id: ids.icons,
      type: "symbol",
      source: sourceId,
      layout: {
        visibility: mapVisibility,
        "icon-image": [
          "match",
          ["get", "hazardTone"],
          "ice",
          MAP_ICON_IDS.weatherIce,
          "hazard",
          MAP_ICON_IDS.weatherHazard,
          MAP_ICON_IDS.weatherNormal,
        ],
        "icon-allow-overlap": true,
        "icon-ignore-placement": true,
      },
    });
  }
}

function ensureClusteredLayer(
  map: MapLibreMap,
  spec: ClusteredLayerSpec,
  mapVisibility: "visible" | "none",
): void {
  if (!map.getSource(spec.sourceId)) {
    map.addSource(spec.sourceId, {
      type: "geojson",
      data: createEmptyFeatureCollection<GeoJSON.Point>(),
      cluster: true,
      clusterMaxZoom: MAP_CLUSTER_CONFIG.maxZoom,
      clusterRadius: MAP_CLUSTER_CONFIG.radius,
    });
  }

  const { ids, colors, sourceId, iconImage } = spec;

  if (!map.getLayer(ids.points)) {
    map.addLayer({
      id: ids.points,
      type: "circle",
      source: sourceId,
      filter: ["!", ["has", "point_count"]],
      layout: {
        visibility: mapVisibility,
      },
      paint: {
        "circle-radius": 11,
        "circle-color": colors.fill,
        "circle-stroke-color": colors.ring,
        "circle-stroke-width": 2.5,
      },
    });
  }

  if (!map.getLayer(ids.icons)) {
    map.addLayer({
      id: ids.icons,
      type: "symbol",
      source: sourceId,
      filter: ["!", ["has", "point_count"]],
      layout: {
        visibility: mapVisibility,
        "icon-image": iconImage,
        "icon-allow-overlap": true,
        "icon-ignore-placement": true,
      },
    });
  }

  if (!map.getLayer(ids.clusters)) {
    map.addLayer({
      id: ids.clusters,
      type: "circle",
      source: sourceId,
      filter: ["has", "point_count"],
      layout: {
        visibility: mapVisibility,
      },
      paint: {
        "circle-color": colors.fill,
        "circle-radius": ["step", ["get", "point_count"], 16, 10, 20, 50, 24],
        "circle-stroke-color": colors.ring,
        "circle-stroke-width": 2.5,
      },
    });
  }

  if (!map.getLayer(ids.clusterCount)) {
    map.addLayer({
      id: ids.clusterCount,
      type: "symbol",
      source: sourceId,
      filter: ["has", "point_count"],
      layout: {
        visibility: mapVisibility,
        "text-field": ["get", "point_count_abbreviated"],
        "text-font": ["Noto Sans Bold"],
        "text-size": 12,
        "text-allow-overlap": true,
        "text-ignore-placement": true,
      },
      paint: {
        "text-color": colors.ink,
      },
    });
  }
}

export function ensureMarkerLayers(map: MapLibreMap, visibility: MapLayerVisibility): void {
  const iconImages = createMarkerIconImages();
  for (const [iconId, image] of Object.entries(iconImages)) {
    if (!map.hasImage(iconId)) {
      map.addImage(iconId, image, { pixelRatio: 2 });
    }
  }

  for (const key of MAP_LAYER_RENDER_ORDER) {
    const mapVisibility = visibility[key] ? "visible" : "none";
    if (key === "weather") {
      ensureWeatherLayers(map, MAP_LAYER_SOURCE_IDS.weather, mapVisibility);
      continue;
    }
    ensureClusteredLayer(map, CLUSTERED_LAYER_SPECS[key], mapVisibility);
  }

  if (!map.getSource(FOCUSED_MARKER_SOURCE_ID)) {
    map.addSource(FOCUSED_MARKER_SOURCE_ID, {
      type: "geojson",
      data: createEmptyFeatureCollection<GeoJSON.Point>(),
    });
  }

  if (!map.getLayer(FOCUSED_MARKER_RING_LAYER_ID)) {
    map.addLayer({
      id: FOCUSED_MARKER_RING_LAYER_ID,
      type: "circle",
      source: FOCUSED_MARKER_SOURCE_ID,
      paint: {
        "circle-radius": ROUTE_STYLE.focusedMarkerRadius,
        "circle-color": ROUTE_STYLE.focusedMarkerFillColor,
        "circle-stroke-color": ROUTE_STYLE.focusedMarkerStrokeColor,
        "circle-stroke-width": ROUTE_STYLE.focusedMarkerStrokeWidth,
      },
    });
  }
}

export function applyLayerVisibilityToMap(map: MapLibreMap, visibility: MapLayerVisibility): void {
  for (const key of MAP_LAYER_KEYS) {
    const mapVisibility = visibility[key] ? "visible" : "none";
    for (const layerId of getMapLayerMapLibreIds(key)) {
      if (map.getLayer(layerId)) {
        map.setLayoutProperty(layerId, "visibility", mapVisibility);
      }
    }
  }
}
