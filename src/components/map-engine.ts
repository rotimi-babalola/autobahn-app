"use client";

import type {
  GeoJSONSource,
  MapEventType,
  MapLayerEventType,
  Map as MapLibreMap,
} from "maplibre-gl";
import type { TripPlanResponse } from "@/types/trip-plan";
import {
  createDestinationSquareImage,
  createEmptyFeatureCollection,
  DESTINATION_SQUARE_IMAGE_ID,
  GERMANY_OVERVIEW_CAMERA,
  MOBILE_BOTTOM_SHEET_CLEARANCE_PX,
  MOBILE_VIEWPORT_BREAKPOINT_PX,
  OPENFREEMAP_POSITRON_STYLE_URL,
  prepareMapPlan,
  ROUTE_CASING_LAYER_ID,
  ROUTE_DESTINATION_LAYER_ID,
  ROUTE_ENDPOINTS_SOURCE_ID,
  ROUTE_FIT_MAX_ZOOM,
  ROUTE_FIT_PADDING,
  ROUTE_ORIGIN_LAYER_ID,
  ROUTE_SOURCE_ID,
  ROUTE_STROKE_LAYER_ID,
  ROUTE_STYLE,
  type MapCameraTarget,
} from "./map-geometry";
import {
  CLUSTERED_MAP_LAYER_KEYS,
  createMarkerIconImages,
  DEFAULT_MAP_LAYER_VISIBILITY,
  getMapLayerMapLibreIds,
  isClusteredMapLayer,
  MAP_CLUSTER_CONFIG,
  MAP_ICON_IDS,
  MAP_LAYER_IDS,
  MAP_LAYER_KEYS,
  MAP_LAYER_RENDER_ORDER,
  MAP_LAYER_SOURCE_IDS,
  MAP_MARKER_COLORS,
  type ClusteredMapLayerKey,
  type MapLayerVisibility,
} from "./map-markers";

export type MapFallbackReason = "webgl" | "style";

export interface AutobahnMapEngine {
  syncPlan(plan: TripPlanResponse | null): void;
  syncLayerVisibility(visibility: MapLayerVisibility): void;
  destroy(): void;
}

export interface CreateMapEngineOptions {
  readonly container: HTMLElement;
  readonly signal: AbortSignal;
  readonly onFatalError?: (reason: MapFallbackReason) => void;
}

const CAMERA_ANIMATION_DURATION_MS = 600;
const MIN_FIT_VIEWPORT_SPAN_PX = 40;

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function isMobileViewport(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  if (typeof window.matchMedia === "function") {
    return window.matchMedia(`(max-width: ${MOBILE_VIEWPORT_BREAKPOINT_PX - 1}px)`).matches;
  }
  return (
    typeof window.innerWidth === "number" &&
    window.innerWidth > 0 &&
    window.innerWidth < MOBILE_VIEWPORT_BREAKPOINT_PX
  );
}

function clampAxisPadding(start: number, end: number, span: number): readonly [number, number] {
  const available = Math.max(0, span - MIN_FIT_VIEWPORT_SPAN_PX);
  const total = start + end;
  if (total <= available) {
    return [start, end];
  }
  if (total === 0 || available === 0) {
    return [0, 0];
  }
  const scale = available / total;
  return [Math.floor(start * scale), Math.floor(end * scale)];
}

function resolveFitPadding(container: HTMLElement): {
  top: number;
  right: number;
  bottom: number;
  left: number;
} {
  const desiredBottom =
    ROUTE_FIT_PADDING.bottom + (isMobileViewport() ? MOBILE_BOTTOM_SHEET_CLEARANCE_PX : 0);
  const width = container.clientWidth;
  const height = container.clientHeight;
  if (width <= 0 || height <= 0) {
    return {
      top: ROUTE_FIT_PADDING.top,
      right: ROUTE_FIT_PADDING.right,
      bottom: desiredBottom,
      left: ROUTE_FIT_PADDING.left,
    };
  }

  const [left, right] = clampAxisPadding(ROUTE_FIT_PADDING.left, ROUTE_FIT_PADDING.right, width);
  const [top, bottom] = clampAxisPadding(ROUTE_FIT_PADDING.top, desiredBottom, height);

  return { top, right, bottom, left };
}

