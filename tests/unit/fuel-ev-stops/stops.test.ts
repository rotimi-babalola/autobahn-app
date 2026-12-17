import { afterEach, describe, expect, it, vi } from "vitest";
import type { AutobahnFeedResult, AutobahnItem } from "@/modules/autobahn-feed";
import {
  findRouteStops,
  type EvStop,
  type FuelEvStopsResult,
  type FuelStop,
  type VehicleFuelType,
} from "@/modules/fuel-ev-stops";
import type { RouteContext } from "@/modules/route-engine";

const A3_ROUTE_GEOMETRY = [
  { lat: 50.05, lon: 8.57 },
  { lat: 50.01, lon: 8.86 },
  { lat: 49.99, lon: 9.15 },
  { lat: 49.85, lon: 9.55 },
  { lat: 49.76, lon: 9.95 },
];

function createA3TripRoute(overrides?: Partial<RouteContext>): RouteContext {
  return {
    mode: "trip",
    departureIso: "2026-04-15T10:00:00.000Z",
    distanceKm: 105,
    durationMinutes: 70,
    geometry: A3_ROUTE_GEOMETRY,
    autobahnIds: ["A3"],
    waypoints: [
      { point: A3_ROUTE_GEOMETRY[0], distanceFromStartKm: 0, etaIso: "2026-04-15T10:00:00.000Z" },
      {
        point: A3_ROUTE_GEOMETRY[2],
        distanceFromStartKm: 42.1,
        etaIso: "2026-04-15T10:28:00.000Z",
      },
      { point: A3_ROUTE_GEOMETRY[4], distanceFromStartKm: 105, etaIso: "2026-04-15T11:10:00.000Z" },
    ],
    statesCrossed: ["HE", "BY"],
    ...overrides,
  };
}

function createAutobahnFeed(evStations: AutobahnItem[]): AutobahnFeedResult {
  return {
    roadsQueried: ["A3"],
    roadworks: [],
    closures: [],
    warnings: [],
    webcams: [],
    parking: [],
    evStations,
    degradedSources: [],
  };
}

function createEvStation(overrides: Partial<AutobahnItem> & { id: string }): AutobahnItem {
  return {
    roadId: "A3",
    kind: "ev_charging",
    title: "Raststätte",
    description: ["CCS 150 kW"],
    point: { lat: 50.01, lon: 8.86 },
    isBlocked: false,
    ...overrides,
  };
}

