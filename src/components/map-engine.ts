"use client";

import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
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

export interface AutobahnMapEngine {
  syncPlan(plan: TripPlanResponse | null): void;
  destroy(): void;
}

export interface CreateMapEngineOptions {
  readonly container: HTMLElement;
  readonly signal: AbortSignal;
  readonly onFatalError?: () => void;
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
  let hadActivePlan = false;
  let resizeObserver: ResizeObserver | null = null;

  const applyPlanToMap = (plan: TripPlanResponse | null) => {
    if (destroyed || !styleReady) {
      return;
    }

    const prepared = prepareMapPlan(plan);
    getGeoJsonSource(map, ROUTE_SOURCE_ID)?.setData(prepared.route);
    getGeoJsonSource(map, ROUTE_ENDPOINTS_SOURCE_ID)?.setData(prepared.endpoints);

    const shouldUpdateCamera = plan !== null || hadActivePlan;
    hadActivePlan = plan !== null;

    if (shouldUpdateCamera) {
      applyCameraTarget(map, container, prepared.camera);
    }
  };

  const initializeLoadedStyle = () => {
    styleReady = true;
    ensureBaseRouteLayers(map);
    applyPlanToMap(pendingPlan);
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
    resizeObserver?.disconnect();
    resizeObserver = null;
    runSafeCleanup(() => map.off("load", handleLoad));
    runSafeCleanup(() => map.off("error", handleError));
    runSafeCleanup(() => map.remove());
  };

  const triggerFatalError = () => {
    if (destroyed) {
      return;
    }
    destroy();
    onFatalError?.();
  };

  const handleLoad = () => {
    if (destroyed) {
      return;
    }
    try {
      initializeLoadedStyle();
    } catch {
      triggerFatalError();
    }
  };

  const handleError = () => {
    if (destroyed || styleReady) {
      return;
    }
    triggerFatalError();
  };

  try {
    map.on("error", handleError);

    if (typeof maplibre.NavigationControl === "function") {
      map.addControl(new maplibre.NavigationControl({ showCompass: false }), "bottom-right");
    }

    if (typeof map.isStyleLoaded === "function" && map.isStyleLoaded()) {
      initializeLoadedStyle();
    } else {
      map.on("load", handleLoad);
    }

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
    destroy,
  };
}
