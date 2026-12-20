import { isValidGeoPoint, type GeoPoint } from "@/lib/geo";
import type { TripPlanResponse } from "@/types/trip-plan";
import {
  buildMapMarkerCollections,
  createEmptyMapMarkerCollections,
  EMPTY_MAP_LAYER_COUNTS,
  MAP_LAYER_KEYS,
  type MapLayerCounts,
  type MapMarkerFeatureCollections,
} from "./map-markers";

export const OPENFREEMAP_POSITRON_STYLE_URL = "https://tiles.openfreemap.org/styles/positron";

export const GERMANY_OVERVIEW_CAMERA = {
  center: [10.4515, 51.1657] as const,
  zoom: 5.5,
} as const;

export const SINGLE_POINT_FOCUS_ZOOM = 11;
export const ROUTE_FIT_MAX_ZOOM = 13;

// Matches Tailwind's `lg` breakpoint (1024px) where AppShell switches from the mobile bottom sheet
// to the desktop left sidebar. Keep in sync with the mobile control offset in `src/app/globals.css`.
export const MOBILE_VIEWPORT_BREAKPOINT_PX = 1024;
export const MOBILE_BOTTOM_SHEET_CLEARANCE_PX = 116;

export const ROUTE_FIT_PADDING = {
  top: 88,
  right: 48,
  bottom: 56,
  left: 48,
} as const;

export const ROUTE_STYLE = {
  casingColor: "#ffffff",
  casingWidth: 8,
  strokeColor: "#000000",
  strokeWidth: 4.5,
  originRadius: 6,
  originStrokeWidth: 2.5,
  endpointFillColor: "#000000",
  endpointHaloColor: "#ffffff",
} as const;

export const ROUTE_SOURCE_ID = "autobahn-route";
export const ROUTE_CASING_LAYER_ID = "autobahn-route-casing";
export const ROUTE_STROKE_LAYER_ID = "autobahn-route-stroke";
export const ROUTE_ENDPOINTS_SOURCE_ID = "autobahn-route-endpoints";
export const ROUTE_ORIGIN_LAYER_ID = "autobahn-route-origin";
export const ROUTE_DESTINATION_LAYER_ID = "autobahn-route-destination";
export const DESTINATION_SQUARE_IMAGE_ID = "autobahn-destination-square";

export type LngLatTuple = [number, number];
export type LngLatBoundsTuple = [LngLatTuple, LngLatTuple];

export type MapCameraTarget =
  | {
      readonly kind: "bounds";
      readonly bounds: LngLatBoundsTuple;
    }
  | {
      readonly kind: "center";
      readonly center: LngLatTuple;
      readonly zoom: number;
    };

export interface RouteEndpointProperties {
  readonly role: "origin" | "destination";
}

export interface PreparedMapPlan {
  readonly route: GeoJSON.FeatureCollection<GeoJSON.LineString>;
  readonly endpoints: GeoJSON.FeatureCollection<GeoJSON.Point, RouteEndpointProperties>;
  readonly markers: MapMarkerFeatureCollections;
  readonly layerCounts: MapLayerCounts;
  readonly camera: MapCameraTarget;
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

function createOverviewCameraTarget(): MapCameraTarget {
  return {
    kind: "center",
    center: [GERMANY_OVERVIEW_CAMERA.center[0], GERMANY_OVERVIEW_CAMERA.center[1]],
    zoom: GERMANY_OVERVIEW_CAMERA.zoom,
  };
}

function toLngLat(point: GeoPoint | null | undefined): LngLatTuple | null {
  if (!point || !isValidGeoPoint(point)) {
    return null;
  }
  return [point.lon, point.lat];
}

class BoundsAccumulator {
  private minLon = Number.POSITIVE_INFINITY;
  private maxLon = Number.NEGATIVE_INFINITY;
  private minLat = Number.POSITIVE_INFINITY;
  private maxLat = Number.NEGATIVE_INFINITY;
  private validCount = 0;

  addTuple(tuple: LngLatTuple): void {
    const [lon, lat] = tuple;
    this.validCount += 1;
    if (lon < this.minLon) this.minLon = lon;
    if (lon > this.maxLon) this.maxLon = lon;
    if (lat < this.minLat) this.minLat = lat;
    if (lat > this.maxLat) this.maxLat = lat;
  }

  addGeoPoint(point: GeoPoint | null | undefined): LngLatTuple | null {
    const tuple = toLngLat(point);
    if (!tuple) {
      return null;
    }

    this.addTuple(tuple);
    return tuple;
  }

