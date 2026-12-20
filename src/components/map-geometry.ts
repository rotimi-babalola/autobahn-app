import { isValidGeoPoint, preparePolyline, type GeoPoint, type PreparedPolyline } from "@/lib/geo";
import type { TripPlanResponse } from "@/types/trip-plan";
import type { MapFocusKind, MapFocusTarget } from "./app-shell-types";
import {
  buildMapMarkerCollections,
  createEmptyFeatureCollection,
  createEmptyMapMarkerCollections,
  EMPTY_MAP_LAYER_COUNTS,
  MAP_CLUSTER_CONFIG,
  MAP_LAYER_KEYS,
  toLngLat,
  type LngLatTuple,
  type MapLayerCounts,
  type MapMarkerFeatureCollections,
  type PointFeature,
  type PointFeatureCollection,
  type PointGeometry,
} from "./map-markers";

export type { LngLatTuple };

export const OPENFREEMAP_POSITRON_STYLE_URL = "https://tiles.openfreemap.org/styles/positron";

export const GERMANY_OVERVIEW_CAMERA = {
  center: [10.4515, 51.1657] as const,
  zoom: 5.5,
} as const;

export const SINGLE_POINT_FOCUS_ZOOM = 11;
// Strictly above MAP_CLUSTER_CONFIG.maxZoom so focusing a marker guarantees it unclusters inside its focus ring.
export const FOCUS_MARKER_MIN_ZOOM = MAP_CLUSTER_CONFIG.maxZoom + 1;
export const ROUTE_FIT_MAX_ZOOM = 13;

// Matches Tailwind's `lg` breakpoint (1024px) where AppShell switches from the mobile bottom sheet
// to the desktop left sidebar. Keep in sync with the mobile control offset in `src/app/globals.css`.
export const MOBILE_VIEWPORT_BREAKPOINT_PX = 1024;
export const MOBILE_TOP_CHROME_CLEARANCE_PX = 80;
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
  selectedColor: "#276ef1",
  selectedWidth: 5,
  originRadius: 6,
  originStrokeWidth: 2.5,
  endpointFillColor: "#000000",
  endpointHaloColor: "#ffffff",
  focusedMarkerRadius: 17,
  focusedMarkerFillColor: "transparent",
  focusedMarkerStrokeColor: "#276ef1",
  focusedMarkerStrokeWidth: 3,
} as const;

export const ROUTE_SOURCE_ID = "autobahn-route";
export const ROUTE_CASING_LAYER_ID = "autobahn-route-casing";
export const ROUTE_STROKE_LAYER_ID = "autobahn-route-stroke";
export const ROUTE_SELECTED_SOURCE_ID = "autobahn-route-selected";
export const ROUTE_SELECTED_LAYER_ID = "autobahn-route-selected-stroke";
export const ROUTE_ENDPOINTS_SOURCE_ID = "autobahn-route-endpoints";
export const ROUTE_ORIGIN_LAYER_ID = "autobahn-route-origin";
export const ROUTE_DESTINATION_LAYER_ID = "autobahn-route-destination";
export const FOCUSED_MARKER_SOURCE_ID = "autobahn-focused-marker";
export const FOCUSED_MARKER_RING_LAYER_ID = "autobahn-focused-marker-ring";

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
  readonly routePolyline: PreparedPolyline | null;
  readonly endpoints: PointFeatureCollection<RouteEndpointProperties>;
  readonly markers: MapMarkerFeatureCollections;
  readonly layerCounts: MapLayerCounts;
  readonly camera: MapCameraTarget;
}

