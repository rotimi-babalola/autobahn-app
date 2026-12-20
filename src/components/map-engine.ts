"use client";

import type { GeoJSONSource, MapEventType, Map as MapLibreMap, PointLike } from "maplibre-gl";
import {
  GERMANY_OVERVIEW_CAMERA,
  MOBILE_BOTTOM_SHEET_CLEARANCE_PX,
  MOBILE_VIEWPORT_BREAKPOINT_PX,
  OPENFREEMAP_POSITRON_STYLE_URL,
  prepareMapPlan,
  ROUTE_ENDPOINTS_SOURCE_ID,
  ROUTE_FIT_MAX_ZOOM,
  ROUTE_FIT_PADDING,
  ROUTE_SOURCE_ID,
  type MapCameraTarget,
  type PreparedMapPlan,
} from "./map-geometry";
import {
  applyLayerVisibilityToMap,
  CLUSTER_LAYER_BY_ID,
  ensureBaseRouteLayers,
  ensureMarkerLayers,
  TOP_DOWN_CLUSTER_LAYERS,
  type ClusterLayerMetadata,
} from "./map-layers";
import {
  CLUSTERED_MAP_LAYER_KEYS,
  DEFAULT_MAP_LAYER_VISIBILITY,
  MAP_LAYER_KEYS,
  MAP_LAYER_SOURCE_IDS,
  type ClusteredMapLayerKey,
  type MapLayerVisibility,
} from "./map-markers";

export type MapFallbackReason = "webgl" | "style";

export interface AutobahnMapEngine {
  syncPlan(plan: PreparedMapPlan | null): void;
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

interface TopmostClusterHit {
  readonly layer: ClusterLayerMetadata;
  readonly clusterId: number;
  readonly center: [number, number];
}

function queryTopmostClusterHit(
  map: MapLibreMap,
  point: PointLike | undefined,
  visibility: MapLayerVisibility,
): TopmostClusterHit | null {
  if (!point || typeof map.queryRenderedFeatures !== "function") {
    return null;
  }

  const visibleClusterLayerIds = TOP_DOWN_CLUSTER_LAYERS.filter(
    (entry) => visibility[entry.key] && map.getLayer(entry.clusterLayerId),
  ).map((entry) => entry.clusterLayerId);

  if (visibleClusterLayerIds.length === 0) {
    return null;
  }

  let rendered: ReturnType<MapLibreMap["queryRenderedFeatures"]>;
  try {
    rendered = map.queryRenderedFeatures(point, { layers: visibleClusterLayerIds });
  } catch {
    return null;
  }
  let bestHit: TopmostClusterHit | null = null;

  for (const feature of rendered) {
    const layerId = feature.layer?.id;
    const meta = layerId ? CLUSTER_LAYER_BY_ID.get(layerId) : undefined;
    if (!meta || !visibility[meta.key]) {
      continue;
    }

    const clusterId = feature.properties?.cluster_id;
    const center = extractPointCoordinates(feature.geometry);
    if (typeof clusterId !== "number" || !Number.isFinite(clusterId) || !center) {
      continue;
    }

    if (!bestHit || meta.priority < bestHit.layer.priority) {
      bestHit = { layer: meta, clusterId, center };
    }
  }

  return bestHit;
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
  let pendingPlan: PreparedMapPlan | null = null;
  let pendingVisibility: MapLayerVisibility = DEFAULT_MAP_LAYER_VISIBILITY;
  let hadActivePlan = false;
  let cameraActionId = 0;
  let pendingExpansionLayer: ClusteredMapLayerKey | null = null;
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
    cameraActionId += 1;
    pendingExpansionLayer = null;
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

  const bindClusterInteractions = () => {
    addMapListener("click", (event) => {
      if (destroyed) {
        return;
      }
      const hit = queryTopmostClusterHit(map, event.point, pendingVisibility);
      if (!hit) {
        return;
      }

      const source = getGeoJsonSource(map, hit.layer.sourceId);
      if (!source || typeof source.getClusterExpansionZoom !== "function") {
        return;
      }

      const actionId = ++cameraActionId;
      pendingExpansionLayer = hit.layer.key;

      void source
        .getClusterExpansionZoom(hit.clusterId)
        .then((zoom) => {
          if (
            destroyed ||
            actionId !== cameraActionId ||
            !pendingVisibility[hit.layer.key] ||
            !Number.isFinite(zoom)
          ) {
            return;
          }
          pendingExpansionLayer = null;
          const duration = prefersReducedMotion() ? 0 : CAMERA_ANIMATION_DURATION_MS;
          try {
            map.easeTo({ center: hit.center, zoom, duration });
          } catch {
            // Guard against transient detached canvas states
          }
        })
        .catch(() => {
          if (actionId === cameraActionId) {
            pendingExpansionLayer = null;
          }
        });
    });

    addMapListener("mousemove", (event) => {
      if (destroyed) {
        return;
      }
      const hit = queryTopmostClusterHit(map, event.point, pendingVisibility);
      setMapCursor(map, hit ? "pointer" : "");
    });

    addMapListener("mouseout", () => {
      if (!destroyed) {
        setMapCursor(map, "");
      }
    });
  };

  const applyPlanToMap = (prepared: PreparedMapPlan | null) => {
    if (destroyed || !styleReady) {
      return;
    }
    if (prepared === null && !hadActivePlan) {
      return;
    }

    cameraActionId += 1;
    pendingExpansionLayer = null;

    const effectivePlan = prepared ?? prepareMapPlan(null);
    getGeoJsonSource(map, ROUTE_SOURCE_ID)?.setData(effectivePlan.route);
    getGeoJsonSource(map, ROUTE_ENDPOINTS_SOURCE_ID)?.setData(effectivePlan.endpoints);
    for (const key of MAP_LAYER_KEYS) {
      getGeoJsonSource(map, MAP_LAYER_SOURCE_IDS[key])?.setData(effectivePlan.markers[key]);
    }

    hadActivePlan = prepared !== null;
    applyCameraTarget(map, container, effectivePlan.camera);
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
      if (pendingExpansionLayer !== null && !visibility[pendingExpansionLayer]) {
        cameraActionId += 1;
        pendingExpansionLayer = null;
      }
      if (styleReady && !destroyed) {
        applyLayerVisibilityToMap(map, visibility);
        if (CLUSTERED_MAP_LAYER_KEYS.every((key) => !visibility[key])) {
          setMapCursor(map, "");
        }
      }
    },
    destroy,
  };
}
