import { isValidGeoPoint, type GeoPoint } from "@/lib/geo";
import type { TripPlanResponse } from "@/types/trip-plan";

export const OPENFREEMAP_POSITRON_STYLE_URL = "https://tiles.openfreemap.org/styles/positron";

export const GERMANY_OVERVIEW_CAMERA = {
  center: [10.4515, 51.1657] as const,
  zoom: 5.5,
} as const;

export const SINGLE_POINT_FOCUS_ZOOM = 11;
export const ROUTE_FIT_MAX_ZOOM = 13;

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
    }
  | {
      readonly kind: "overview";
      readonly center: readonly [number, number];
      readonly zoom: number;
    };

export interface RouteEndpointProperties {
  readonly role: "origin" | "destination";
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

export function toLngLat(point: GeoPoint | null | undefined): LngLatTuple | null {
  if (!point || !isValidGeoPoint(point)) {
    return null;
  }
  return [point.lon, point.lat];
}

export function filterValidGeoPoints(points: readonly GeoPoint[]): GeoPoint[] {
  const valid: GeoPoint[] = [];
  for (const point of points) {
    if (isValidGeoPoint(point)) {
      valid.push(point);
    }
  }
  return valid;
}

export function buildTripRouteGeoJson(
  plan: TripPlanResponse,
): GeoJSON.FeatureCollection<GeoJSON.LineString> {
  if (plan.route.mode !== "trip") {
    return createEmptyFeatureCollection<GeoJSON.LineString>();
  }

  const coordinates: LngLatTuple[] = [];
  for (const point of plan.route.geometry) {
    const tuple = toLngLat(point);
    if (tuple) {
      coordinates.push(tuple);
    }
  }

  if (coordinates.length < 2) {
    return createEmptyFeatureCollection<GeoJSON.LineString>();
  }

  return {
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
  };
}

export function buildTripEndpointsGeoJson(
  plan: TripPlanResponse,
): GeoJSON.FeatureCollection<GeoJSON.Point, RouteEndpointProperties> {
  if (plan.route.mode !== "trip") {
    return createEmptyFeatureCollection<GeoJSON.Point, RouteEndpointProperties>();
  }

  const validGeometry = filterValidGeoPoints(plan.route.geometry);
  const originCoord =
    toLngLat(plan.route.origin?.point) ??
    (validGeometry.length > 0 ? toLngLat(validGeometry[0]) : null);
  const destinationCoord =
    toLngLat(plan.route.destination?.point) ??
    (validGeometry.length >= 2 ? toLngLat(validGeometry[validGeometry.length - 1]) : null);

  const features: Array<GeoJSON.Feature<GeoJSON.Point, RouteEndpointProperties>> = [];

  if (originCoord) {
    features.push({
      type: "Feature",
      properties: { role: "origin" },
      geometry: {
        type: "Point",
        coordinates: originCoord,
      },
    });
  }

  if (destinationCoord) {
    features.push({
      type: "Feature",
      properties: { role: "destination" },
      geometry: {
        type: "Point",
        coordinates: destinationCoord,
      },
    });
  }

  return {
    type: "FeatureCollection",
    features,
  };
}

export function computeBoundsOrCenter(points: readonly GeoPoint[]): MapCameraTarget {
  let minLon = Number.POSITIVE_INFINITY;
  let maxLon = Number.NEGATIVE_INFINITY;
  let minLat = Number.POSITIVE_INFINITY;
  let maxLat = Number.NEGATIVE_INFINITY;
  let validCount = 0;

  for (const point of points) {
    if (!isValidGeoPoint(point)) {
      continue;
    }
    validCount += 1;
    if (point.lon < minLon) minLon = point.lon;
    if (point.lon > maxLon) maxLon = point.lon;
    if (point.lat < minLat) minLat = point.lat;
    if (point.lat > maxLat) maxLat = point.lat;
  }

  if (validCount === 0) {
    return {
      kind: "overview",
      center: GERMANY_OVERVIEW_CAMERA.center,
      zoom: GERMANY_OVERVIEW_CAMERA.zoom,
    };
  }

  if (minLon === maxLon && minLat === maxLat) {
    return {
      kind: "center",
      center: [minLon, minLat],
      zoom: SINGLE_POINT_FOCUS_ZOOM,
    };
  }

  return {
    kind: "bounds",
    bounds: [
      [minLon, minLat],
      [maxLon, maxLat],
    ],
  };
}

export function collectCorridorValidPoints(plan: TripPlanResponse): GeoPoint[] {
  const candidates: GeoPoint[] = [];

  for (const item of plan.autobahn.closures) {
    candidates.push(item.point);
  }
  for (const item of plan.autobahn.warnings) {
    candidates.push(item.point);
  }
  for (const item of plan.autobahn.roadworks) {
    candidates.push(item.point);
  }

  const activeStops = plan.stops.vehicleType === "ev" ? plan.stops.evStops : plan.stops.fuelStops;
  for (const stop of activeStops) {
    candidates.push(stop.point);
  }

  for (const segment of plan.intelligence.weatherAlongRoute) {
    candidates.push(segment.point);
  }

  return filterValidGeoPoints(candidates);
}

export function computeMapCameraTarget(plan: TripPlanResponse): MapCameraTarget {
  if (plan.route.mode === "trip") {
    const tripPoints: GeoPoint[] = [...plan.route.geometry];
    if (plan.route.origin?.point) {
      tripPoints.push(plan.route.origin.point);
    }
    if (plan.route.destination?.point) {
      tripPoints.push(plan.route.destination.point);
    }
    return computeBoundsOrCenter(tripPoints);
  }

  return computeBoundsOrCenter(collectCorridorValidPoints(plan));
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
