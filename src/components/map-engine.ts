"use client";

import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import type { TripPlanResponse } from "@/types/trip-plan";
import {
  buildTripEndpointsGeoJson,
  buildTripRouteGeoJson,
  computeMapCameraTarget,
  createDestinationSquareImage,
  createEmptyFeatureCollection,
  DESTINATION_SQUARE_IMAGE_ID,
  GERMANY_OVERVIEW_CAMERA,
  OPENFREEMAP_POSITRON_STYLE_URL,
  ROUTE_CASING_LAYER_ID,
  ROUTE_DESTINATION_LAYER_ID,
  ROUTE_ENDPOINTS_SOURCE_ID,
  ROUTE_FIT_MAX_ZOOM,
  ROUTE_FIT_PADDING,
  ROUTE_ORIGIN_LAYER_ID,
  ROUTE_SOURCE_ID,
  ROUTE_STROKE_LAYER_ID,
  ROUTE_STYLE,
} from "./map-geometry";

export interface AutobahnMapEngine {
  syncPlan(plan: TripPlanResponse | null): void;
  resize(): void;
  destroy(): void;
}

export interface CreateMapEngineOptions {
  readonly container: HTMLElement;
  readonly signal: AbortSignal;
}

const CAMERA_ANIMATION_DURATION_MS = 600;

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function resolveFitPadding(container: HTMLElement): {
  top: number;
  right: number;
  bottom: number;
  left: number;
} {
  const width = container.clientWidth;
  const height = container.clientHeight;
  if (width <= 0 || height <= 0) {
    return { ...ROUTE_FIT_PADDING };
  }

  const maxHorizontal = Math.max(0, Math.floor((width - 40) / 2));
  const maxVertical = Math.max(0, Math.floor((height - 40) / 2));

  return {
    top: Math.min(ROUTE_FIT_PADDING.top, maxVertical),
    right: Math.min(ROUTE_FIT_PADDING.right, maxHorizontal),
    bottom: Math.min(ROUTE_FIT_PADDING.bottom, maxVertical),
    left: Math.min(ROUTE_FIT_PADDING.left, maxHorizontal),
  };
}

function getGeoJsonSource(map: MapLibreMap, sourceId: string): GeoJSONSource | null {
  const source = map.getSource(sourceId);
  if (!source || typeof (source as GeoJSONSource).setData !== "function") {
    return null;
  }
  return source as GeoJSONSource;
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

export async function createMapEngine({
  container,
  signal,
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

  if (typeof maplibre.NavigationControl === "function") {
    try {
      map.addControl(new maplibre.NavigationControl({ showCompass: false }), "bottom-right");
    } catch {
      // Non-fatal if control attachment fails
    }
  }

  let destroyed = false;
  let styleReady = false;
  let pendingPlan: TripPlanResponse | null = null;
  let hadActivePlan = false;

  const applyPlanToMap = (plan: TripPlanResponse | null) => {
    if (destroyed || !styleReady) {
      return;
    }

    ensureBaseRouteLayers(map);

    const routeSource = getGeoJsonSource(map, ROUTE_SOURCE_ID);
    const endpointsSource = getGeoJsonSource(map, ROUTE_ENDPOINTS_SOURCE_ID);

    if (plan === null) {
      routeSource?.setData(createEmptyFeatureCollection<GeoJSON.LineString>());
      endpointsSource?.setData(createEmptyFeatureCollection<GeoJSON.Point>());
      if (hadActivePlan) {
        hadActivePlan = false;
        try {
          map.easeTo({
            center: [GERMANY_OVERVIEW_CAMERA.center[0], GERMANY_OVERVIEW_CAMERA.center[1]],
            zoom: GERMANY_OVERVIEW_CAMERA.zoom,
            duration: prefersReducedMotion() ? 0 : CAMERA_ANIMATION_DURATION_MS,
          });
        } catch {
          // Guard against transient viewport states
        }
      }
      return;
    }

    hadActivePlan = true;
    routeSource?.setData(buildTripRouteGeoJson(plan));
    endpointsSource?.setData(buildTripEndpointsGeoJson(plan));

    const cameraTarget = computeMapCameraTarget(plan);
    const duration = prefersReducedMotion() ? 0 : CAMERA_ANIMATION_DURATION_MS;

    if (cameraTarget.kind === "bounds") {
      try {
        map.fitBounds(cameraTarget.bounds, {
          padding: resolveFitPadding(container),
          maxZoom: ROUTE_FIT_MAX_ZOOM,
          duration,
        });
      } catch {
        // Guard against transient zero-size viewport layout states
      }
    } else {
      try {
        map.easeTo({
          center: [cameraTarget.center[0], cameraTarget.center[1]],
          zoom: cameraTarget.zoom,
          duration,
        });
      } catch {
        // Guard against transient viewport states
      }
    }
  };

  const handleLoad = () => {
    if (destroyed) {
      return;
    }
    styleReady = true;
    ensureBaseRouteLayers(map);
    applyPlanToMap(pendingPlan);
  };

  if (typeof map.isStyleLoaded === "function" && map.isStyleLoaded()) {
    handleLoad();
  } else {
    map.on("load", handleLoad);
  }

  let resizeObserver: ResizeObserver | null = null;
  if (typeof ResizeObserver !== "undefined") {
    resizeObserver = new ResizeObserver(() => {
      if (destroyed) {
        return;
      }
      try {
        map.resize();
      } catch {
        // Ignore resize errors on detached canvas
      }
    });
    resizeObserver.observe(container);
  }

  const destroy = () => {
    if (destroyed) {
      return;
    }
    destroyed = true;
    resizeObserver?.disconnect();
    resizeObserver = null;
    try {
      map.off("load", handleLoad);
      map.remove();
    } catch {
      // Ignore cleanup errors during teardown
    }
  };

  if (signal.aborted) {
    destroy();
    return null;
  }

  return {
    syncPlan(plan) {
      pendingPlan = plan;
      if (styleReady) {
        applyPlanToMap(plan);
      }
    },
    resize() {
      if (!destroyed) {
        map.resize();
      }
    },
    destroy,
  };
}