  toCameraTarget(): MapCameraTarget {
    if (this.validCount === 0) {
      return createOverviewCameraTarget();
    }

    if (this.minLon === this.maxLon && this.minLat === this.maxLat) {
      return {
        kind: "center",
        center: [this.minLon, this.minLat],
        zoom: SINGLE_POINT_FOCUS_ZOOM,
      };
    }

    return {
      kind: "bounds",
      bounds: [
        [this.minLon, this.minLat],
        [this.maxLon, this.maxLat],
      ],
    };
  }
}

function prepareTripPlan(plan: TripPlanResponse): PreparedMapPlan {
  const bounds = new BoundsAccumulator();
  const coordinates: LngLatTuple[] = [];
  const builtMarkers = buildMapMarkerCollections(plan);

  for (const point of plan.route.geometry) {
    const tuple = bounds.addGeoPoint(point);
    if (tuple) {
      coordinates.push(tuple);
    }
  }

  const explicitOrigin = bounds.addGeoPoint(plan.route.origin?.point);
  const explicitDestination = bounds.addGeoPoint(plan.route.destination?.point);

  const originCoord = explicitOrigin ?? coordinates[0] ?? null;
  const destinationCoord =
    explicitDestination ?? (coordinates.length >= 2 ? (coordinates.at(-1) ?? null) : null);

  const route: GeoJSON.FeatureCollection<GeoJSON.LineString> =
    coordinates.length >= 2
      ? {
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              properties: {},
              geometry: {
                type: "LineString",
                coordinates,
              },
            },
          ],
        }
      : createEmptyFeatureCollection<GeoJSON.LineString>();

  const endpointFeatures: Array<GeoJSON.Feature<GeoJSON.Point, RouteEndpointProperties>> = [];

  if (originCoord) {
    endpointFeatures.push({
      type: "Feature",
      properties: { role: "origin" },
      geometry: {
        type: "Point",
        coordinates: originCoord,
      },
    });
  }

  if (destinationCoord) {
    endpointFeatures.push({
      type: "Feature",
      properties: { role: "destination" },
      geometry: {
        type: "Point",
        coordinates: destinationCoord,
      },
    });
  }

  return {
    route,
    endpoints: {
      type: "FeatureCollection",
      features: endpointFeatures,
    },
    markers: builtMarkers.collections,
    layerCounts: builtMarkers.counts,
    camera: bounds.toCameraTarget(),
  };
}

function prepareCorridorPlan(plan: TripPlanResponse): PreparedMapPlan {
  const bounds = new BoundsAccumulator();
  const builtMarkers = buildMapMarkerCollections(plan);

  for (const key of MAP_LAYER_KEYS) {
    for (const feature of builtMarkers.collections[key].features) {
      const [lon, lat] = feature.geometry.coordinates;
      if (lon !== undefined && lat !== undefined) {
        bounds.addTuple([lon, lat]);
      }
    }
  }

  return {
    route: createEmptyFeatureCollection<GeoJSON.LineString>(),
    endpoints: createEmptyFeatureCollection<GeoJSON.Point, RouteEndpointProperties>(),
    markers: builtMarkers.collections,
    layerCounts: builtMarkers.counts,
    camera: bounds.toCameraTarget(),
  };
}

export function prepareMapPlan(plan: TripPlanResponse | null): PreparedMapPlan {
  if (plan === null) {
    return {
      route: createEmptyFeatureCollection<GeoJSON.LineString>(),
      endpoints: createEmptyFeatureCollection<GeoJSON.Point, RouteEndpointProperties>(),
      markers: createEmptyMapMarkerCollections(),
      layerCounts: EMPTY_MAP_LAYER_COUNTS,
      camera: createOverviewCameraTarget(),
    };
  }

  return plan.route.mode === "trip" ? prepareTripPlan(plan) : prepareCorridorPlan(plan);
}

export function createDestinationSquareImage(): {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
} {
  // 34x34px at pixelRatio 2 => 17x17 logical px (2.5px white halo + 12px black square)
  const size = 34;
  const haloWidth = 5;
  const data = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const offset = (y * size + x) * 4;
      const isInnerSquare =
        x >= haloWidth && x < size - haloWidth && y >= haloWidth && y < size - haloWidth;
      const channel = isInnerSquare ? 0 : 255;
      data[offset] = channel;
      data[offset + 1] = channel;
      data[offset + 2] = channel;
      data[offset + 3] = 255;
    }
  }

  return { width: size, height: size, data };
}
