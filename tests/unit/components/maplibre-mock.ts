import { vi } from "vitest";

export interface MockSourceRecord {
  readonly id: string;
  readonly spec: Record<string, unknown>;
  data: unknown;
  setData: ReturnType<typeof vi.fn>;
}

export interface MockMapInstance {
  readonly options: Record<string, unknown>;
  readonly workerUrlAtCreate: string | null;
  readonly sources: Map<string, MockSourceRecord>;
  readonly layers: Map<string, Record<string, unknown>>;
  readonly images: Map<string, { image: unknown; options?: unknown }>;
  readonly controls: Array<{ control: unknown; position?: string }>;
  readonly listeners: Map<string, Set<(...args: unknown[]) => void>>;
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
  fitBounds: ReturnType<typeof vi.fn>;
  easeTo: ReturnType<typeof vi.fn>;
  resize: ReturnType<typeof vi.fn>;
  remove: ReturnType<typeof vi.fn>;
  emit: (event: string, payload?: unknown) => void;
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

  const instance: MockMapInstance = {
    options,
    workerUrlAtCreate: state.workerUrls.at(-1) ?? null,
    sources,
    layers,
    images,
    controls,
    listeners,
    styleLoaded: false,
    removed: false,
    on: vi.fn((event: string, handler: (...args: unknown[]) => void) => {
      let bucket = listeners.get(event);
      if (!bucket) {
        bucket = new Set();
        listeners.set(event, bucket);
      }
      bucket.add(handler);
      return instance;
    }),
    off: vi.fn((event: string, handler: (...args: unknown[]) => void) => {
      listeners.get(event)?.delete(handler);
      return instance;
    }),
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
      };
      sources.set(id, record);
      return instance;
    }),
    getSource: vi.fn((id: string) => sources.get(id)),
    addLayer: vi.fn((spec: Record<string, unknown>) => {
      if (typeof spec.id === "string") {
        layers.set(spec.id, spec);
      }
      return instance;
    }),
    getLayer: vi.fn((id: string) => layers.get(id)),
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
  };

  state.configureInstance?.(instance);
  state.instances.push(instance);
  return instance;
}
