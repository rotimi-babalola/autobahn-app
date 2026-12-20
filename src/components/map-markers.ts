import type { MapLayerKey } from "@/lib/domain";
import { isValidGeoPoint, type GeoPoint } from "@/lib/geo";
import type { AutobahnItem } from "@/modules/autobahn-feed/types";
import type { EvStop, FuelStop } from "@/modules/fuel-ev-stops/types";
import type { WeatherSegment } from "@/modules/trip-intelligence/types";
import type { TripPlanResponse } from "@/types/trip-plan";

export const MAP_LAYER_KEYS = [
  "closures",
  "warnings",
  "roadworks",
  "stops",
  "weather",
] as const satisfies readonly MapLayerKey[];

export type ClusteredMapLayerKey = Exclude<MapLayerKey, "weather">;

export const CLUSTERED_MAP_LAYER_KEYS = [
  "closures",
  "warnings",
  "roadworks",
  "stops",
] as const satisfies readonly ClusteredMapLayerKey[];

// Bottom-to-top cartographic stacking so critical closures remain visible over lower-severity layers.
export const MAP_LAYER_RENDER_ORDER = [
  "weather",
  "stops",
  "roadworks",
  "warnings",
  "closures",
] as const satisfies readonly MapLayerKey[];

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

export const MAP_LAYER_SOURCE_IDS: Readonly<Record<MapLayerKey, string>> = {
  closures: "autobahn-layer-closures",
  warnings: "autobahn-layer-warnings",
  roadworks: "autobahn-layer-roadworks",
  stops: "autobahn-layer-stops",
  weather: "autobahn-layer-weather",
};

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

export const MAP_LAYER_IDS: {
  readonly closures: ClusteredMapLayerIds;
  readonly warnings: ClusteredMapLayerIds;
  readonly roadworks: ClusteredMapLayerIds;
  readonly stops: ClusteredMapLayerIds;
  readonly weather: UnclusteredMapLayerIds;
} = {
  closures: {
    points: "autobahn-closures-points",
    icons: "autobahn-closures-icons",
    clusters: "autobahn-closures-clusters",
    clusterCount: "autobahn-closures-cluster-count",
  },
  warnings: {
    points: "autobahn-warnings-points",
    icons: "autobahn-warnings-icons",
    clusters: "autobahn-warnings-clusters",
    clusterCount: "autobahn-warnings-cluster-count",
  },
  roadworks: {
    points: "autobahn-roadworks-points",
    icons: "autobahn-roadworks-icons",
    clusters: "autobahn-roadworks-clusters",
    clusterCount: "autobahn-roadworks-cluster-count",
  },
  stops: {
    points: "autobahn-stops-points",
    icons: "autobahn-stops-icons",
    clusters: "autobahn-stops-clusters",
    clusterCount: "autobahn-stops-cluster-count",
  },
  weather: {
    points: "autobahn-weather-points",
    icons: "autobahn-weather-icons",
  },
};

export function isClusteredMapLayer(key: MapLayerKey): key is ClusteredMapLayerKey {
  return key !== "weather";
}

export function getMapLayerMapLibreIds(key: MapLayerKey): readonly string[] {
  if (key === "weather") {
    const ids = MAP_LAYER_IDS.weather;
    return [ids.points, ids.icons];
  }
  const ids = MAP_LAYER_IDS[key];
  return [ids.points, ids.icons, ids.clusters, ids.clusterCount];
}

export const MAP_ICON_IDS = {
  closure: "autobahn-icon-closure",
  warning: "autobahn-icon-warning",
  roadwork: "autobahn-icon-roadwork",
  fuelStop: "autobahn-icon-fuel-stop",
  evStop: "autobahn-icon-ev-stop",
  weatherNormal: "autobahn-icon-weather-normal",
  weatherHazard: "autobahn-icon-weather-hazard",
  weatherIce: "autobahn-icon-weather-ice",
} as const;

export type MapIconId = (typeof MAP_ICON_IDS)[keyof typeof MAP_ICON_IDS];

export interface RgbaImageData {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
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
  readonly closures: GeoJSON.FeatureCollection<GeoJSON.Point, RoadEventMarkerProperties>;
  readonly warnings: GeoJSON.FeatureCollection<GeoJSON.Point, RoadEventMarkerProperties>;
  readonly roadworks: GeoJSON.FeatureCollection<GeoJSON.Point, RoadEventMarkerProperties>;
  readonly stops: GeoJSON.FeatureCollection<GeoJSON.Point, StopMarkerProperties>;
  readonly weather: GeoJSON.FeatureCollection<GeoJSON.Point, WeatherMarkerProperties>;
}

export interface BuiltMapMarkers {
  readonly collections: MapMarkerFeatureCollections;
  readonly counts: MapLayerCounts;
}

