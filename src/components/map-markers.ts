import type { MapLayerKey } from "@/lib/domain";
import { isValidGeoPoint, type GeoPoint } from "@/lib/geo";
import type { AutobahnItem } from "@/modules/autobahn-feed/types";
import type { WeatherSegment } from "@/modules/trip-intelligence/types";
import type { TripPlanResponse } from "@/types/trip-plan";
import type { MapFocusKind } from "./app-shell-types";

export type LngLatTuple = [number, number];

export interface PointGeometry extends GeoJSON.Point {
  readonly coordinates: LngLatTuple;
}

export type PointFeature<P> = GeoJSON.Feature<PointGeometry, P>;
export type PointFeatureCollection<P> = GeoJSON.FeatureCollection<PointGeometry, P>;

export function toLngLat(point: GeoPoint | null | undefined): LngLatTuple | null {
  if (!point || !isValidGeoPoint(point)) {
    return null;
  }
  return [point.lon, point.lat];
}

export function createEmptyFeatureCollection<
  G extends GeoJSON.Geometry,
  P = GeoJSON.GeoJsonProperties,
>(): GeoJSON.FeatureCollection<G, P> {
  return {
    type: "FeatureCollection",
    features: [],
  };
}

export const MAP_LAYER_KEYS = [
  "closures",
  "warnings",
  "roadworks",
  "stops",
  "weather",
] as const satisfies readonly MapLayerKey[];

export type ClusteredMapLayerKey = Exclude<MapLayerKey, "weather">;

// Bottom-to-top cartographic stacking so critical closures remain visible over lower-severity layers.
export const MAP_LAYER_RENDER_ORDER = [
  "weather",
  "stops",
  "roadworks",
  "warnings",
  "closures",
] as const satisfies readonly MapLayerKey[];

// Top-to-bottom interactive hit-test priority for all layers (reverse of MAP_LAYER_RENDER_ORDER).
export const MAP_LAYER_INTERACTION_ORDER = [
  "closures",
  "warnings",
  "roadworks",
  "stops",
  "weather",
] as const satisfies readonly MapLayerKey[];

const FOCUS_KIND_TO_LAYER: Readonly<Record<MapFocusKind, MapLayerKey>> = {
  closure: "closures",
  warning: "warnings",
  roadwork: "roadworks",
  fuel_stop: "stops",
  ev_stop: "stops",
  weather_segment: "weather",
};

export function isMapFocusKind(value: unknown): value is MapFocusKind {
  return typeof value === "string" && Object.hasOwn(FOCUS_KIND_TO_LAYER, value);
}

export function getMapLayerForFocusKind(kind: MapFocusKind): MapLayerKey {
  return FOCUS_KIND_TO_LAYER[kind];
}

export type MapLayerVisibility = Readonly<Record<MapLayerKey, boolean>>;
export type MapLayerCounts = Readonly<Record<MapLayerKey, number>>;

export const DEFAULT_MAP_LAYER_VISIBILITY: MapLayerVisibility = {
  closures: true,
  warnings: true,
  roadworks: true,
  stops: true,
  weather: true,
};

export const EMPTY_MAP_LAYER_COUNTS: MapLayerCounts = {
  closures: 0,
  warnings: 0,
  roadworks: 0,
  stops: 0,
  weather: 0,
};

export const MAP_MARKER_COLORS = {
  closures: {
    fill: "#e11900",
    ring: "#ffffff",
    ink: "#ffffff",
  },
  warnings: {
    fill: "#e05a00",
    ring: "#ffffff",
    ink: "#ffffff",
  },
  roadworks: {
    fill: "#f59e0b",
    ring: "#ffffff",
    ink: "#000000",
  },
  stops: {
    fill: "#05944f",
    ring: "#ffffff",
    ink: "#ffffff",
  },
  weather: {
    surface: "#ffffff",
    ink: "#000000",
    iceAccent: "#e11900",
    hazardAccent: "#e05a00",
  },
} as const;

