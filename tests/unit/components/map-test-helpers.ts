import { act, createElement } from "react";
import { vi } from "vitest";
import { AppShell } from "@/components/AppShell";
import type { MapFocusKind, TripDraftState } from "@/components/app-shell-types";
import type { TripPlanResponse } from "@/types/trip-plan";
import {
  createMockMapInstance,
  type MapLibreMockState,
  type MockMapInstance,
} from "./maplibre-mock";
import { createSampleTripResponse, type ComponentTestHarness } from "./test-helpers";

export function createMapLibreModuleMock(getState: () => MapLibreMockState) {
  return {
    Map: vi.fn((options: Record<string, unknown>) => {
      const state = getState();
      if (state.shouldThrowOnCreate) {
        throw state.createError;
      }
      return createMockMapInstance(options, state);
    }),
    NavigationControl: vi.fn((options?: Record<string, unknown>) => ({
      kind: "NavigationControl",
      options,
    })),
    setWorkerUrl: vi.fn((url: string) => {
      getState().workerUrls.push(url);
    }),
  };
}

export async function flushAsyncImports(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

export function stubMatchMedia(matcher: (query: string) => boolean): void {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches: matcher(query),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
}

export function stubResizeObserver(): void {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
}

export function createMockMarkerFeature(
  layerId: string,
  kind: MapFocusKind,
  id: string,
  coordinates: [number, number],
) {
  return {
    type: "Feature" as const,
    layer: { id: layerId },
    geometry: { type: "Point" as const, coordinates },
    properties: { kind, id },
  };
}

export async function mountReadyAppShell(
  harness: ComponentTestHarness,
  mockState: MapLibreMockState,
  plan: TripPlanResponse,
  options: {
    readonly emitStyleLoad?: boolean;
    readonly initialTripDraft?: TripDraftState;
  } = {},
): Promise<MockMapInstance> {
  harness.render(
    createElement(AppShell, {
      initialRequestState: { status: "ready", plan },
      ...(options.initialTripDraft ? { initialTripDraft: options.initialTripDraft } : {}),
    }),
  );
  await flushAsyncImports();

  const map = mockState.instances[0]!;
  if (options.emitStyleLoad !== false) {
    act(() => {
      map.emit("style.load");
    });
  }
  return map;
}

export function clickMapMarker(
  map: MockMapInstance,
  layerId: string,
  kind: MapFocusKind,
  id: string,
  coordinates: [number, number],
  point: { readonly x: number; readonly y: number } = { x: 100, y: 100 },
): void {
  map.queryRenderedFeatures.mockReturnValueOnce([
    createMockMarkerFeature(layerId, kind, id, coordinates),
  ]);
  act(() => {
    map.emit("click", { point });
  });
}

export function createRichTripPlan(
  vehicleType: "e10" | "e5" | "diesel" | "ev" = "e10",
): TripPlanResponse {
  return createSampleTripResponse({
    route: {
      mode: "trip",
      departureIso: "2026-11-15T14:30:00Z",
      distanceKm: 412,
      durationMinutes: 250,
      origin: { label: "München", point: { lat: 48.1351, lon: 11.582 } },
      destination: { label: "Frankfurt am Main", point: { lat: 50.1109, lon: 8.6821 } },
      geometry: [
        { lat: 48.1351, lon: 11.582 },
        { lat: 49.4521, lon: 11.0767 },
        { lat: 50.1109, lon: 8.6821 },
      ],
      autobahnIds: ["A9", "A3"],
      waypoints: [],
      statesCrossed: ["BY", "HE"],
    },
    autobahn: {
      roadsQueried: ["A9", "A3"],
      closures: [
        {
          id: "cl-1",
          roadId: "A3",
          kind: "closure",
          title: "Closure near Frankfurt",
          description: [],
          point: { lat: 50.05, lon: 8.57 },
          isBlocked: true,
        },
        {
          id: "cl-bad",
          roadId: "A3",
          kind: "closure",
          title: "Invalid coord closure",
          description: [],
          point: { lat: Number.NaN, lon: 8.5 },
          isBlocked: true,
        },
      ],
      warnings: [
        {
          id: "wa-1",
          roadId: "A3",
          kind: "warning",
          title: "Congestion near Aschaffenburg",
          description: [],
          point: { lat: 49.97, lon: 9.15 },
          isBlocked: false,
        },
        {
          id: "wa-2",
          roadId: "A9",
          kind: "warning",
          title: "Debris near Ingolstadt",
          description: [],
          point: { lat: 48.76, lon: 11.42 },
          isBlocked: false,
        },
      ],
      roadworks: [
        {
          id: "rw-1",
          roadId: "A3",
          kind: "roadwork",
          title: "Bridge work Würzburg",
          description: [],
          point: { lat: 49.77, lon: 9.94 },
          isBlocked: false,
        },
        {
          id: "rw-2",
          roadId: "A9",
          kind: "roadwork",
          title: "Resurfacing Nürnberg",
          description: [],
          point: { lat: 49.45, lon: 11.08 },
          isBlocked: false,
        },
        {
          id: "rw-3",
          roadId: "A9",
          kind: "roadwork",
          title: "Lane shift Bayreuth",
          description: [],
          point: { lat: 49.94, lon: 11.58 },
          isBlocked: false,
        },
      ],
      parking: [],
      evStations: [],
      degradedSources: [],
    },
    stops: {
      vehicleType,
      isDemoPrices: false,
      fuelStops: [
        {
          id: "fuel-1",
          name: "Aral Autohof",
          brand: "ARAL",
          street: "Industriestr. 1",
          place: "Geiselwind",
          postCode: "96160",
          point: { lat: 49.77, lon: 10.47 },
          priceEur: 1.719,
          fuelType: vehicleType === "ev" ? "e10" : vehicleType,
          isOpen: true,
          distanceFromRouteKm: 0.9,
          routeProgressKm: 210,
          savingsVsRouteAvgCents: 12,
        },
      ],
      evStops: [
        {
          id: "ev-1",
          roadId: "A3",
          title: "Ionity Geiselwind",
          description: ["350 kW HPC"],
          point: { lat: 49.78, lon: 10.48 },
          maxPowerKw: 350,
          distanceFromRouteKm: 0.2,
          routeProgressKm: 212,
        },
        {
          id: "ev-2",
          roadId: "A9",
          title: "EnBW Nürnberg",
          description: ["300 kW HPC"],
          point: { lat: 49.46, lon: 11.09 },
          maxPowerKw: 300,
          distanceFromRouteKm: 0.3,
          routeProgressKm: 150,
        },
      ],
      degradedSources: [],
    },
    intelligence: {
      weatherAlongRoute: [
        {
          waypointIndex: 0,
          point: { lat: 48.1351, lon: 11.582 },
          etaIso: "2026-11-15T14:30:00Z",
          temperatureC: 6,
          precipitationMm: 0,
          windSpeedKmh: 15,
          visibilityM: 10000,
          condition: "cloudy",
          icon: "cloudy",
          hazards: [],
        },
        {
          waypointIndex: 1,
          point: { lat: 49.4521, lon: 11.0767 },
          etaIso: "2026-11-15T16:00:00Z",
          temperatureC: 3,
          precipitationMm: 8.5,
          windSpeedKmh: 55,
          visibilityM: 1200,
          condition: "rain",
          icon: "rain",
          hazards: ["heavy_rain"],
        },
        {
          waypointIndex: 2,
          point: { lat: 50.1109, lon: 8.6821 },
          etaIso: "2026-11-15T18:30:00Z",
          temperatureC: -1,
          precipitationMm: 2.0,
          windSpeedKmh: 40,
          visibilityM: 900,
          condition: "snow",
          icon: "snow",
          hazards: ["ice_risk"],
        },
      ],
      alerts: [],
      holidayAdvisories: [],
      summary: { overallRisk: "high", reasons: ["closures_active", "weather_ice_risk"] },
      degradedSources: [],
    },
  });
}