function toValidCoordinates(point: GeoPoint | null | undefined): [number, number] | null {
  if (!point || !isValidGeoPoint(point)) {
    return null;
  }
  return [point.lon, point.lat];
}

function createEmptyPointsCollection<P>(): GeoJSON.FeatureCollection<GeoJSON.Point, P> {
  return {
    type: "FeatureCollection",
    features: [],
  };
}

export function createEmptyMapMarkerCollections(): MapMarkerFeatureCollections {
  return {
    closures: createEmptyPointsCollection<RoadEventMarkerProperties>(),
    warnings: createEmptyPointsCollection<RoadEventMarkerProperties>(),
    roadworks: createEmptyPointsCollection<RoadEventMarkerProperties>(),
    stops: createEmptyPointsCollection<StopMarkerProperties>(),
    weather: createEmptyPointsCollection<WeatherMarkerProperties>(),
  };
}

function buildRoadEventCollection(
  items: readonly AutobahnItem[],
  layer: "closures" | "warnings" | "roadworks",
  kind: "closure" | "warning" | "roadwork",
): GeoJSON.FeatureCollection<GeoJSON.Point, RoadEventMarkerProperties> {
  const features: Array<GeoJSON.Feature<GeoJSON.Point, RoadEventMarkerProperties>> = [];

  for (const item of items) {
    const coordinates = toValidCoordinates(item.point);
    if (!coordinates) {
      continue;
    }
    features.push({
      type: "Feature",
      geometry: {
        type: "Point",
        coordinates,
      },
      properties: {
        id: item.id,
        layer,
        kind,
        roadId: item.roadId,
        title: item.title,
        isBlocked: item.isBlocked,
      },
    });
  }

  return {
    type: "FeatureCollection",
    features,
  };
}

function buildFuelStopsCollection(
  stops: readonly FuelStop[],
): GeoJSON.FeatureCollection<GeoJSON.Point, StopMarkerProperties> {
  const features: Array<GeoJSON.Feature<GeoJSON.Point, StopMarkerProperties>> = [];

  for (const stop of stops) {
    const coordinates = toValidCoordinates(stop.point);
    if (!coordinates) {
      continue;
    }
    features.push({
      type: "Feature",
      geometry: {
        type: "Point",
        coordinates,
      },
      properties: {
        id: stop.id,
        layer: "stops",
        kind: "fuel_stop",
        title: stop.name,
        brand: stop.brand,
        priceEur: stop.priceEur,
        isOpen: stop.isOpen,
      },
    });
  }

  return {
    type: "FeatureCollection",
    features,
  };
}

