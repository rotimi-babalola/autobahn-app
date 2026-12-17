import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearHttpCache, DEFAULT_HTTP_TIMEOUT_MS } from "@/lib/http";
import type { AutobahnFeedResult, AutobahnItem } from "@/modules/autobahn-feed";
import {
  findRouteStops,
  type EvStop,
  type FuelEvStopsResult,
  type FuelStop,
  type VehicleFuelType,
} from "@/modules/fuel-ev-stops";
import type { RouteContext } from "@/modules/route-engine";
import frankfurtFixture from "../../fixtures/tankerkoenig/list-a3-frankfurt.json";
import wuerzburgFixture from "../../fixtures/tankerkoenig/list-a3-wuerzburg.json";
import errorInvalidKeyFixture from "../../fixtures/tankerkoenig/list-error-invalid-key.json";
import { createHangingFetch, getRequestUrl, jsonResponse } from "../helpers/http";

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
  beforeEach(() => {
    clearHttpCache();
  });

  afterEach(() => {
    clearHttpCache();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.useRealTimers();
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

  it("rejects execution and module evaluation in a browser runtime", async () => {
    vi.stubGlobal("window", {});

    await expect(findRouteStops(createA3TripRoute(), createAutobahnFeed([]), "ev")).rejects.toThrow(
      /server-only|browser/i,
    );

    vi.resetModules();
    await expect(import("@/modules/fuel-ev-stops")).rejects.toThrow(/server-only|browser/i);
  });
});

function createLongTripRoute(): RouteContext {
  const geometry = [
    { lat: 50.1, lon: 8.6 },
    { lat: 49.9, lon: 9.0 },
    { lat: 49.6, lon: 9.5 },
    { lat: 49.2, lon: 10.1 },
    { lat: 48.8, lon: 10.7 },
    { lat: 48.3, lon: 11.4 },
    { lat: 48.14, lon: 11.58 },
  ];

  return {
    mode: "trip",
    departureIso: "2026-04-15T10:00:00.000Z",
    distanceKm: 400,
    durationMinutes: 240,
    geometry,
    autobahnIds: ["A3", "A9"],
    waypoints: [
      { point: geometry[0], distanceFromStartKm: 0, etaIso: "2026-04-15T10:00:00.000Z" },
      { point: geometry[1], distanceFromStartKm: 60, etaIso: "2026-04-15T10:36:00.000Z" },
      { point: geometry[2], distanceFromStartKm: 110, etaIso: "2026-04-15T11:06:00.000Z" },
      { point: geometry[3], distanceFromStartKm: 195, etaIso: "2026-04-15T11:57:00.000Z" },
      { point: geometry[4], distanceFromStartKm: 295, etaIso: "2026-04-15T12:57:00.000Z" },
      { point: geometry[5], distanceFromStartKm: 360, etaIso: "2026-04-15T13:36:00.000Z" },
      { point: geometry[6], distanceFromStartKm: 400, etaIso: "2026-04-15T14:00:00.000Z" },
    ],
    statesCrossed: ["HE", "BY"],
  };
}

