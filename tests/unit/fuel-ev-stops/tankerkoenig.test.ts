import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearHttpCache, DEFAULT_HTTP_TIMEOUT_MS } from "@/lib/http";
import type { AutobahnFeedResult } from "@/modules/autobahn-feed";
import { findRouteStops } from "@/modules/fuel-ev-stops";
import frankfurtFixture from "../../fixtures/tankerkoenig/list-a3-frankfurt.json";
import wuerzburgFixture from "../../fixtures/tankerkoenig/list-a3-wuerzburg.json";
import errorInvalidKeyFixture from "../../fixtures/tankerkoenig/list-error-invalid-key.json";
import { createHangingFetch, getRequestUrl, jsonResponse } from "../helpers/http";
import {
  createA3TripRoute,
  createAutobahnFeed,
  createCorridorRoute,
  createLongTripRoute,
  createTankerkoenigStation,
  DEMO_TANKERKOENIG_KEY,
} from "./helpers";

function collectSourceFiles(dirPath: string): string[] {
  if (!fs.existsSync(dirPath)) {
    return [];
  }
  const files: string[] = [];
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectSourceFiles(fullPath));
    } else if (/\.(ts|tsx|js|jsx|mjs|cjs)$/.test(entry.name)) {
      files.push(fullPath);
    }
  }
  return files;
}