function buildEvStopsCollection(
  stops: readonly EvStop[],
): GeoJSON.FeatureCollection<GeoJSON.Point, StopMarkerProperties> {
  const features: Array<GeoJSON.Feature<GeoJSON.Point, StopMarkerProperties>> = [];

  for (const stop of stops) {
    const coordinates = toValidCoordinates(stop.point);
    if (!coordinates) {
      continue;
    }
    features.push({
      type: "Feature",
      geometry: {
        type: "Point",
        coordinates,
      },
      properties: {
        id: stop.id,
        layer: "stops",
        kind: "ev_stop",
        roadId: stop.roadId,
        title: stop.title,
        maxPowerKw: stop.maxPowerKw ?? null,
      },
    });
  }

  return {
    type: "FeatureCollection",
    features,
  };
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

function buildWeatherCollection(
  segments: readonly WeatherSegment[],
): GeoJSON.FeatureCollection<GeoJSON.Point, WeatherMarkerProperties> {
  const features: Array<GeoJSON.Feature<GeoJSON.Point, WeatherMarkerProperties>> = [];

  for (const segment of segments) {
    const coordinates = toValidCoordinates(segment.point);
    if (!coordinates) {
      continue;
    }
    features.push({
      type: "Feature",
      geometry: {
        type: "Point",
        coordinates,
      },
      properties: {
        id: String(segment.waypointIndex),
        layer: "weather",
        kind: "weather_segment",
        waypointIndex: segment.waypointIndex,
        etaIso: segment.etaIso,
        condition: segment.condition,
        temperatureC: segment.temperatureC,
        hazardTone: resolveWeatherHazardTone(segment),
      },
    });
  }

  return {
    type: "FeatureCollection",
    features,
  };
}

export function buildMapMarkerCollections(plan: TripPlanResponse | null): BuiltMapMarkers {
  if (plan === null) {
    return {
      collections: createEmptyMapMarkerCollections(),
      counts: EMPTY_MAP_LAYER_COUNTS,
    };
  }

  const closures = buildRoadEventCollection(plan.autobahn.closures, "closures", "closure");
  const warnings = buildRoadEventCollection(plan.autobahn.warnings, "warnings", "warning");
  const roadworks = buildRoadEventCollection(plan.autobahn.roadworks, "roadworks", "roadwork");
  const stops =
    plan.stops.vehicleType === "ev"
      ? buildEvStopsCollection(plan.stops.evStops)
      : buildFuelStopsCollection(plan.stops.fuelStops);
  const weather = buildWeatherCollection(plan.intelligence.weatherAlongRoute);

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

// 12x12 monochrome glyph bitmaps upscaled 2x to 24x24 RGBA sprites (12x12 logical px at pixelRatio 2).
const CLOSURE_GLYPH = [
  "............",
  "............",
  "............",
  "............",
  "..########..",
  "..########..",
  "..########..",
  "..########..",
  "............",
  "............",
  "............",
  "............",
] as const;

const WARNING_GLYPH = [
  "............",
  ".....##.....",
  ".....##.....",
  ".....##.....",
  ".....##.....",
  ".....##.....",
  ".....##.....",
  "............",
  ".....##.....",
  ".....##.....",
  "............",
  "............",
] as const;

const ROADWORK_GLYPH = [
  "............",
  ".....##.....",
  ".....##.....",
  "....####....",
  "....####....",
  "...######...",
  "...##..##...",
  "..########..",
  "..########..",
  ".##########.",
  "............",
  "............",
] as const;

const FUEL_GLYPH = [
  "............",
  "...#####....",
  "...#####.#..",
  "...#...#..#.",
  "...#...#..#.",
  "...#####..#.",
  "...#####..#.",
  "...#####.#..",
  "...#####....",
  "..#######...",
  "............",
  "............",
] as const;

const EV_GLYPH = [
  "............",
  "......###...",
  ".....###....",
  "....###.....",
  "...######...",
  "...######...",
  ".....###....",
  "....###.....",
  "...###......",
  "...##.......",
  "............",
  "............",
] as const;

const CLOUD_GLYPH = [
  "............",
  "............",
  "....####....",
  "...######...",
  "..########..",
  ".##########.",
  ".##########.",
  ".##########.",
  "..########..",
  "............",
  "............",
  "............",
] as const;

const ICE_GLYPH = [
  "............",
  ".....##.....",
  "..#..##..#..",
  "...######...",
  "....####....",
  ".##########.",
  ".##########.",
  "....####....",
  "...######...",
  "..#..##..#..",
  ".....##.....",
  "............",
] as const;

function parseRgbHex(hex: string): readonly [number, number, number] {
  const normalized = hex.replace("#", "");
  return [
    Number.parseInt(normalized.slice(0, 2), 16),
    Number.parseInt(normalized.slice(2, 4), 16),
    Number.parseInt(normalized.slice(4, 6), 16),
  ];
}

function rasterizeGlyph(bitmap: readonly string[], hexColor: string): RgbaImageData {
  const scale = 2;
  const baseSize = bitmap.length;
  const size = baseSize * scale;
  const data = new Uint8Array(size * size * 4);
  const [r, g, b] = parseRgbHex(hexColor);

  for (let row = 0; row < baseSize; row += 1) {
    const line = bitmap[row]!;
    for (let col = 0; col < baseSize; col += 1) {
      if (line[col] !== "#") {
        continue;
      }
      for (let dy = 0; dy < scale; dy += 1) {
        for (let dx = 0; dx < scale; dx += 1) {
          const offset = ((row * scale + dy) * size + (col * scale + dx)) * 4;
          data[offset] = r;
          data[offset + 1] = g;
          data[offset + 2] = b;
          data[offset + 3] = 255;
        }
      }
    }
  }

  return { width: size, height: size, data };
}

export function createMarkerIconImages(): Readonly<Record<MapIconId, RgbaImageData>> {
  return {
    [MAP_ICON_IDS.closure]: rasterizeGlyph(CLOSURE_GLYPH, MAP_MARKER_COLORS.closures.ink),
    [MAP_ICON_IDS.warning]: rasterizeGlyph(WARNING_GLYPH, MAP_MARKER_COLORS.warnings.ink),
    [MAP_ICON_IDS.roadwork]: rasterizeGlyph(ROADWORK_GLYPH, MAP_MARKER_COLORS.roadworks.ink),
    [MAP_ICON_IDS.fuelStop]: rasterizeGlyph(FUEL_GLYPH, MAP_MARKER_COLORS.stops.ink),
    [MAP_ICON_IDS.evStop]: rasterizeGlyph(EV_GLYPH, MAP_MARKER_COLORS.stops.ink),
    [MAP_ICON_IDS.weatherNormal]: rasterizeGlyph(CLOUD_GLYPH, MAP_MARKER_COLORS.weather.ink),
    [MAP_ICON_IDS.weatherHazard]: rasterizeGlyph(
      CLOUD_GLYPH,
      MAP_MARKER_COLORS.weather.hazardAccent,
    ),
    [MAP_ICON_IDS.weatherIce]: rasterizeGlyph(ICE_GLYPH, MAP_MARKER_COLORS.weather.iceAccent),
  };
}