function isGeoJsonSource(source: unknown): source is GeoJSONSource {
  return (
    typeof source === "object" &&
    source !== null &&
    "setData" in source &&
    typeof source.setData === "function"
  );
}

function getGeoJsonSource(map: MapLibreMap, sourceId: string): GeoJSONSource | null {
  const source = map.getSource(sourceId);
  return isGeoJsonSource(source) ? source : null;
}

function ensureBaseRouteLayers(map: MapLibreMap): void {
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

const STATIC_CLUSTERED_ICON_BY_LAYER: Readonly<
  Record<Exclude<ClusteredMapLayerKey, "stops">, string>
> = {
  closures: MAP_ICON_IDS.closure,
  warnings: MAP_ICON_IDS.warning,
  roadworks: MAP_ICON_IDS.roadwork,
};

function ensureMarkerLayers(map: MapLibreMap, visibility: MapLayerVisibility): void {
  const iconImages = createMarkerIconImages();
  for (const [iconId, image] of Object.entries(iconImages)) {
    if (!map.hasImage(iconId)) {
      map.addImage(iconId, image, { pixelRatio: 2 });
    }
  }

  for (const key of MAP_LAYER_RENDER_ORDER) {
    const sourceId = MAP_LAYER_SOURCE_IDS[key];
    const mapVisibility = visibility[key] ? "visible" : "none";

    if (!map.getSource(sourceId)) {
      if (isClusteredMapLayer(key)) {
        map.addSource(sourceId, {
          type: "geojson",
          data: createEmptyFeatureCollection<GeoJSON.Point>(),
          cluster: true,
          clusterMaxZoom: MAP_CLUSTER_CONFIG.maxZoom,
          clusterRadius: MAP_CLUSTER_CONFIG.radius,
        });
      } else {
        map.addSource(sourceId, {
          type: "geojson",
          data: createEmptyFeatureCollection<GeoJSON.Point>(),
          cluster: false,
        });
      }
    }

    if (key === "weather") {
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
      continue;
    }

    const ids = MAP_LAYER_IDS[key];
    const colors = MAP_MARKER_COLORS[key];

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
          "icon-image":
            key === "stops"
              ? ["match", ["get", "kind"], "ev_stop", MAP_ICON_IDS.evStop, MAP_ICON_IDS.fuelStop]
              : STATIC_CLUSTERED_ICON_BY_LAYER[key],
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
}

function applyLayerVisibilityToMap(map: MapLibreMap, visibility: MapLayerVisibility): void {
  for (const key of MAP_LAYER_KEYS) {
    const mapVisibility = visibility[key] ? "visible" : "none";
    for (const layerId of getMapLayerMapLibreIds(key)) {
      if (map.getLayer(layerId)) {
        map.setLayoutProperty(layerId, "visibility", mapVisibility);
      }
    }
  }
}

function setMapCursor(map: MapLibreMap, cursor: string): void {
  try {
    const canvas = map.getCanvas();
    if (canvas?.style) {
      canvas.style.cursor = cursor;
    }
  } catch {
    // Ignore cursor update errors on detached canvas
  }
}

function extractPointCoordinates(geometry: GeoJSON.Geometry | undefined): [number, number] | null {
  if (!geometry || geometry.type !== "Point") {
    return null;
  }
  const [lon, lat] = geometry.coordinates;
  if (typeof lon !== "number" || typeof lat !== "number") {
    return null;
  }
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) {
    return null;
  }
  return [lon, lat];
}

function applyCameraTarget(
  map: MapLibreMap,
  container: HTMLElement,
  cameraTarget: MapCameraTarget,
): void {
  const duration = prefersReducedMotion() ? 0 : CAMERA_ANIMATION_DURATION_MS;

  try {
    if (cameraTarget.kind === "bounds") {
      map.fitBounds(cameraTarget.bounds, {
        padding: resolveFitPadding(container),
        maxZoom: ROUTE_FIT_MAX_ZOOM,
        duration,
      });
    } else {
      map.easeTo({
        center: cameraTarget.center,
        zoom: cameraTarget.zoom,
        duration,
      });
    }
  } catch {
    // Guard against transient zero-size or detached viewport states
  }
}

function isTileOrSourceError(event: unknown): boolean {
  if (typeof event !== "object" || event === null) {
    return false;
  }
  return ("tile" in event && event.tile != null) || ("sourceId" in event && event.sourceId != null);
}

function configureMapLibreWorker(maplibre: typeof import("maplibre-gl")): void {
  if ("setWorkerUrl" in maplibre && typeof maplibre.setWorkerUrl === "function") {
    maplibre.setWorkerUrl(new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).href);
  }
}