function createOverviewCameraTarget(): MapCameraTarget {
  return {
    kind: "center",
    center: [GERMANY_OVERVIEW_CAMERA.center[0], GERMANY_OVERVIEW_CAMERA.center[1]],
    zoom: GERMANY_OVERVIEW_CAMERA.zoom,
  };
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
  const validPoints: GeoPoint[] = [];
  const coordinates: LngLatTuple[] = [];
  const builtMarkers = buildMapMarkerCollections(plan);

  for (const point of plan.route.geometry) {
    const tuple = bounds.addGeoPoint(point);
    if (tuple) {
      validPoints.push(point);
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

  const endpointFeatures: Array<PointFeature<RouteEndpointProperties>> = [];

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
    routePolyline: validPoints.length >= 2 ? preparePolyline(validPoints) : null,
    endpoints: {
      type: "FeatureCollection",
      features: endpointFeatures,
    },
    markers: builtMarkers.collections,
    layerCounts: builtMarkers.counts,
    camera: bounds.toCameraTarget(),
  };
}

function buildCorridorRouteFeatures(
  plan: TripPlanResponse,
  bounds: BoundsAccumulator,
): GeoJSON.FeatureCollection<GeoJSON.LineString> {
  const rawSegments: ReadonlyArray<readonly GeoPoint[]> =
    plan.route.geometrySegments && plan.route.geometrySegments.length > 0
      ? plan.route.geometrySegments
      : plan.route.geometry.length >= 2
        ? [plan.route.geometry]
        : [];

  const features: Array<GeoJSON.Feature<GeoJSON.LineString>> = [];

  for (const segment of rawSegments) {
    const coordinates: LngLatTuple[] = [];
    for (const point of segment) {
      const tuple = bounds.addGeoPoint(point);
      if (tuple) {
        coordinates.push(tuple);
      }
    }

    if (coordinates.length >= 2) {
      features.push({
        type: "Feature",
        properties: {},
        geometry: {
          type: "LineString",
          coordinates,
        },
      });
    }
  }

  return {
    type: "FeatureCollection",
    features,
  };
}

function prepareCorridorPlan(plan: TripPlanResponse): PreparedMapPlan {
  const bounds = new BoundsAccumulator();
  const builtMarkers = buildMapMarkerCollections(plan);
  const route = buildCorridorRouteFeatures(plan, bounds);

  for (const key of MAP_LAYER_KEYS) {
    for (const feature of builtMarkers.collections[key].features) {
      bounds.addTuple(feature.geometry.coordinates);
    }
  }

  return {
    route,
    routePolyline: null,
    endpoints: createEmptyFeatureCollection<PointGeometry, RouteEndpointProperties>(),
    markers: builtMarkers.collections,
    layerCounts: builtMarkers.counts,
    camera: bounds.toCameraTarget(),
  };
}

export function prepareMapPlan(plan: TripPlanResponse | null): PreparedMapPlan {
  if (plan === null) {
    return {
      route: createEmptyFeatureCollection<GeoJSON.LineString>(),
      routePolyline: null,
      endpoints: createEmptyFeatureCollection<PointGeometry, RouteEndpointProperties>(),
      markers: createEmptyMapMarkerCollections(),
      layerCounts: EMPTY_MAP_LAYER_COUNTS,
      camera: createOverviewCameraTarget(),
    };
  }

  return plan.route.mode === "trip" ? prepareTripPlan(plan) : prepareCorridorPlan(plan);
}

export interface SelectedRouteSegmentProperties {
  readonly kind: MapFocusKind;
  readonly id: string;
}

export interface FocusedMarkerProperties {
  readonly kind: MapFocusKind;
  readonly id: string;
}

const SELECTED_SEGMENT_MIN_HALF_WINDOW_KM = 2;
const SELECTED_SEGMENT_MAX_HALF_WINDOW_KM = 18;
const SELECTED_SEGMENT_ROUTE_FRACTION = 0.04;
const SELECTED_SEGMENT_MAX_FRACTION = 0.25;
const SLICE_EPSILON_KM = 1e-6;
const NON_NEGATIVE_INTEGER_PATTERN = /^\d+$/;

function resolveBoundedSliceRange(centerKm: number, totalKm: number): readonly [number, number] {
  const halfWindowKm = Math.min(
    Math.max(totalKm * SELECTED_SEGMENT_ROUTE_FRACTION, SELECTED_SEGMENT_MIN_HALF_WINDOW_KM),
    SELECTED_SEGMENT_MAX_HALF_WINDOW_KM,
    totalKm * SELECTED_SEGMENT_MAX_FRACTION,
  );
  return [Math.max(0, centerKm - halfWindowKm), Math.min(totalKm, centerKm + halfWindowKm)];
}

function resolveWaypointProgressKm(
  plan: TripPlanResponse,
  index: number,
  preparedPolyline: PreparedPolyline,
  totalKm: number,
): number | null {
  const waypoint = plan.route.waypoints[index];
  if (!waypoint) {
    return null;
  }
  if (isValidGeoPoint(waypoint.point)) {
    return preparedPolyline.project(waypoint.point).routeProgressKm;
  }
  if (Number.isFinite(waypoint.distanceFromStartKm) && waypoint.distanceFromStartKm >= 0) {
    return Math.min(totalKm, waypoint.distanceFromStartKm);
  }
  return null;
}

function resolveWeatherSliceRange(
  plan: TripPlanResponse,
  focusedItem: Extract<MapFocusTarget, { readonly kind: "weather_segment" }>,
  preparedPolyline: PreparedPolyline,
  totalKm: number,
): readonly [number, number] | null {
  const weatherList = plan.intelligence.weatherAlongRoute;
  const matchedIndex = weatherList.findIndex(
    (segment) => String(segment.waypointIndex) === focusedItem.id,
  );
  const matchedSegment = matchedIndex >= 0 ? weatherList[matchedIndex] : undefined;
  const parsedIdIndex = NON_NEGATIVE_INTEGER_PATTERN.test(focusedItem.id)
    ? Number(focusedItem.id)
    : null;
  const waypointIndex = matchedSegment?.waypointIndex ?? parsedIdIndex;

  if (waypointIndex === null) {
    return null;
  }

  let prevKm: number | null = null;
  let currKm: number | null = null;
  let nextKm: number | null = null;

  if (Number.isInteger(waypointIndex) && waypointIndex >= 0 && plan.route.waypoints.length > 0) {
    currKm = resolveWaypointProgressKm(plan, waypointIndex, preparedPolyline, totalKm);
    prevKm = resolveWaypointProgressKm(plan, waypointIndex - 1, preparedPolyline, totalKm);
    nextKm = resolveWaypointProgressKm(plan, waypointIndex + 1, preparedPolyline, totalKm);
  }

  if (currKm === null && matchedIndex >= 0) {
    const projectWeather = (idx: number): number | null => {
      const seg = weatherList[idx];
      if (!seg || !isValidGeoPoint(seg.point)) {
        return null;
      }
      return preparedPolyline.project(seg.point).routeProgressKm;
    };
    currKm = projectWeather(matchedIndex);
    prevKm = projectWeather(matchedIndex - 1);
    nextKm = projectWeather(matchedIndex + 1);
  }

  if (currKm === null) {
    if (!isValidGeoPoint(focusedItem.point)) {
      return null;
    }
    currKm = preparedPolyline.project(focusedItem.point).routeProgressKm;
  }

  const validPrev = prevKm !== null && prevKm <= currKm ? prevKm : null;
  const validNext = nextKm !== null && nextKm >= currKm ? nextKm : null;

  if (validPrev !== null || validNext !== null) {
    const startKm = validPrev !== null ? (validPrev + currKm) / 2 : currKm;
    const endKm = validNext !== null ? (currKm + validNext) / 2 : currKm;
    if (endKm - startKm > SLICE_EPSILON_KM) {
      return [startKm, endKm];
    }
  }

  return resolveBoundedSliceRange(currKm, totalKm);
}

function resolveRoutePolyline(
  plan: TripPlanResponse,
  cachedPolyline: PreparedPolyline | null | undefined,
): PreparedPolyline | null {
  if (cachedPolyline !== undefined) {
    return cachedPolyline;
  }
  const validPoints = plan.route.geometry.filter((point) => isValidGeoPoint(point));
  return validPoints.length >= 2 ? preparePolyline(validPoints) : null;
}

export function buildSelectedRouteSegment(
  plan: TripPlanResponse | null,
  focusedItem: MapFocusTarget | null,
  cachedRoutePolyline?: PreparedPolyline | null,
): GeoJSON.FeatureCollection<GeoJSON.LineString, SelectedRouteSegmentProperties> {
  if (plan === null || focusedItem === null || plan.route.mode !== "trip") {
    return createEmptyFeatureCollection<GeoJSON.LineString, SelectedRouteSegmentProperties>();
  }

  const preparedPolyline = resolveRoutePolyline(plan, cachedRoutePolyline);
  if (preparedPolyline === null || preparedPolyline.totalLengthKm <= SLICE_EPSILON_KM) {
    return createEmptyFeatureCollection<GeoJSON.LineString, SelectedRouteSegmentProperties>();
  }

  const totalKm = preparedPolyline.totalLengthKm;
  let sliceRange: readonly [number, number] | null;

  if (focusedItem.kind === "weather_segment") {
    sliceRange = resolveWeatherSliceRange(plan, focusedItem, preparedPolyline, totalKm);
  } else {
    if (!isValidGeoPoint(focusedItem.point)) {
      return createEmptyFeatureCollection<GeoJSON.LineString, SelectedRouteSegmentProperties>();
    }
    const centerKm = preparedPolyline.project(focusedItem.point).routeProgressKm;
    sliceRange = resolveBoundedSliceRange(centerKm, totalKm);
  }

  if (!sliceRange) {
    return createEmptyFeatureCollection<GeoJSON.LineString, SelectedRouteSegmentProperties>();
  }

  const slicedPoints = preparedPolyline.sliceByKm(sliceRange[0], sliceRange[1]);
  if (slicedPoints.length < 2) {
    return createEmptyFeatureCollection<GeoJSON.LineString, SelectedRouteSegmentProperties>();
  }

  return {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        properties: {
          kind: focusedItem.kind,
          id: focusedItem.id,
        },
        geometry: {
          type: "LineString",
          coordinates: slicedPoints.map((point): LngLatTuple => [point.lon, point.lat]),
        },
      },
    ],
  };
}

export function buildFocusedMarkerFeatureCollection(
  focusedItem: MapFocusTarget | null,
): PointFeatureCollection<FocusedMarkerProperties> {
  if (focusedItem === null) {
    return createEmptyFeatureCollection<PointGeometry, FocusedMarkerProperties>();
  }
  const coordinates = toLngLat(focusedItem.point);
  if (!coordinates) {
    return createEmptyFeatureCollection<PointGeometry, FocusedMarkerProperties>();
  }
  return {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        geometry: {
          type: "Point",
          coordinates,
        },
        properties: {
          kind: focusedItem.kind,
          id: focusedItem.id,
        },
      },
    ],
  };
}