describe("fuel-ev-stops — Tankerkönig adapter", () => {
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
    const unsetResult = await findRouteStops(createA3TripRoute(), createAutobahnFeed(), "e10");

    expect(unsetResult.isDemoPrices).toBe(true);
    expect(unsetResult.vehicleType).toBe("e10");
    expect(requestedUrls).toHaveLength(1);
    const firstUrl = new URL(requestedUrls[0]);
    expect(firstUrl.origin + firstUrl.pathname).toBe(
      "https://creativecommons.tankerkoenig.de/json/list.php",
    );
    expect(firstUrl.searchParams.get("apikey")).toBe(DEMO_TANKERKOENIG_KEY);
    expect(firstUrl.searchParams.get("rad")).toBe("8");
    expect(firstUrl.searchParams.get("type")).toBe("e10");
    expect(firstUrl.searchParams.get("sort")).toBe("price");

    clearHttpCache();
    vi.stubEnv("TANKERKOENIG_API_KEY", "   ");
    const blankResult = await findRouteStops(createA3TripRoute(), createAutobahnFeed(), "e5");
    expect(blankResult.isDemoPrices).toBe(true);

    clearHttpCache();
    vi.stubEnv("TANKERKOENIG_API_KEY", DEMO_TANKERKOENIG_KEY);
    const explicitDemoResult = await findRouteStops(
      createA3TripRoute(),
      createAutobahnFeed(),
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

    const result = await findRouteStops(createA3TripRoute(), createAutobahnFeed(), "diesel");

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

    const corridorResult = await findRouteStops(createCorridorRoute(), createAutobahnFeed(), "e10");
    expect(requestedUrls).toHaveLength(0);
    expect(corridorResult).toEqual({
      vehicleType: "e10",
      isDemoPrices: true,
      fuelStops: [],
      evStops: [],
      degradedSources: [],
    });

    const populatedCorridorResult = await findRouteStops(
      createCorridorRoute({
        distanceKm: 118,
        geometry: createA3TripRoute().geometry,
        waypoints: createA3TripRoute().waypoints,
      }),
      createAutobahnFeed(),
      "e10",
    );
    expect(requestedUrls).toHaveLength(1);
    expect(populatedCorridorResult.fuelStops.length).toBeGreaterThan(0);
    requestedUrls.length = 0;
    clearHttpCache();

    const emptyTripResult = await findRouteStops(
      createA3TripRoute({ geometry: [], waypoints: [] }),
      createAutobahnFeed(),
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
    await findRouteStops(twoWaypointShortRoute, createAutobahnFeed(), "e10");
    expect(requestedUrls).toHaveLength(1);
    const shortUrl = new URL(requestedUrls[0]);
    expect(Number(shortUrl.searchParams.get("lat"))).toBeCloseTo(50.0, 2);
    expect(Number(shortUrl.searchParams.get("lng"))).toBeCloseTo(8.14, 2);

    requestedUrls.length = 0;
    clearHttpCache();
    await findRouteStops(createLongTripRoute(), createAutobahnFeed(), "e10");
    expect(requestedUrls).toHaveLength(4);
    const anchorCoords = requestedUrls.map((raw) => {
      const parsed = new URL(raw);
      return `${Number(parsed.searchParams.get("lat")).toFixed(2)},${Number(parsed.searchParams.get("lng")).toFixed(2)}`;
    });
    expect(anchorCoords).toEqual(["49.60,9.50", "49.20,10.10", "48.80,10.70", "48.30,11.40"]);
  });

  it("falls back to multi-point waypoints when geometry has only 1 point, and interpolates when clustered waypoints exceed the match window", async () => {
    const requestedUrls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async (input) => {
        requestedUrls.push(getRequestUrl(input));
        return jsonResponse({
          ok: true,
          stations: [
            createTankerkoenigStation({
              id: "tk-late-stop",
              lat: 48.3,
              lng: 11.4,
              price: 1.71,
            }),
          ],
        });
      }),
    );
    vi.stubEnv("TANKERKOENIG_API_KEY", undefined);

    const singlePointGeomRoute = createLongTripRoute({
      geometry: [{ lat: 50.1, lon: 8.6 }],
    });
    const singlePointResult = await findRouteStops(
      singlePointGeomRoute,
      createAutobahnFeed(),
      "e10",
    );
    expect(requestedUrls).toHaveLength(4);
    expect(singlePointResult.fuelStops[0].routeProgressKm).toBeGreaterThan(200);

    requestedUrls.length = 0;
    clearHttpCache();
    const clusteredEarlyWaypointsRoute = createA3TripRoute({
      distanceKm: 300,
      geometry: [
        { lat: 50.0, lon: 8.0 },
        { lat: 50.0, lon: 12.0 },
      ],
      waypoints: [
        {
          point: { lat: 50.0, lon: 8.0 },
          distanceFromStartKm: 0,
          etaIso: "2026-04-15T10:00:00.000Z",
        },
        {
          point: { lat: 50.0, lon: 8.15 },
          distanceFromStartKm: 10,
          etaIso: "2026-04-15T10:06:00.000Z",
        },
        {
          point: { lat: 50.0, lon: 8.25 },
          distanceFromStartKm: 18,
          etaIso: "2026-04-15T10:12:00.000Z",
        },
        {
          point: { lat: 50.0, lon: 8.35 },
          distanceFromStartKm: 25,
          etaIso: "2026-04-15T10:18:00.000Z",
        },
        {
          point: { lat: 50.0, lon: 8.45 },
          distanceFromStartKm: 32,
          etaIso: "2026-04-15T10:24:00.000Z",
        },
        {
          point: { lat: 50.0, lon: 12.0 },
          distanceFromStartKm: 300,
          etaIso: "2026-04-15T13:00:00.000Z",
        },
      ],
    });
    await findRouteStops(clusteredEarlyWaypointsRoute, createAutobahnFeed(), "e10");
    expect(requestedUrls).toHaveLength(4);
    const lons = requestedUrls.map((raw) => Number(new URL(raw).searchParams.get("lng")));
    // Anchors interpolate at 25%, 50%, 75%, 90% along [8.0..12.0] instead of snapping to 8.15..8.45
    expect(lons[0]).toBeCloseTo(9.0, 1);
    expect(lons[1]).toBeCloseTo(10.0, 1);
    expect(lons[2]).toBeCloseTo(11.0, 1);
    expect(lons[3]).toBeCloseTo(11.6, 1);
  });

  it("filters closed, zero/null/false-price, and malformed stations while normalizing address, 5-digit postcode, coordinates, and route projection", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async () => jsonResponse(frankfurtFixture)),
    );
    vi.stubEnv("TANKERKOENIG_API_KEY", undefined);

    const result = await findRouteStops(createA3TripRoute(), createAutobahnFeed(), "e10");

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

    await findRouteStops(routeA, createAutobahnFeed(), "e10");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(299_000);
    await findRouteStops(routeB, createAutobahnFeed(), "e10");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await findRouteStops(routeA, createAutobahnFeed(), "diesel");
    expect(fetchMock).toHaveBeenCalledTimes(2);

    vi.stubEnv("TANKERKOENIG_API_KEY", "live-key-cache-isolation");
    await findRouteStops(routeA, createAutobahnFeed(), "e10");
    expect(fetchMock).toHaveBeenCalledTimes(3);

    vi.stubEnv("TANKERKOENIG_API_KEY", undefined);
    await vi.advanceTimersByTimeAsync(1_000);
    await findRouteStops(routeA, createAutobahnFeed(), "e10");
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("degrades gracefully with tankerkoenig on HTTP 500, 8s timeout, or HTTP 200 ok:false without caching failures or copying autobahnFeed degradedSources", async () => {
    vi.useFakeTimers();

    const feedWithAutobahnDegraded: AutobahnFeedResult = {
      ...createAutobahnFeed(),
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

    await findRouteStops(clusteredRoute, createAutobahnFeed(), "e10");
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
    await findRouteStops(sparse200KmRoute, createAutobahnFeed(), "e10");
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
      createAutobahnFeed(),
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
      createAutobahnFeed(),
      "e10",
    );
    expect(malformedJsonResult.fuelStops).toEqual([]);
    expect(malformedJsonResult.degradedSources).toEqual(["tankerkoenig"]);
  });

  it("never references NEXT_PUBLIC_TANKERKOENIG_API_KEY anywhere in src/ or TANKERKOENIG_API_KEY in client files", () => {
    const repoRoot = path.resolve(import.meta.dirname, "../../..");
    const srcRoot = path.join(repoRoot, "src");
    const files = collectSourceFiles(srcRoot);
    expect(files.length).toBeGreaterThan(0);

    for (const filePath of files) {
      const contents = fs.readFileSync(filePath, "utf8");
      expect(
        contents,
        `${filePath} must not reference NEXT_PUBLIC_TANKERKOENIG_API_KEY`,
      ).not.toContain("NEXT_PUBLIC_TANKERKOENIG_API_KEY");

      const isClientFile = contents.includes('"use client"') || contents.includes("'use client'");
      const isClientDir =
        filePath.startsWith(path.join(srcRoot, "app")) ||
        filePath.startsWith(path.join(srcRoot, "i18n")) ||
        filePath.startsWith(path.join(srcRoot, "components"));

      if (isClientDir) {
        expect(contents, `${filePath} must not read process.env.TANKERKOENIG_API_KEY`).not.toMatch(
          /process\.env\.TANKERKOENIG_API_KEY/,
        );
      }
      if (isClientFile) {
        expect(contents, `${filePath} must not reference TANKERKOENIG_API_KEY`).not.toContain(
          "TANKERKOENIG_API_KEY",
        );
      }
    }
  });
});