export const MAP_CLUSTER_CONFIG = {
  maxZoom: 13,
  radius: 48,
} as const;

export interface ClusteredMapLayerIds {
  readonly points: string;
  readonly icons: string;
  readonly clusters: string;
  readonly clusterCount: string;
}

export interface UnclusteredMapLayerIds {
  readonly points: string;
  readonly icons: string;
}

function createLayerSourceId(key: MapLayerKey): string {
  return `autobahn-layer-${key}`;
}

function createClusteredLayerIds(key: ClusteredMapLayerKey): ClusteredMapLayerIds {
  return {
    points: `autobahn-${key}-points`,
    icons: `autobahn-${key}-icons`,
    clusters: `autobahn-${key}-clusters`,
    clusterCount: `autobahn-${key}-cluster-count`,
  };
}

export const MAP_LAYER_SOURCE_IDS: Readonly<Record<MapLayerKey, string>> = {
  closures: createLayerSourceId("closures"),
  warnings: createLayerSourceId("warnings"),
  roadworks: createLayerSourceId("roadworks"),
  stops: createLayerSourceId("stops"),
  weather: createLayerSourceId("weather"),
};

export const MAP_LAYER_IDS: {
  readonly closures: ClusteredMapLayerIds;
  readonly warnings: ClusteredMapLayerIds;
  readonly roadworks: ClusteredMapLayerIds;
  readonly stops: ClusteredMapLayerIds;
  readonly weather: UnclusteredMapLayerIds;
} = {
  closures: createClusteredLayerIds("closures"),
  warnings: createClusteredLayerIds("warnings"),
  roadworks: createClusteredLayerIds("roadworks"),
  stops: createClusteredLayerIds("stops"),
  weather: {
    points: "autobahn-weather-points",
    icons: "autobahn-weather-icons",
  },
};

export function getMapLayerMapLibreIds(key: MapLayerKey): readonly string[] {
  if (key === "weather") {
    const ids = MAP_LAYER_IDS.weather;
    return [ids.points, ids.icons];
  }
  const ids = MAP_LAYER_IDS[key];
  return [ids.points, ids.icons, ids.clusters, ids.clusterCount];
}

export type WeatherHazardTone = "none" | "hazard" | "ice";

export interface RoadEventMarkerProperties {
  readonly id: string;
  readonly layer: "closures" | "warnings" | "roadworks";
  readonly kind: "closure" | "warning" | "roadwork";
  readonly roadId: string;
  readonly title: string;
  readonly isBlocked: boolean;
}

export interface FuelStopMarkerProperties {
  readonly id: string;
  readonly layer: "stops";
  readonly kind: "fuel_stop";
  readonly title: string;
  readonly brand: string;
  readonly priceEur: number;
  readonly isOpen: boolean;
}

export interface EvStopMarkerProperties {
  readonly id: string;
  readonly layer: "stops";
  readonly kind: "ev_stop";
  readonly roadId: string;
  readonly title: string;
  readonly maxPowerKw: number | null;
}

export type StopMarkerProperties = FuelStopMarkerProperties | EvStopMarkerProperties;

export interface WeatherMarkerProperties {
  readonly id: string;
  readonly layer: "weather";
  readonly kind: "weather_segment";
  readonly waypointIndex: number;
  readonly etaIso: string;
  readonly condition: string;
  readonly temperatureC: number | null;
  readonly hazardTone: WeatherHazardTone;
}

export interface MapMarkerFeatureCollections {
  readonly closures: PointFeatureCollection<RoadEventMarkerProperties>;
  readonly warnings: PointFeatureCollection<RoadEventMarkerProperties>;
  readonly roadworks: PointFeatureCollection<RoadEventMarkerProperties>;
  readonly stops: PointFeatureCollection<StopMarkerProperties>;
  readonly weather: PointFeatureCollection<WeatherMarkerProperties>;
}

export interface BuiltMapMarkers {
  readonly collections: MapMarkerFeatureCollections;
  readonly counts: MapLayerCounts;
}