describe("fuel-ev-stops — EV mode", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("projects unblocked motorway EV stations in trip progression order with zero Tankerkönig calls", async () => {
    vi.stubEnv("TANKERKOENIG_API_KEY", undefined);
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);

    const feed = createAutobahnFeed([
      createEvStation({
        id: "ev-a3-wuerzburg",
        title: "Raststätte Würzburg Nord",
        subtitle: "Ionity / EnBW Schnellladepark",
        description: ["Betreiber: EnBW", "CCS 300 kW"],
        point: { lat: 49.765, lon: 9.935 },
        maxPowerKw: 300,
      }),
      createEvStation({
        id: "ev-a3-weiskirchen",
        title: "Raststätte Weiskirchen Süd",
        description: ["Schnellladung: 150,5 kW DC"],
        point: { lat: 50.032, lon: 8.75 },
        maxPowerKw: 150.5,
      }),
      createEvStation({
        id: "ev-a3-marktheidenfeld",
        title: "Autohof Marktheidenfeld",
        description: ["24h zugänglich"],
        point: { lat: 49.852, lon: 9.548 },
      }),
    ]);

    const vehicleType: VehicleFuelType = "ev";
    const result: FuelEvStopsResult = await findRouteStops(createA3TripRoute(), feed, vehicleType);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.vehicleType).toBe("ev");
    expect(result.isDemoPrices).toBe(false);
    expect(result.routeAveragePriceEur).toBeUndefined();
    expect(result.fuelStops).toEqual([] satisfies FuelStop[]);
    expect(result.degradedSources).toEqual([]);

    const ids = result.evStops.map((stop: EvStop) => stop.id);
    expect(ids).toEqual(["ev-a3-weiskirchen", "ev-a3-marktheidenfeld", "ev-a3-wuerzburg"]);

    expect(result.evStops[0]).toEqual({
      id: "ev-a3-weiskirchen",
      roadId: "A3",
      title: "Raststätte Weiskirchen Süd",
      description: ["Schnellladung: 150,5 kW DC"],
      point: { lat: 50.032, lon: 8.75 },
      maxPowerKw: 150.5,
      distanceFromRouteKm: 0.7,
      routeProgressKm: 13,
    });
    expect("subtitle" in result.evStops[0]).toBe(false);
    expect("maxPowerKw" in result.evStops[1]).toBe(false);
    expect(result.evStops[2].subtitle).toBe("Ionity / EnBW Schnellladepark");
    expect(result.evStops[2].routeProgressKm).toBeGreaterThan(result.evStops[1].routeProgressKm);
    expect(result.evStops[1].routeProgressKm).toBeGreaterThan(result.evStops[0].routeProgressKm);
  });

  it("filters blocked or invalid EV stations, deduplicates by id keeping closer projection, and breaks progress ties by maxPowerKw descending", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);

    const sharedPoint = { lat: 50.01, lon: 8.86 };
    const feed = createAutobahnFeed([
      createEvStation({
        id: "ev-blocked",
        title: "Blocked Charger",
        point: sharedPoint,
        isBlocked: true,
        maxPowerKw: 350,
      }),
      createEvStation({
        id: "ev-invalid-coord",
        title: "Invalid Coord Charger",
        point: { lat: 95, lon: 8.86 },
        maxPowerKw: 300,
      }),
      createEvStation({
        id: "   ",
        title: "Blank ID Charger",
        point: sharedPoint,
      }),
      createEvStation({
        id: "ev-tie-unspecified",
        title: "Unspecified Power Charger",
        point: sharedPoint,
        maxPowerKw: 0,
      }),
      createEvStation({
        id: "ev-tie-150",
        title: "150 kW Charger",
        point: sharedPoint,
        maxPowerKw: 150,
      }),
      createEvStation({
        id: "ev-tie-300",
        title: "300 kW HPC Hub",
        point: sharedPoint,
        maxPowerKw: 300,
      }),
      createEvStation({
        id: "ev-dup",
        title: "Duplicate Farther",
        point: { lat: 50.04, lon: 9.15 },
        maxPowerKw: 150,
      }),
      createEvStation({
        id: "ev-dup",
        title: "Duplicate Closer",
        point: { lat: 49.992, lon: 9.15 },
        maxPowerKw: 150,
      }),
    ]);

    const result = await findRouteStops(createA3TripRoute(), feed, "ev");

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.evStops.map((stop) => stop.id)).toEqual([
      "ev-tie-300",
      "ev-tie-150",
      "ev-tie-unspecified",
      "ev-dup",
    ]);
    expect(result.evStops[3].title).toBe("Duplicate Closer");
    expect(result.evStops[3].distanceFromRouteKm).toBe(0.2);
    expect("maxPowerKw" in result.evStops[2]).toBe(false);
  });

  it("ranks EV stations by maxPowerKw descending with finite zeroed distances in Corridor Explorer mode", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);

    const corridorRoute: RouteContext = {
      mode: "corridor",
      departureIso: "2026-04-15T10:00:00.000Z",
      distanceKm: 0,
      durationMinutes: 0,
      geometry: [],
      autobahnIds: ["A3"],
      waypoints: [],
      statesCrossed: [],
    };

    const feed = createAutobahnFeed([
      createEvStation({
        id: "ev-corridor-no-power",
        title: "Autohof Marktheidenfeld",
        point: { lat: 49.852, lon: 9.548 },
      }),
      createEvStation({
        id: "ev-corridor-150",
        title: "Raststätte Weiskirchen Süd",
        point: { lat: 50.032, lon: 8.75 },
        maxPowerKw: 150.5,
      }),
      createEvStation({
        id: "ev-corridor-350",
        title: "Raststätte Donautal Ost",
        point: { lat: 48.57, lon: 13.42 },
        maxPowerKw: 350,
      }),
      createEvStation({
        id: "ev-corridor-300",
        title: "Raststätte Würzburg Nord",
        point: { lat: 49.765, lon: 9.935 },
        maxPowerKw: 300,
      }),
      createEvStation({
        id: "ev-corridor-300",
        title: "Duplicate Ignored In Corridor Mode",
        point: { lat: 49.766, lon: 9.936 },
        maxPowerKw: 50,
      }),
      createEvStation({
        id: "ev-corridor-blocked",
        title: "Blocked 400 kW",
        point: { lat: 49.9, lon: 9.3 },
        maxPowerKw: 400,
        isBlocked: true,
      }),
    ]);

    const result = await findRouteStops(corridorRoute, feed, "ev");

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.isDemoPrices).toBe(false);
    expect(result.evStops.map((stop) => stop.id)).toEqual([
      "ev-corridor-350",
      "ev-corridor-300",
      "ev-corridor-150",
      "ev-corridor-no-power",
    ]);
    expect(result.evStops[1].title).toBe("Raststätte Würzburg Nord");
    for (const stop of result.evStops) {
      expect(stop.distanceFromRouteKm).toBe(0);
      expect(stop.routeProgressKm).toBe(0);
      expect(Number.isFinite(stop.distanceFromRouteKm)).toBe(true);
      expect(Number.isFinite(stop.routeProgressKm)).toBe(true);
    }
  });

  it("falls back to route waypoints when trip geometry is empty and copies station descriptions defensively", async () => {
    const description = ["CCS 300 kW"];
    const feed = createAutobahnFeed([
      createEvStation({
        id: "ev-wp-only",
        description,
        point: { lat: 49.99, lon: 9.15 },
        maxPowerKw: 300,
      }),
    ]);

    const result = await findRouteStops(createA3TripRoute({ geometry: [] }), feed, "ev");
    description.push("mutated");

    expect(result.evStops).toHaveLength(1);
    expect(result.evStops[0].distanceFromRouteKm).toBe(0);
    expect(result.evStops[0].routeProgressKm).toBeGreaterThan(40);
    expect(result.evStops[0].description).toEqual(["CCS 300 kW"]);
  });

  it("breaks equal progress and power ties by distance ascending then id ascending, and handles empty trip polylines safely", async () => {
    const emptyPolylineRoute = createA3TripRoute({ geometry: [], waypoints: [] });
    const emptyPolylineFeed = createAutobahnFeed([
      createEvStation({ id: "ev-b", point: { lat: 50.01, lon: 8.86 }, maxPowerKw: 150 }),
      createEvStation({ id: "ev-a", point: { lat: 49.99, lon: 9.15 }, maxPowerKw: 150 }),
    ]);

    const emptyPolylineResult = await findRouteStops(emptyPolylineRoute, emptyPolylineFeed, "ev");
    expect(emptyPolylineResult.evStops.map((stop) => stop.id)).toEqual(["ev-a", "ev-b"]);
    expect(emptyPolylineResult.evStops[0].distanceFromRouteKm).toBe(0);
    expect(emptyPolylineResult.evStops[0].routeProgressKm).toBe(0);

    const tieRoute = createA3TripRoute({
      geometry: [
        { lat: 50.0, lon: 8.0 },
        { lat: 50.0, lon: 9.0 },
      ],
    });
    const tieFeed = createAutobahnFeed([
      createEvStation({ id: "ev-far", point: { lat: 50.0, lon: 7.95 }, maxPowerKw: 150 }),
      createEvStation({ id: "ev-near-b", point: { lat: 50.0, lon: 7.99 }, maxPowerKw: 150 }),
      createEvStation({ id: "ev-near-a", point: { lat: 50.0, lon: 7.99 }, maxPowerKw: 150 }),
    ]);

    const tieResult = await findRouteStops(tieRoute, tieFeed, "ev");
    expect(tieResult.evStops.map((stop) => stop.id)).toEqual(["ev-near-a", "ev-near-b", "ev-far"]);
  });

  it("returns an empty typed placeholder result for combustion fuel types before Tankerkönig integration", async () => {
    const result = await findRouteStops(createA3TripRoute(), createAutobahnFeed([]), "e10");

    expect(result).toEqual({
      vehicleType: "e10",
      isDemoPrices: false,
      fuelStops: [],
      evStops: [],
      degradedSources: [],
    });
  });

  it("rejects execution and module evaluation in a browser runtime", async () => {
    vi.stubGlobal("window", {});

    await expect(findRouteStops(createA3TripRoute(), createAutobahnFeed([]), "ev")).rejects.toThrow(
      /server-only|browser/i,
    );

    vi.resetModules();
    await expect(import("@/modules/fuel-ev-stops")).rejects.toThrow(/server-only|browser/i);
  });
});