export async function createMapEngine({
  container,
  signal,
  onFatalError,
}: CreateMapEngineOptions): Promise<AutobahnMapEngine | null> {
  if (signal.aborted) {
    return null;
  }

  let maplibre: typeof import("maplibre-gl");
  try {
    maplibre = await import("maplibre-gl");
  } catch {
    return null;
  }

  if (signal.aborted) {
    return null;
  }

  let map: MapLibreMap;
  try {
    configureMapLibreWorker(maplibre);
    map = new maplibre.Map({
      container,
      style: OPENFREEMAP_POSITRON_STYLE_URL,
      center: [GERMANY_OVERVIEW_CAMERA.center[0], GERMANY_OVERVIEW_CAMERA.center[1]],
      zoom: GERMANY_OVERVIEW_CAMERA.zoom,
      attributionControl: { compact: true },
    });
  } catch {
    return null;
  }

  let destroyed = false;
  let styleReady = false;
  let pendingPlan: TripPlanResponse | null = null;
  let pendingVisibility: MapLayerVisibility = DEFAULT_MAP_LAYER_VISIBILITY;
  let hadActivePlan = false;
  const cleanups: Array<() => void> = [];

  const addCleanup = (cleanup: () => void) => {
    cleanups.push(cleanup);
  };

  const runSafeCleanup = (cleanup: () => void) => {
    try {
      cleanup();
    } catch {
      // Ignore cleanup errors during teardown
    }
  };

  const destroy = () => {
    if (destroyed) {
      return;
    }
    destroyed = true;
    while (cleanups.length > 0) {
      const cleanup = cleanups.pop();
      if (cleanup) {
        runSafeCleanup(cleanup);
      }
    }
    runSafeCleanup(() => map.remove());
  };

  const triggerFatalError = (reason: MapFallbackReason) => {
    if (destroyed) {
      return;
    }
    destroy();
    onFatalError?.(reason);
  };

  const addMapListener = <T extends keyof MapEventType>(
    event: T,
    listener: (ev: MapEventType[T]) => void,
  ) => {
    map.on(event, listener);
    addCleanup(() => map.off(event, listener));
  };

  const addLayerListener = <T extends keyof MapLayerEventType>(
    event: T,
    layerId: string,
    listener: (ev: MapLayerEventType[T]) => void,
  ) => {
    map.on(event, layerId, listener);
    addCleanup(() => map.off(event, layerId, listener));
  };

  const bindClusterInteractions = () => {
    for (const key of CLUSTERED_MAP_LAYER_KEYS) {
      const clusterLayerId = MAP_LAYER_IDS[key].clusters;
      const sourceId = MAP_LAYER_SOURCE_IDS[key];

      addLayerListener("click", clusterLayerId, (event) => {
        if (destroyed) {
          return;
        }
        const feature =
          event.features?.[0] ??
          (event.point && typeof map.queryRenderedFeatures === "function"
            ? map.queryRenderedFeatures(event.point, { layers: [clusterLayerId] })[0]
            : undefined);

        const clusterId = feature?.properties?.cluster_id;
        const center = extractPointCoordinates(feature?.geometry);
        if (typeof clusterId !== "number" || !Number.isFinite(clusterId) || !center) {
          return;
        }

        const source = getGeoJsonSource(map, sourceId);
        if (!source || typeof source.getClusterExpansionZoom !== "function") {
          return;
        }

        void source
          .getClusterExpansionZoom(clusterId)
          .then((zoom) => {
            if (destroyed || !Number.isFinite(zoom)) {
              return;
            }
            const duration = prefersReducedMotion() ? 0 : CAMERA_ANIMATION_DURATION_MS;
            try {
              map.easeTo({ center, zoom, duration });
            } catch {
              // Guard against transient detached canvas states
            }
          })
          .catch(() => {
            // Absorb stale cluster expansion errors cleanly
          });
      });

      addLayerListener("mouseenter", clusterLayerId, () => {
        if (!destroyed) {
          setMapCursor(map, "pointer");
        }
      });

      addLayerListener("mouseleave", clusterLayerId, () => {
        if (!destroyed) {
          setMapCursor(map, "");
        }
      });
    }
  };

  const applyPlanToMap = (plan: TripPlanResponse | null) => {
    if (destroyed || !styleReady) {
      return;
    }
    if (plan === null && !hadActivePlan) {
      return;
    }

    const prepared = prepareMapPlan(plan);
    getGeoJsonSource(map, ROUTE_SOURCE_ID)?.setData(prepared.route);
    getGeoJsonSource(map, ROUTE_ENDPOINTS_SOURCE_ID)?.setData(prepared.endpoints);
    for (const key of MAP_LAYER_KEYS) {
      getGeoJsonSource(map, MAP_LAYER_SOURCE_IDS[key])?.setData(prepared.markers[key]);
    }

    const shouldUpdateCamera = plan !== null || hadActivePlan;
    hadActivePlan = plan !== null;

    if (shouldUpdateCamera) {
      applyCameraTarget(map, container, prepared.camera);
    }
  };

  const initializeLoadedStyle = () => {
    if (destroyed || styleReady) {
      return;
    }
    styleReady = true;
    ensureBaseRouteLayers(map);
    ensureMarkerLayers(map, pendingVisibility);
    bindClusterInteractions();
    if (pendingPlan !== null) {
      applyPlanToMap(pendingPlan);
    }
  };

  const handleStyleReady = () => {
    if (destroyed || styleReady) {
      return;
    }
    try {
      initializeLoadedStyle();
    } catch {
      triggerFatalError("webgl");
    }
  };

  const handleError = (event: unknown) => {
    if (destroyed || styleReady || isTileOrSourceError(event)) {
      return;
    }
    triggerFatalError("style");
  };

  try {
    addMapListener("error", handleError);

    if (typeof maplibre.NavigationControl === "function") {
      map.addControl(new maplibre.NavigationControl({ showCompass: false }), "bottom-right");
    }

    if (typeof map.isStyleLoaded === "function" && map.isStyleLoaded()) {
      initializeLoadedStyle();
    } else {
      addMapListener("style.load", handleStyleReady);
      addMapListener("load", handleStyleReady);
    }

    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(() => {
        if (destroyed) {
          return;
        }
        try {
          map.resize();
        } catch {
          // Ignore resize errors on detached canvas
        }
      });
      addCleanup(() => observer.disconnect());
      observer.observe(container);
    }
  } catch {
    destroy();
    return null;
  }

  if (destroyed) {
    return null;
  }

  return {
    syncPlan(plan) {
      pendingPlan = plan;
      if (styleReady) {
        applyPlanToMap(plan);
      }
    },
    syncLayerVisibility(visibility) {
      pendingVisibility = visibility;
      if (styleReady && !destroyed) {
        applyLayerVisibilityToMap(map, visibility);
      }
    },
    destroy,
  };
}