export function createEmptyMapMarkerCollections(): MapMarkerFeatureCollections {
  return {
    closures: createEmptyFeatureCollection<PointGeometry, RoadEventMarkerProperties>(),
    warnings: createEmptyFeatureCollection<PointGeometry, RoadEventMarkerProperties>(),
    roadworks: createEmptyFeatureCollection<PointGeometry, RoadEventMarkerProperties>(),
    stops: createEmptyFeatureCollection<PointGeometry, StopMarkerProperties>(),
    weather: createEmptyFeatureCollection<PointGeometry, WeatherMarkerProperties>(),
  };
}

function buildPointFeatureCollection<T extends { readonly point: GeoPoint }, P>(
  items: readonly T[],
  toProperties: (item: T) => P,
): PointFeatureCollection<P> {
  const features: Array<PointFeature<P>> = [];

  for (const item of items) {
    const coordinates = toLngLat(item.point);
    if (!coordinates) {
      continue;
    }
    features.push({
      type: "Feature",
      geometry: {
        type: "Point",
        coordinates,
      },
      properties: toProperties(item),
    });
  }

  return {
    type: "FeatureCollection",
    features,
  };
}

function createRoadEventMapper(
  layer: "closures" | "warnings" | "roadworks",
  kind: "closure" | "warning" | "roadwork",
): (item: AutobahnItem) => RoadEventMarkerProperties {
  return (item) => ({
    id: item.id,
    layer,
    kind,
    roadId: item.roadId,
    title: item.title,
    isBlocked: item.isBlocked,
  });
}

function resolveWeatherHazardTone(segment: WeatherSegment): WeatherHazardTone {
  if (segment.hazards.includes("ice_risk")) {
    return "ice";
  }
  if (segment.hazards.length > 0) {
    return "hazard";
  }
  return "none";
}

export function buildMapMarkerCollections(plan: TripPlanResponse | null): BuiltMapMarkers {
  if (plan === null) {
    return {
      collections: createEmptyMapMarkerCollections(),
      counts: EMPTY_MAP_LAYER_COUNTS,
    };
  }

  const closures = buildPointFeatureCollection(
    plan.autobahn.closures,
    createRoadEventMapper("closures", "closure"),
  );
  const warnings = buildPointFeatureCollection(
    plan.autobahn.warnings,
    createRoadEventMapper("warnings", "warning"),
  );
  const roadworks = buildPointFeatureCollection(
    plan.autobahn.roadworks,
    createRoadEventMapper("roadworks", "roadwork"),
  );
  const stops: PointFeatureCollection<StopMarkerProperties> =
    plan.stops.vehicleType === "ev"
      ? buildPointFeatureCollection(plan.stops.evStops, (stop) => ({
          id: stop.id,
          layer: "stops",
          kind: "ev_stop",
          roadId: stop.roadId,
          title: stop.title,
          maxPowerKw: stop.maxPowerKw ?? null,
        }))
      : buildPointFeatureCollection(plan.stops.fuelStops, (stop) => ({
          id: stop.id,
          layer: "stops",
          kind: "fuel_stop",
          title: stop.name,
          brand: stop.brand,
          priceEur: stop.priceEur,
          isOpen: stop.isOpen,
        }));
  const weather = buildPointFeatureCollection(
    plan.intelligence.weatherAlongRoute,
    (segment): WeatherMarkerProperties => ({
      id: String(segment.waypointIndex),
      layer: "weather",
      kind: "weather_segment",
      waypointIndex: segment.waypointIndex,
      etaIso: segment.etaIso,
      condition: segment.condition,
      temperatureC: segment.temperatureC,
      hazardTone: resolveWeatherHazardTone(segment),
    }),
  );

  return {
    collections: {
      closures,
      warnings,
      roadworks,
      stops,
      weather,
    },
    counts: {
      closures: closures.features.length,
      warnings: warnings.features.length,
      roadworks: roadworks.features.length,
      stops: stops.features.length,
      weather: weather.features.length,
    },
  };
}
