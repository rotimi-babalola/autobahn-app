import { vi } from "vitest";

export interface MockSourceRecord {
  readonly id: string;
  readonly spec: Record<string, unknown>;
  data: unknown;
  setData: ReturnType<typeof vi.fn>;
  getClusterExpansionZoom: ReturnType<typeof vi.fn>;
}

export interface MockMapInstance {
  readonly options: Record<string, unknown>;
  readonly workerUrlAtCreate: string | null;
  readonly sources: Map<string, MockSourceRecord>;
  readonly layers: Map<string, Record<string, unknown>>;
  readonly images: Map<string, { image: unknown; options?: unknown }>;
  readonly controls: Array<{ control: unknown; position?: string }>;
  readonly listeners: Map<string, Set<(...args: unknown[]) => void>>;
  readonly layerListeners: Map<string, Set<(...args: unknown[]) => void>>;
  readonly canvas: { style: { cursor: string } };
  styleLoaded: boolean;
  removed: boolean;
  on: ReturnType<typeof vi.fn>;
  off: ReturnType<typeof vi.fn>;
  isStyleLoaded: ReturnType<typeof vi.fn>;
  addControl: ReturnType<typeof vi.fn>;
  addImage: ReturnType<typeof vi.fn>;
  hasImage: ReturnType<typeof vi.fn>;
  addSource: ReturnType<typeof vi.fn>;
  getSource: ReturnType<typeof vi.fn>;
  addLayer: ReturnType<typeof vi.fn>;
  getLayer: ReturnType<typeof vi.fn>;
  setLayoutProperty: ReturnType<typeof vi.fn>;
  getCanvas: ReturnType<typeof vi.fn>;
  getZoom: ReturnType<typeof vi.fn>;
  queryRenderedFeatures: ReturnType<typeof vi.fn>;
  fitBounds: ReturnType<typeof vi.fn>;
  easeTo: ReturnType<typeof vi.fn>;
  resize: ReturnType<typeof vi.fn>;
  remove: ReturnType<typeof vi.fn>;
  emit: (event: string, payload?: unknown) => void;
  emitLayerEvent: (event: string, layerId: string, payload?: unknown) => void;
}

export interface MapLibreMockState {
  instances: MockMapInstance[];
  workerUrls: string[];
  shouldThrowOnCreate: boolean;
  createError: Error;
  configureInstance: ((instance: MockMapInstance) => void) | null;
  reset: () => void;
}

export function createMapLibreMockState(): MapLibreMockState {
  const state: MapLibreMockState = {
    instances: [],
    workerUrls: [],
    shouldThrowOnCreate: false,
    createError: new Error("Failed to initialize WebGL"),
    configureInstance: null,
    reset() {
      state.instances = [];
      state.workerUrls = [];
      state.shouldThrowOnCreate = false;
      state.createError = new Error("Failed to initialize WebGL");
      state.configureInstance = null;
    },
  };
  return state;
}