describe("fuel-ev-stops — Tankerkönig adapter", () => {
  const DEMO_KEY = "00000000-0000-0000-0000-000000000002";

  beforeEach(() => {
    clearHttpCache();
  });

  afterEach(() => {
    clearHttpCache();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("falls back to Tankerkönig's official demo key when TANKERKOENIG_API_KEY is unset, blank, or set to the demo key", async () => {
    const requestedUrls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async (input) => {
        requestedUrls.push(getRequestUrl(input));
        return jsonResponse(frankfurtFixture);
      }),
    );

    vi.stubEnv("TANKERKOENIG_API_KEY", undefined);
    const unsetResult = await findRouteStops(createA3TripRoute(), createAutobahnFeed([]), "e10");

    expect(unsetResult.isDemoPrices).toBe(true);
    expect(unsetResult.vehicleType).toBe("e10");
    expect(requestedUrls).toHaveLength(1);
    const firstUrl = new URL(requestedUrls[0]);
    expect(firstUrl.origin + firstUrl.pathname).toBe(
      "https://creativecommons.tankerkoenig.de/json/list.php",
    );
    expect(firstUrl.searchParams.get("apikey")).toBe(DEMO_KEY);
    expect(firstUrl.searchParams.get("rad")).toBe("8");
    expect(firstUrl.searchParams.get("type")).toBe("e10");
    expect(firstUrl.searchParams.get("sort")).toBe("price");

    clearHttpCache();
    vi.stubEnv("TANKERKOENIG_API_KEY", "   ");
    const blankResult = await findRouteStops(createA3TripRoute(), createAutobahnFeed([]), "e5");
    expect(blankResult.isDemoPrices).toBe(true);

    clearHttpCache();
    vi.stubEnv("TANKERKOENIG_API_KEY", DEMO_KEY);
    const explicitDemoResult = await findRouteStops(
      createA3TripRoute(),
      createAutobahnFeed([]),
      "diesel",
    );
    expect(explicitDemoResult.isDemoPrices).toBe(true);
  });

  it("uses a configured server TANKERKOENIG_API_KEY and sets isDemoPrices to false", async () => {
    const requestedUrls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async (input) => {
        requestedUrls.push(getRequestUrl(input));
        return jsonResponse(frankfurtFixture);
      }),
    );
    vi.stubEnv("TANKERKOENIG_API_KEY", "  live-secret-tankerkoenig-key  ");

    const result = await findRouteStops(createA3TripRoute(), createAutobahnFeed([]), "diesel");

    expect(result.isDemoPrices).toBe(false);
    expect(requestedUrls).toHaveLength(1);
    const parsed = new URL(requestedUrls[0]);
    expect(parsed.searchParams.get("apikey")).toBe("live-secret-tankerkoenig-key");
    expect(parsed.searchParams.get("type")).toBe("diesel");
  });

  it("samples 1 midpoint anchor on short trips (< 120 km, including 2-waypoint routes) and 4 anchors on long trips (>= 120 km), while skipping fetches in Corridor Explorer", async () => {
    const requestedUrls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async (input) => {
        requestedUrls.push(getRequestUrl(input));
        return jsonResponse(wuerzburgFixture);
      }),
    );
    vi.stubEnv("TANKERKOENIG_API_KEY", undefined);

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
    const corridorResult = await findRouteStops(corridorRoute, createAutobahnFeed([]), "e10");
    expect(requestedUrls).toHaveLength(0);
    expect(corridorResult).toEqual({
      vehicleType: "e10",
      isDemoPrices: true,
      fuelStops: [],
      evStops: [],
      degradedSources: [],
    });

    const emptyTripResult = await findRouteStops(
      createA3TripRoute({ geometry: [], waypoints: [] }),
      createAutobahnFeed([]),
      "e10",
    );
    expect(requestedUrls).toHaveLength(0);
    expect(emptyTripResult).toEqual({
      vehicleType: "e10",
      isDemoPrices: true,
      fuelStops: [],
      evStops: [],
      degradedSources: [],
    });

    const twoWaypointShortRoute = createA3TripRoute({
      distanceKm: 20,
      geometry: [
        { lat: 50.0, lon: 8.0 },
        { lat: 50.0, lon: 8.28 },
      ],
      waypoints: [
        {
          point: { lat: 50.0, lon: 8.0 },
          distanceFromStartKm: 0,
          etaIso: "2026-04-15T10:00:00.000Z",
        },
        {
          point: { lat: 50.0, lon: 8.28 },
          distanceFromStartKm: 20,
          etaIso: "2026-04-15T10:15:00.000Z",
        },
      ],
    });
    await findRouteStops(twoWaypointShortRoute, createAutobahnFeed([]), "e10");
    expect(requestedUrls).toHaveLength(1);
    const shortUrl = new URL(requestedUrls[0]);
    expect(Number(shortUrl.searchParams.get("lat"))).toBeCloseTo(50.0, 2);
    expect(Number(shortUrl.searchParams.get("lng"))).toBeCloseTo(8.14, 2);

    requestedUrls.length = 0;
    clearHttpCache();
    await findRouteStops(createLongTripRoute(), createAutobahnFeed([]), "e10");
    expect(requestedUrls).toHaveLength(4);
    const anchorCoords = requestedUrls.map((raw) => {
      const parsed = new URL(raw);
      return `${Number(parsed.searchParams.get("lat")).toFixed(2)},${Number(parsed.searchParams.get("lng")).toFixed(2)}`;
    });
    expect(anchorCoords).toEqual(["49.60,9.50", "49.20,10.10", "48.80,10.70", "48.30,11.40"]);
  });

  it("filters closed, zero/null/false-price, and malformed stations while normalizing address, 5-digit postcode, coordinates, and route projection", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async () => jsonResponse(frankfurtFixture)),
    );
    vi.stubEnv("TANKERKOENIG_API_KEY", undefined);

    const result = await findRouteStops(createA3TripRoute(), createAutobahnFeed([]), "e10");

    const byId = new Map(result.fuelStops.map((stop) => [stop.id, stop]));
    expect(Array.from(byId.keys()).sort()).toEqual([
      "tk-aral-weiskirchen",
      "tk-bft-rural-far",
      "tk-hem-dresden-plz",
      "tk-jet-offenbach",
    ]);

    const jet = byId.get("tk-jet-offenbach");
    expect(jet).toMatchObject({
      id: "tk-jet-offenbach",
      name: "JET OFFENBACH SÜDRING",
      brand: "JET",
      street: "Südring 14",
      place: "Offenbach",
      postCode: "63069",
      point: { lat: 50.052, lon: 8.765 },
      priceEur: 1.689,
      fuelType: "e10",
      isOpen: true,
    });
    expect(jet?.distanceFromRouteKm).toBeGreaterThan(0);
    expect(jet?.routeProgressKm).toBeGreaterThan(0);

    expect(byId.get("tk-aral-weiskirchen")?.street).toBe("BAB A3 km 186");
    expect(byId.get("tk-hem-dresden-plz")?.street).toBe("Frankfurter Str. 88");
    expect(byId.get("tk-hem-dresden-plz")?.postCode).toBe("01067");
  });

  it("caches Tankerkönig responses for 300 seconds by rounded coordinates, fuel type, and demo vs. live mode", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-04-15T10:00:00.000Z"));

    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse(frankfurtFixture));
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("TANKERKOENIG_API_KEY", undefined);

    const routeA = createA3TripRoute({
      waypoints: [
        {
          point: { lat: 50.05, lon: 8.57 },
          distanceFromStartKm: 0,
          etaIso: "2026-04-15T10:00:00.000Z",
        },
        {
          point: { lat: 49.991, lon: 9.151 },
          distanceFromStartKm: 50,
          etaIso: "2026-04-15T10:30:00.000Z",
        },
        {
          point: { lat: 49.76, lon: 9.95 },
          distanceFromStartKm: 105,
          etaIso: "2026-04-15T11:10:00.000Z",
        },
      ],
    });
    const routeB = createA3TripRoute({
      waypoints: [
        {
          point: { lat: 50.05, lon: 8.57 },
          distanceFromStartKm: 0,
          etaIso: "2026-04-15T10:00:00.000Z",
        },
        {
          point: { lat: 49.994, lon: 9.154 },
          distanceFromStartKm: 50,
          etaIso: "2026-04-15T10:30:00.000Z",
        },
        {
          point: { lat: 49.76, lon: 9.95 },
          distanceFromStartKm: 105,
          etaIso: "2026-04-15T11:10:00.000Z",
        },
      ],
    });

    await findRouteStops(routeA, createAutobahnFeed([]), "e10");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(299_000);
    await findRouteStops(routeB, createAutobahnFeed([]), "e10");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await findRouteStops(routeA, createAutobahnFeed([]), "diesel");
    expect(fetchMock).toHaveBeenCalledTimes(2);

    vi.stubEnv("TANKERKOENIG_API_KEY", "live-key-cache-isolation");
    await findRouteStops(routeA, createAutobahnFeed([]), "e10");
    expect(fetchMock).toHaveBeenCalledTimes(3);

    vi.stubEnv("TANKERKOENIG_API_KEY", undefined);
    await vi.advanceTimersByTimeAsync(1_000);
    await findRouteStops(routeA, createAutobahnFeed([]), "e10");
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("degrades gracefully with tankerkoenig on HTTP 500, 8s timeout, or HTTP 200 ok:false without caching failures or copying autobahnFeed degradedSources", async () => {
    vi.useFakeTimers();

    const feedWithAutobahnDegraded: AutobahnFeedResult = {
      ...createAutobahnFeed([]),
      degradedSources: ["A3:warning"],
    };

    let callIndex = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async (input, init) => {
        callIndex += 1;
        if (callIndex === 1) {
          return jsonResponse(wuerzburgFixture);
        }
        if (callIndex === 2) {
          return new Response("Internal Error", { status: 500, statusText: "Internal Error" });
        }
        if (callIndex === 3) {
          return jsonResponse(errorInvalidKeyFixture);
        }
        return createHangingFetch()(input, init);
      }),
    );
    vi.stubEnv("TANKERKOENIG_API_KEY", "secret-key-should-not-leak");

    const pending = findRouteStops(createLongTripRoute(), feedWithAutobahnDegraded, "e10");
    await vi.advanceTimersByTimeAsync(DEFAULT_HTTP_TIMEOUT_MS);
    const partialResult = await pending;

    expect(vi.getTimerCount()).toBe(0);
    expect(partialResult.degradedSources).toEqual(["tankerkoenig"]);
    expect(partialResult.fuelStops.length).toBeGreaterThan(0);
    expect(JSON.stringify(partialResult)).not.toContain("secret-key-should-not-leak");

    const retryFetchMock = vi.fn<typeof fetch>(async () => jsonResponse(frankfurtFixture));
    vi.stubGlobal("fetch", retryFetchMock);
    const retryResult = await findRouteStops(
      createLongTripRoute(),
      feedWithAutobahnDegraded,
      "e10",
    );
    expect(retryResult.degradedSources).toEqual([]);
    expect(retryFetchMock).toHaveBeenCalledTimes(3);
    expect(retryResult.fuelStops.length).toBeGreaterThan(partialResult.fuelStops.length);
  });

  it("deduplicates anchors sharing a rounded coordinate cell, interpolates sparse 90% anchors, and degrades on network or malformed JSON errors", async () => {
    const requestedUrls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async (input) => {
        requestedUrls.push(getRequestUrl(input));
        return jsonResponse(frankfurtFixture);
      }),
    );
    vi.stubEnv("TANKERKOENIG_API_KEY", undefined);

    const clusteredRoute = createA3TripRoute({
      distanceKm: 150,
      geometry: [
        { lat: 50.0, lon: 8.5 },
        { lat: 50.002, lon: 8.502 },
        { lat: 50.004, lon: 8.504 },
      ],
      waypoints: [
        {
          point: { lat: 50.0, lon: 8.5 },
          distanceFromStartKm: 0,
          etaIso: "2026-04-15T10:00:00.000Z",
        },
        {
          point: { lat: 50.001, lon: 8.501 },
          distanceFromStartKm: 40,
          etaIso: "2026-04-15T10:20:00.000Z",
        },
        {
          point: { lat: 50.002, lon: 8.502 },
          distanceFromStartKm: 75,
          etaIso: "2026-04-15T10:40:00.000Z",
        },
        {
          point: { lat: 50.003, lon: 8.503 },
          distanceFromStartKm: 112,
          etaIso: "2026-04-15T11:00:00.000Z",
        },
        {
          point: { lat: 50.004, lon: 8.504 },
          distanceFromStartKm: 135,
          etaIso: "2026-04-15T11:15:00.000Z",
        },
        {
          point: { lat: 50.004, lon: 8.504 },
          distanceFromStartKm: 150,
          etaIso: "2026-04-15T11:25:00.000Z",
        },
      ],
    });

    await findRouteStops(clusteredRoute, createAutobahnFeed([]), "e10");
    expect(requestedUrls).toHaveLength(1);

    requestedUrls.length = 0;
    clearHttpCache();
    const sparse200KmRoute = createA3TripRoute({
      distanceKm: 200,
      geometry: [
        { lat: 50.0, lon: 8.0 },
        { lat: 50.0, lon: 10.8 },
      ],
      waypoints: [
        {
          point: { lat: 50.0, lon: 8.0 },
          distanceFromStartKm: 0,
          etaIso: "2026-04-15T10:00:00.000Z",
        },
        {
          point: { lat: 50.0, lon: 8.7 },
          distanceFromStartKm: 50,
          etaIso: "2026-04-15T10:30:00.000Z",
        },
        {
          point: { lat: 50.0, lon: 9.4 },
          distanceFromStartKm: 100,
          etaIso: "2026-04-15T11:00:00.000Z",
        },
        {
          point: { lat: 50.0, lon: 10.1 },
          distanceFromStartKm: 150,
          etaIso: "2026-04-15T11:30:00.000Z",
        },
        {
          point: { lat: 50.0, lon: 10.8 },
          distanceFromStartKm: 200,
          etaIso: "2026-04-15T12:00:00.000Z",
        },
      ],
    });
    await findRouteStops(sparse200KmRoute, createAutobahnFeed([]), "e10");
    expect(requestedUrls).toHaveLength(4);
    const fourthUrl = new URL(requestedUrls[3]);
    expect(Number(fourthUrl.searchParams.get("lng"))).toBeCloseTo(10.52, 2);

    clearHttpCache();
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async () => {
        throw new TypeError("socket hang up");
      }),
    );
    const networkFailureResult = await findRouteStops(
      createA3TripRoute(),
      createAutobahnFeed([]),
      "e10",
    );
    expect(networkFailureResult.fuelStops).toEqual([]);
    expect(networkFailureResult.degradedSources).toEqual(["tankerkoenig"]);

    clearHttpCache();
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async () => new Response("not-json", { status: 200 })),
    );
    const malformedJsonResult = await findRouteStops(
      createA3TripRoute(),
      createAutobahnFeed([]),
      "e10",
    );
    expect(malformedJsonResult.fuelStops).toEqual([]);
    expect(malformedJsonResult.degradedSources).toEqual(["tankerkoenig"]);
  });
});