export function createMockMapInstance(
  options: Record<string, unknown>,
  state: MapLibreMockState,
): MockMapInstance {
  const sources = new Map<string, MockSourceRecord>();
  const layers = new Map<string, Record<string, unknown>>();
  const images = new Map<string, { image: unknown; options?: unknown }>();
  const controls: Array<{ control: unknown; position?: string }> = [];
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
  const layerListeners = new Map<string, Set<(...args: unknown[]) => void>>();
  const canvas = { style: { cursor: "" } };

  const instance: MockMapInstance = {
    options,
    workerUrlAtCreate: state.workerUrls.at(-1) ?? null,
    sources,
    layers,
    images,
    controls,
    listeners,
    layerListeners,
    canvas,
    styleLoaded: false,
    removed: false,
    on: vi.fn(
      (
        event: string,
        layerIdOrHandler: string | ((...args: unknown[]) => void),
        maybeHandler?: (...args: unknown[]) => void,
      ) => {
        if (typeof layerIdOrHandler === "string" && typeof maybeHandler === "function") {
          const key = `${event}:${layerIdOrHandler}`;
          let bucket = layerListeners.get(key);
          if (!bucket) {
            bucket = new Set();
            layerListeners.set(key, bucket);
          }
          bucket.add(maybeHandler);
          return instance;
        }
        if (typeof layerIdOrHandler === "function") {
          let bucket = listeners.get(event);
          if (!bucket) {
            bucket = new Set();
            listeners.set(event, bucket);
          }
          bucket.add(layerIdOrHandler);
        }
        return instance;
      },
    ),
    off: vi.fn(
      (
        event: string,
        layerIdOrHandler: string | ((...args: unknown[]) => void),
        maybeHandler?: (...args: unknown[]) => void,
      ) => {
        if (typeof layerIdOrHandler === "string" && typeof maybeHandler === "function") {
          layerListeners.get(`${event}:${layerIdOrHandler}`)?.delete(maybeHandler);
          return instance;
        }
        if (typeof layerIdOrHandler === "function") {
          listeners.get(event)?.delete(layerIdOrHandler);
        }
        return instance;
      },
    ),
    isStyleLoaded: vi.fn(() => instance.styleLoaded),
    addControl: vi.fn((control: unknown, position?: string) => {
      controls.push({ control, position });
      return instance;
    }),
    addImage: vi.fn((id: string, image: unknown, imgOptions?: unknown) => {
      images.set(id, { image, options: imgOptions });
      return instance;
    }),
    hasImage: vi.fn((id: string) => images.has(id)),
    addSource: vi.fn((id: string, spec: Record<string, unknown>) => {
      const record: MockSourceRecord = {
        id,
        spec,
        data: spec.data,
        setData: vi.fn((nextData: unknown) => {
          record.data = nextData;
        }),
        getClusterExpansionZoom: vi.fn(async () => 11),
      };
      sources.set(id, record);
      return instance;
    }),
    getSource: vi.fn((id: string) => sources.get(id)),
    addLayer: vi.fn((spec: Record<string, unknown>) => {
      if (typeof spec.id === "string") {
        const clonedLayout =
          typeof spec.layout === "object" && spec.layout !== null
            ? { ...(spec.layout as Record<string, unknown>) }
            : {};
        layers.set(spec.id, { ...spec, layout: clonedLayout });
      }
      return instance;
    }),
    getLayer: vi.fn((id: string) => layers.get(id)),
    setLayoutProperty: vi.fn((layerId: string, name: string, value: unknown) => {
      const layer = layers.get(layerId);
      if (layer) {
        const layout =
          typeof layer.layout === "object" && layer.layout !== null
            ? (layer.layout as Record<string, unknown>)
            : {};
        layout[name] = value;
        layer.layout = layout;
      }
      return instance;
    }),
    getCanvas: vi.fn(() => canvas),
    getZoom: vi.fn(() => (typeof options.zoom === "number" ? options.zoom : 5.5)),
    queryRenderedFeatures: vi.fn(() => []),
    fitBounds: vi.fn(),
    easeTo: vi.fn(),
    resize: vi.fn(),
    remove: vi.fn(() => {
      instance.removed = true;
    }),
    emit: (event: string, payload?: unknown) => {
      if (event === "load" || event === "style.load") {
        instance.styleLoaded = true;
      }
      const handlers = [...(listeners.get(event) ?? [])];
      if (event === "error" && handlers.length === 0) {
        // Mirror MapLibre GL JS Evented.prototype.fire behavior for unhandled "error" events
        const errorToLog =
          typeof payload === "object" && payload !== null && "error" in payload
            ? (payload as { error: unknown }).error
            : payload;
        console.error(errorToLog);
        return;
      }
      for (const handler of handlers) {
        handler(payload);
      }
    },
    emitLayerEvent: (event: string, layerId: string, payload?: unknown) => {
      const handlers = [...(layerListeners.get(`${event}:${layerId}`) ?? [])];
      for (const handler of handlers) {
        handler(payload);
      }
    },
  };

  state.configureInstance?.(instance);
  state.instances.push(instance);
  return instance;
}
