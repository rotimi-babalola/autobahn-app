import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearHttpCache,
  DEFAULT_HTTP_TIMEOUT_MS,
  UpstreamHttpError,
  UpstreamParseError,
  UpstreamTimeoutError,
} from "@/lib/http";
import {
  getAutobahnFeed,
  listAutobahnRoads,
  type AutobahnEventKind,
  type AutobahnFeedResult,
  type AutobahnItem,
} from "@/modules/autobahn-feed";
import type { RouteContext } from "@/modules/route-engine";
import a3ClosureFixture from "../../fixtures/autobahn/a3-closure.json";
import a3EvFixture from "../../fixtures/autobahn/a3-electric-charging-station.json";
import a3ParkingFixture from "../../fixtures/autobahn/a3-parking-lorry.json";
import a3RoadworksFixture from "../../fixtures/autobahn/a3-roadworks.json";
import a3WarningFixture from "../../fixtures/autobahn/a3-warning.json";
import a3WebcamFixture from "../../fixtures/autobahn/a3-webcam.json";
import roadsFixture from "../../fixtures/autobahn/roads.json";
import { createHangingFetch, jsonResponse } from "../helpers/http";

const A3_FRANKFURT_WUERZBURG_GEOMETRY = [
  { lat: 50.05, lon: 8.57 },
  { lat: 50.01, lon: 8.86 },
  { lat: 49.99, lon: 9.15 },
  { lat: 49.85, lon: 9.55 },
  { lat: 49.76, lon: 9.95 },
];

function getRequestUrl(input: Parameters<typeof fetch>[0]): string {
  if (typeof input === "string") {
    return input;
  }
  if (input instanceof URL) {
    return input.toString();
  }
  return input.url;
}

function createA3CorridorRoute(overrides?: Partial<RouteContext>): RouteContext {
  return {
    mode: "corridor",
    departureIso: "2026-04-15T10:00:00.000Z",
    distanceKm: 0,
    durationMinutes: 0,
    geometry: [],
    autobahnIds: ["A3"],
    waypoints: [],
    statesCrossed: [],
    ...overrides,
  };
}

function createA3TripRoute(overrides?: Partial<RouteContext>): RouteContext {
  return {
    mode: "trip",
    departureIso: "2026-04-15T10:00:00.000Z",
    distanceKm: 118.4,
    durationMinutes: 78,
    geometry: A3_FRANKFURT_WUERZBURG_GEOMETRY,
    autobahnIds: ["A3"],
    waypoints: [],
    statesCrossed: ["HE", "BY"],
    ...overrides,
  };
}

function emptyServiceResponse(url: string): Response {
  const service = url.split("/services/")[1];
  return jsonResponse({ [service]: [] });
}

function createA3ServiceFetchMock() {
  const byUrl: Record<string, unknown> = {
    "https://verkehr.autobahn.de/o/autobahn/A3/services/roadworks": a3RoadworksFixture,
    "https://verkehr.autobahn.de/o/autobahn/A3/services/closure": a3ClosureFixture,
    "https://verkehr.autobahn.de/o/autobahn/A3/services/warning": a3WarningFixture,
    "https://verkehr.autobahn.de/o/autobahn/A3/services/webcam": a3WebcamFixture,
    "https://verkehr.autobahn.de/o/autobahn/A3/services/parking_lorry": a3ParkingFixture,
    "https://verkehr.autobahn.de/o/autobahn/A3/services/electric_charging_station": a3EvFixture,
  };

  return vi.fn<typeof fetch>(async (input) => {
    const url = getRequestUrl(input);
    if (Object.hasOwn(byUrl, url)) {
      return jsonResponse(byUrl[url]);
    }
    return new Response("Not Found", { status: 404, statusText: "Not Found" });
  });
}

describe("autobahn-feed", () => {
  beforeEach(() => {
    clearHttpCache();
  });

  afterEach(() => {
    clearHttpCache();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  describe("listAutobahnRoads", () => {
    it("fetches, validates, canonicalizes, deduplicates, and rejects invalid or traversal road IDs", async () => {
      const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
        jsonResponse({
          roads: [" A1 ", "a2", "A1", "", "  ", "..", ".", "A3/secret", "B10", "A 3", "A100"],
        }),
      );
      vi.stubGlobal("fetch", fetchMock);

      const roads = await listAutobahnRoads();

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(getRequestUrl(fetchMock.mock.calls[0][0])).toBe(
        "https://verkehr.autobahn.de/o/autobahn/",
      );
      expect(roads).toEqual(["A1", "A2", "A3", "A100"]);
    });

    it("caches the road list for 24 hours and refetches after TTL expires", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-04-15T10:00:00.000Z"));

      const fetchMock = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(jsonResponse(roadsFixture))
        .mockResolvedValueOnce(jsonResponse({ roads: ["A1", "A9"] }));
      vi.stubGlobal("fetch", fetchMock);

      const first = await listAutobahnRoads();
      expect(first).toEqual(roadsFixture.roads);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(24 * 60 * 60 * 1000 - 1_000);
      const cached = await listAutobahnRoads();
      expect(cached).toEqual(roadsFixture.roads);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(1_000);
      const refreshed = await listAutobahnRoads();
      expect(refreshed).toEqual(["A1", "A9"]);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(vi.getTimerCount()).toBe(0);
    });

    it("propagates HTTP errors, timeouts, malformed JSON, and schema errors without caching failures", async () => {
      vi.useFakeTimers();

      const fetchMock = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          new Response("Upstream error", { status: 500, statusText: "Internal Server Error" }),
        )
        .mockImplementationOnce(createHangingFetch())
        .mockResolvedValueOnce(
          new Response("{malformed json", {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
        )
        .mockResolvedValueOnce(jsonResponse({ unexpected: [] }))
        .mockResolvedValueOnce(jsonResponse(roadsFixture));
      vi.stubGlobal("fetch", fetchMock);

      await expect(listAutobahnRoads()).rejects.toBeInstanceOf(UpstreamHttpError);

      const timeoutPromise = listAutobahnRoads();
      const timeoutExpectation =
        expect(timeoutPromise).rejects.toBeInstanceOf(UpstreamTimeoutError);
      await vi.advanceTimersByTimeAsync(DEFAULT_HTTP_TIMEOUT_MS);
      await timeoutExpectation;
      expect(vi.getTimerCount()).toBe(0);

      await expect(listAutobahnRoads()).rejects.toBeInstanceOf(UpstreamParseError);

      await expect(listAutobahnRoads()).rejects.toBeInstanceOf(UpstreamParseError);

      const recovered = await listAutobahnRoads();
      expect(recovered).toEqual(roadsFixture.roads);
      expect(fetchMock).toHaveBeenCalledTimes(5);
    });
  });

  describe("getAutobahnFeed (corridor mode & normalization)", () => {
    it("returns an empty feed with zero fetch calls when route.autobahnIds is empty", async () => {
      const fetchMock = vi.fn<typeof fetch>();
      vi.stubGlobal("fetch", fetchMock);

      const route = createA3CorridorRoute({ mode: "trip", autobahnIds: [] });
      const result: AutobahnFeedResult = await getAutobahnFeed(route);

      expect(fetchMock).not.toHaveBeenCalled();
      expect(result).toEqual({
        roadsQueried: [],
        roadworks: [],
        closures: [],
        warnings: [],
        webcams: [],
        parking: [],
        evStations: [],
        degradedSources: [],
      });
    });

    it("rejects negative or non-finite corridorKm options before issuing any fetch calls", async () => {
      const fetchMock = vi.fn<typeof fetch>();
      vi.stubGlobal("fetch", fetchMock);

      const route = createA3CorridorRoute();

      await expect(getAutobahnFeed(route, { corridorKm: -1 })).rejects.toBeInstanceOf(RangeError);
      await expect(getAutobahnFeed(route, { corridorKm: Number.NaN })).rejects.toBeInstanceOf(
        RangeError,
      );
      await expect(
        getAutobahnFeed(route, { corridorKm: Number.POSITIVE_INFINITY }),
      ).rejects.toBeInstanceOf(RangeError);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("queries all 6 services in corridor mode without spatial clipping and normalizes coordinates, flags, webcams, and EV maxPowerKw", async () => {
      const fetchMock = createA3ServiceFetchMock();
      vi.stubGlobal("fetch", fetchMock);

      const result = await getAutobahnFeed(createA3CorridorRoute());

      expect(fetchMock).toHaveBeenCalledTimes(6);
      expect(result.roadsQueried).toEqual(["A3"]);
      expect(result.degradedSources).toEqual([]);

      // 7 roadworks in fixture -> 3 malformed entries dropped, 4 valid kept (including far-away Passau)
      expect(result.roadworks.map((item) => item.id)).toEqual([
        "rw-a3-wuerzburg",
        "rw-a3-frankfurt",
        "rw-a3-aschaffenburg-5km",
        "rw-a3-passau-far",
      ]);

      const frankfurtWork: AutobahnItem | undefined = result.roadworks.find(
        (item) => item.id === "rw-a3-frankfurt",
      );
      const kind: AutobahnEventKind | undefined = frankfurtWork?.kind;
      expect(kind).toBe("roadwork");
      expect(frankfurtWork).toEqual({
        id: "rw-a3-frankfurt",
        roadId: "A3",
        kind: "roadwork",
        title: "A3 | Frankfurter Kreuz - Offenbach",
        subtitle: "Fahrbahnerneuerung",
        description: ["Tagesbaustelle rechter Fahrstreifen", "Geschwindigkeitsbegrenzung 80 km/h"],
        point: { lat: 50.048, lon: 8.585 },
        isBlocked: false,
        startTimestamp: "2026-04-12T06:00:00.000+0200",
        extent: "8.5700,50.0400,8.6100,50.0550",
      });
      expect(frankfurtWork?.distanceToRouteKm).toBeUndefined();

      // Closures: both string "true" and boolean true normalize to isBlocked: true, unclipped in corridor mode
      expect(result.closures.map((item) => item.id)).toEqual([
        "cl-a3-aschaffenburg",
        "cl-a3-koeln-far",
      ]);
      expect(result.closures.every((item) => item.kind === "closure" && item.isBlocked)).toBe(true);

      // Warnings
      expect(result.warnings).toHaveLength(1);
      expect(result.warnings[0]).toMatchObject({
        id: "warn-a3-seligenstadt",
        kind: "warning",
        point: { lat: 50.015, lon: 8.862 },
        isBlocked: false,
      });

      // Webcams: valid HTTP(S) URLs extracted, unsafe/malformed URLs stripped, numeric coords & "TRUE" accepted
      expect(result.webcams).toHaveLength(2);
      expect(result.webcams[0]).toEqual({
        id: "cam-a3-frankfurt",
        roadId: "A3",
        kind: "webcam",
        title: "A3 Frankfurter Kreuz Ost",
        subtitle: "Blickrichtung Würzburg",
        description: ["Live-Verkehrskamera"],
        point: { lat: 50.046, lon: 8.59 },
        isBlocked: false,
        imageUrl: "https://verkehr.autobahn.de/o/autobahn/webcam/cam-a3-frankfurt.jpg",
        streamUrl: "https://verkehr.autobahn.de/o/autobahn/webcam/cam-a3-frankfurt-stream",
      });
      expect(result.webcams[1]).toEqual({
        id: "cam-a3-unsafe-url",
        roadId: "A3",
        kind: "webcam",
        title: "A3 Seligenstadt Kamera",
        description: [],
        point: { lat: 50.012, lon: 8.86 },
        isBlocked: true,
      });
      expect(result.webcams[1]?.imageUrl).toBeUndefined();
      expect(result.webcams[1]?.streamUrl).toBeUndefined();

      // Parking
      expect(result.parking).toHaveLength(1);
      expect(result.parking[0]).toMatchObject({
        id: "park-a3-spessart",
        kind: "parking",
        point: { lat: 49.9, lon: 9.41 },
      });

      // EV charging stations: maxPowerKw picks max positive kW (dot, comma, range) and ignores negative/zero ratings
      expect(result.evStations).toHaveLength(4);
      expect(result.evStations.map((s) => ({ id: s.id, maxPowerKw: s.maxPowerKw }))).toEqual([
        { id: "ev-a3-wuerzburg-hpc", maxPowerKw: 300 },
        { id: "ev-a3-weiskirchen-comma", maxPowerKw: 150.5 },
        { id: "ev-a3-no-power", maxPowerKw: undefined },
        { id: "ev-a3-passau-far", maxPowerKw: 350 },
      ]);
    });

    it("falls back to camelCase webcam URLs, strips control chars, rejects credentialed URLs, and parses hyphenated/dot-decimal EV kW", async () => {
      const fetchMock = vi.fn<typeof fetch>(async (input) => {
        const url = getRequestUrl(input);
        if (url.endsWith("/A3/services/webcam")) {
          return jsonResponse({
            webcam: [
              {
                identifier: "cam-fallback-urls",
                title: "A3 Fallback Webcam",
                description: [],
                coordinate: { lat: "50.01", long: "8.86" },
                imageurl: "https://user:pass@verkehr.autobahn.de/secret.jpg",
                imageUrl: "https://verkehr.autobahn.de/fall\nback.jpg",
                linkurl: "javascript:void(0)",
                streamUrl: "http://verkehr.autobahn.de/fallback-stream",
              },
            ],
          });
        }
        if (url.endsWith("/A3/services/electric_charging_station")) {
          return jsonResponse({
            electric_charging_station: [
              {
                identifier: "ev-dot-decimal",
                title: "Raststätte Dot Decimal",
                description: ["Ladepunkt 1: 50.5 kW", "Ladepunkt 2: -100 kW"],
                coordinate: { lat: "50.01", long: "8.86" },
              },
              {
                identifier: "ev-hyphenated-prefix",
                title: "Raststätte Hyphenated Prefix",
                description: ["AC-22 kW", "DC-150 kW", "CCS-300 kW", "Korrektur: -400 kW"],
                coordinate: { lat: "50.02", long: "8.87" },
              },
            ],
          });
        }
        return emptyServiceResponse(url);
      });
      vi.stubGlobal("fetch", fetchMock);

      const result = await getAutobahnFeed(createA3CorridorRoute());

      expect(result.webcams[0]).toMatchObject({
        id: "cam-fallback-urls",
        imageUrl: "https://verkehr.autobahn.de/fallback.jpg",
        streamUrl: "http://verkehr.autobahn.de/fallback-stream",
      });
      expect(result.evStations.map((s) => ({ id: s.id, maxPowerKw: s.maxPowerKw }))).toEqual([
        { id: "ev-dot-decimal", maxPowerKw: 50.5 },
        { id: "ev-hyphenated-prefix", maxPowerKw: 300 },
      ]);
    });

    it("tolerates unexpected upstream types on optional metadata and canonicalizes/filters roadIds before fetching", async () => {
      const fetchMock = vi.fn<typeof fetch>(async (input) => {
        const url = getRequestUrl(input);
        if (url.endsWith("/A3/services/closure")) {
          return jsonResponse({
            closure: [
              {
                identifier: "cl-quirky-metadata",
                title: "A3 Vollsperrung",
                subtitle: "A3 Vollsperrung",
                description: "  Vollsperrung wegen Unfall  ",
                coordinate: { lat: "50.015", long: "8.862" },
                isBlocked: "true",
                startTimestamp: 1712345678,
                extent: [8.8, 50.0, 8.9, 50.1],
              },
            ],
          });
        }
        return emptyServiceResponse(url);
      });
      vi.stubGlobal("fetch", fetchMock);

      const result = await getAutobahnFeed(
        createA3CorridorRoute({ autobahnIds: ["a3", "A 3", "..", ".", "A3/../admin", "B10"] }),
      );

      expect(fetchMock).toHaveBeenCalledTimes(6);
      expect(result.roadsQueried).toEqual(["A3"]);
      expect(result.closures).toEqual([
        {
          id: "cl-quirky-metadata",
          roadId: "A3",
          kind: "closure",
          title: "A3 Vollsperrung",
          description: ["Vollsperrung wegen Unfall"],
          point: { lat: 50.015, lon: 8.862 },
          isBlocked: true,
        },
      ]);
    });
  });

  describe("getAutobahnFeed (trip spatial corridor filter & sorting)", () => {
    it("retains only items within default 3 km corridor, attaches distanceToRouteKm, and sorts by progression along the route", async () => {
      const fetchMock = createA3ServiceFetchMock();
      vi.stubGlobal("fetch", fetchMock);

      const result = await getAutobahnFeed(createA3TripRoute());

      // Fixture has Würzburg first, Frankfurt second, Aschaffenburg-5km (~4.4 km off), Passau (~290 km off).
      // Default 3 km filter drops Aschaffenburg-5km and Passau, and sorts Frankfurt BEFORE Würzburg along the route.
      expect(result.roadworks.map((item) => item.id)).toEqual([
        "rw-a3-frankfurt",
        "rw-a3-wuerzburg",
      ]);
      for (const item of result.roadworks) {
        expect(item.distanceToRouteKm).toBeDefined();
        expect(item.distanceToRouteKm).toBeGreaterThanOrEqual(0);
        expect(item.distanceToRouteKm).toBeLessThanOrEqual(3);
      }

      // Closure near Aschaffenburg (~1.7 km perpendicular to angled A3 segment) kept; closure near Köln (~150 km) dropped
      expect(result.closures.map((item) => item.id)).toEqual(["cl-a3-aschaffenburg"]);
      expect(result.closures[0]?.distanceToRouteKm).toBe(1.7);

      // EV stations sorted along Frankfurt -> Würzburg progression: Weiskirchen -> Marktheidenfeld -> Würzburg; Passau dropped
      expect(result.evStations.map((item) => item.id)).toEqual([
        "ev-a3-weiskirchen-comma",
        "ev-a3-no-power",
        "ev-a3-wuerzburg-hpc",
      ]);
      expect(result.evStations.map((item) => item.maxPowerKw)).toEqual([150.5, undefined, 300]);

      // Webcams sorted along route: Frankfurter Kreuz before Seligenstadt
      expect(result.webcams.map((item) => item.id)).toEqual([
        "cam-a3-frankfurt",
        "cam-a3-unsafe-url",
      ]);

      // Warning and parking within 3 km are kept
      expect(result.warnings.map((item) => item.id)).toEqual(["warn-a3-seligenstadt"]);
      expect(result.parking.map((item) => item.id)).toEqual(["park-a3-spessart"]);
    });

    it("honors a custom options.corridorKm threshold", async () => {
      const fetchMock = createA3ServiceFetchMock();
      vi.stubGlobal("fetch", fetchMock);

      const result = await getAutobahnFeed(createA3TripRoute(), { corridorKm: 6 });

      // Aschaffenburg-5km (~4.4 km perpendicular to angled A3 segment) is now included between Frankfurt and Würzburg; Passau (~290 km) remains excluded
      expect(result.roadworks.map((item) => item.id)).toEqual([
        "rw-a3-frankfurt",
        "rw-a3-aschaffenburg-5km",
        "rw-a3-wuerzburg",
      ]);
      expect(result.roadworks[1]?.distanceToRouteKm).toBe(4.4);
    });

    it("deduplicates overlapping items across multiple queried roads keeping the closer distance in trip mode", async () => {
      const fetchMock = vi.fn<typeof fetch>(async (input) => {
        const url = getRequestUrl(input);
        if (url.endsWith("/A3/services/closure")) {
          return jsonResponse({
            closure: [
              {
                identifier: "cl-shared-junction",
                title: "Frankfurter Kreuz (A3 entry)",
                description: ["Sperrung Überleitung"],
                coordinate: { lat: "50.0680", long: "8.5700" }, // ~2.0 km north of start
                isBlocked: "true",
              },
            ],
          });
        }
        if (url.endsWith("/A5/services/closure")) {
          return jsonResponse({
            closure: [
              {
                identifier: "cl-shared-junction",
                title: "Frankfurter Kreuz (A5 entry)",
                description: ["Sperrung Überleitung"],
                coordinate: { lat: "50.0510", long: "8.5700" }, // ~0.1 km from start
                isBlocked: "true",
              },
            ],
          });
        }
        return emptyServiceResponse(url);
      });
      vi.stubGlobal("fetch", fetchMock);

      const result = await getAutobahnFeed(createA3TripRoute({ autobahnIds: ["A3", "A5", "A3"] }));

      expect(result.roadsQueried).toEqual(["A3", "A5"]);
      expect(result.closures).toHaveLength(1);
      expect(result.closures[0]?.roadId).toBe("A5");
      expect(result.closures[0]?.distanceToRouteKm).toBeCloseTo(0.1, 1);
    });

    it("short-circuits without issuing upstream fetch calls in trip mode when route.geometry is empty", async () => {
      const fetchMock = createA3ServiceFetchMock();
      vi.stubGlobal("fetch", fetchMock);

      const result = await getAutobahnFeed(createA3TripRoute({ geometry: [] }));

      expect(fetchMock).not.toHaveBeenCalled();
      expect(result.roadsQueried).toEqual([]);
      expect(result.roadworks).toEqual([]);
      expect(result.closures).toEqual([]);
      expect(result.warnings).toEqual([]);
      expect(result.webcams).toEqual([]);
      expect(result.parking).toEqual([]);
      expect(result.evStations).toEqual([]);
      expect(result.degradedSources).toEqual([]);
    });

    it("enforces exact corridorKm: 0 boundary and deterministic tie-breaking by distance then id", async () => {
      const fetchMock = vi.fn<typeof fetch>(async (input) => {
        const url = getRequestUrl(input);
        if (url.endsWith("/A3/services/warning")) {
          return jsonResponse({
            warning: [
              {
                identifier: "warn-b",
                title: "Exact vertex B",
                description: [],
                coordinate: { lat: "50.05", long: "8.57" },
              },
              {
                identifier: "warn-a",
                title: "Exact vertex A",
                description: [],
                coordinate: { lat: "50.05", long: "8.57" },
              },
              {
                identifier: "warn-slightly-off",
                title: "Slightly north of start",
                description: [],
                coordinate: { lat: "50.06", long: "8.57" },
              },
            ],
          });
        }
        return emptyServiceResponse(url);
      });
      vi.stubGlobal("fetch", fetchMock);

      const zeroCorridor = await getAutobahnFeed(createA3TripRoute(), { corridorKm: 0 });
      expect(zeroCorridor.warnings.map((w) => w.id)).toEqual(["warn-a", "warn-b"]);
      expect(zeroCorridor.warnings.map((w) => w.distanceToRouteKm)).toEqual([0, 0]);

      // With wider corridor, all three tie on routeProgressKm (0); closer items sort before farther, then by id
      const widerCorridor = await getAutobahnFeed(createA3TripRoute(), { corridorKm: 3 });
      expect(widerCorridor.warnings.map((w) => w.id)).toEqual([
        "warn-a",
        "warn-b",
        "warn-slightly-off",
      ]);
    });

    it("handles 1-point trip geometry safely and drops items when a 1-point geometry contains NaN", async () => {
      const fetchMock = createA3ServiceFetchMock();
      vi.stubGlobal("fetch", fetchMock);

      const validSinglePoint = await getAutobahnFeed(
        createA3TripRoute({ geometry: [{ lat: 50.048, lon: 8.585 }] }),
      );
      expect(validSinglePoint.roadworks.map((r) => r.id)).toEqual(["rw-a3-frankfurt"]);

      const nanSinglePoint = await getAutobahnFeed(
        createA3TripRoute({ geometry: [{ lat: Number.NaN, lon: 8.585 }] }),
      );
      expect(nanSinglePoint.roadworks).toEqual([]);
      expect(nanSinglePoint.closures).toEqual([]);
      expect(nanSinglePoint.warnings).toEqual([]);
    });
  });

  describe("caching, bounded concurrency, and partial degradation", () => {
    it("caches per (roadId, service) for 120s on volatile services and 300s on slower services", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-04-15T12:00:00.000Z"));

      const fetchMock = createA3ServiceFetchMock();
      vi.stubGlobal("fetch", fetchMock);

      const route = createA3CorridorRoute();

      // First call hits all 6 endpoints
      await getAutobahnFeed(route);
      expect(fetchMock).toHaveBeenCalledTimes(6);

      // Repeat call within 120s reuses cache for all 6 endpoints (0 new calls)
      await vi.advanceTimersByTimeAsync(119_000);
      await getAutobahnFeed(route);
      expect(fetchMock).toHaveBeenCalledTimes(6);

      // At 120s, only volatile services (closure, warning, webcam) expire and refetch (3 new calls)
      await vi.advanceTimersByTimeAsync(1_000);
      await getAutobahnFeed(route);
      expect(fetchMock).toHaveBeenCalledTimes(9);
      const refetchedAt120s = fetchMock.mock.calls.slice(6).map((call) => getRequestUrl(call[0]));
      expect(refetchedAt120s).toEqual([
        "https://verkehr.autobahn.de/o/autobahn/A3/services/closure",
        "https://verkehr.autobahn.de/o/autobahn/A3/services/warning",
        "https://verkehr.autobahn.de/o/autobahn/A3/services/webcam",
      ]);

      // At 240s, volatile services expire a second time while slower services stay cached
      await vi.advanceTimersByTimeAsync(120_000);
      await getAutobahnFeed(route);
      expect(fetchMock).toHaveBeenCalledTimes(12);

      // At 299s, all 6 services are still within their respective TTLs (0 new calls)
      await vi.advanceTimersByTimeAsync(59_000);
      await getAutobahnFeed(route);
      expect(fetchMock).toHaveBeenCalledTimes(12);

      // At 300s, only the 3 slower services (roadworks, parking_lorry, electric_charging_station) expire and refetch
      await vi.advanceTimersByTimeAsync(1_000);
      await getAutobahnFeed(route);
      expect(fetchMock).toHaveBeenCalledTimes(15);
      const refetchedAt300s = fetchMock.mock.calls.slice(12).map((call) => getRequestUrl(call[0]));
      expect(refetchedAt300s).toEqual([
        "https://verkehr.autobahn.de/o/autobahn/A3/services/roadworks",
        "https://verkehr.autobahn.de/o/autobahn/A3/services/parking_lorry",
        "https://verkehr.autobahn.de/o/autobahn/A3/services/electric_charging_station",
      ]);
      expect(vi.getTimerCount()).toBe(0);
    });

    it("enforces bounded concurrency of at most 6 simultaneous upstream requests across multiple roads", async () => {
      let activeRequests = 0;
      let peakConcurrency = 0;
      const resolvers: Array<() => void> = [];

      const fetchMock = vi.fn<typeof fetch>((input) => {
        activeRequests += 1;
        peakConcurrency = Math.max(peakConcurrency, activeRequests);

        const url = getRequestUrl(input);
        const service = url.split("/services/")[1];

        return new Promise<Response>((resolve) => {
          resolvers.push(() => {
            activeRequests -= 1;
            resolve(jsonResponse({ [service]: [] }));
          });
        });
      });
      vi.stubGlobal("fetch", fetchMock);

      // 3 roads * 6 services = 18 total requests
      const feedPromise = getAutobahnFeed(
        createA3CorridorRoute({ autobahnIds: ["A3", "A5", "A7"] }),
      );

      // Wait a microtask tick for workers to launch initial batch
      await Promise.resolve();
      expect(activeRequests).toBe(6);
      expect(peakConcurrency).toBe(6);

      // Drain all deferred fetches wave by wave
      while (resolvers.length > 0) {
        const next = resolvers.shift();
        next?.();
        await Promise.resolve();
        await Promise.resolve();
      }

      const result = await feedPromise;
      expect(fetchMock).toHaveBeenCalledTimes(18);
      expect(peakConcurrency).toBe(6);
      expect(activeRequests).toBe(0);
      expect(result.roadsQueried).toEqual(["A3", "A5", "A7"]);
      expect(result.degradedSources).toEqual([]);
    });

    it("degrades gracefully on HTTP 500, timeout, network error, malformed JSON, and invalid envelope without caching failures", async () => {
      vi.useFakeTimers();

      let warningAttempts = 0;
      let closureAttempts = 0;
      let webcamAttempts = 0;
      let parkingAttempts = 0;
      let evAttempts = 0;

      const fetchMock = vi.fn<typeof fetch>((input, init) => {
        const url = getRequestUrl(input);

        if (url.endsWith("/A3/services/warning")) {
          warningAttempts += 1;
          if (warningAttempts === 1) {
            return Promise.resolve(
              new Response("Upstream error", { status: 500, statusText: "Internal Server Error" }),
            );
          }
          return Promise.resolve(jsonResponse(a3WarningFixture));
        }

        if (url.endsWith("/A3/services/closure")) {
          closureAttempts += 1;
          if (closureAttempts === 1) {
            return createHangingFetch()(input, init);
          }
          return Promise.resolve(jsonResponse(a3ClosureFixture));
        }

        if (url.endsWith("/A3/services/webcam")) {
          webcamAttempts += 1;
          if (webcamAttempts === 1) {
            return Promise.resolve(
              new Response("{invalid json", {
                status: 200,
                headers: { "content-type": "application/json" },
              }),
            );
          }
          return Promise.resolve(jsonResponse(a3WebcamFixture));
        }

        if (url.endsWith("/A3/services/parking_lorry")) {
          parkingAttempts += 1;
          if (parkingAttempts === 1) {
            return Promise.resolve(jsonResponse({ wrong_key: [] }));
          }
          return Promise.resolve(jsonResponse(a3ParkingFixture));
        }

        if (url.endsWith("/A3/services/electric_charging_station")) {
          evAttempts += 1;
          if (evAttempts === 1) {
            return Promise.reject(new TypeError("socket hang up"));
          }
          return Promise.resolve(jsonResponse(a3EvFixture));
        }

        if (url.endsWith("/A3/services/roadworks")) {
          return Promise.resolve(jsonResponse(a3RoadworksFixture));
        }

        return Promise.resolve(new Response("Not Found", { status: 404 }));
      });
      vi.stubGlobal("fetch", fetchMock);

      // First call: 5 services fail (HTTP 500, 8s timeout, malformed JSON, invalid envelope, network error), 1 succeeds
      const firstPromise = getAutobahnFeed(createA3CorridorRoute());
      await vi.advanceTimersByTimeAsync(DEFAULT_HTTP_TIMEOUT_MS);
      const firstResult = await firstPromise;

      expect(vi.getTimerCount()).toBe(0);
      expect(firstResult.roadsQueried).toEqual(["A3"]);
      expect(firstResult.roadworks).toHaveLength(4);
      expect(firstResult.closures).toEqual([]);
      expect(firstResult.warnings).toEqual([]);
      expect(firstResult.webcams).toEqual([]);
      expect(firstResult.parking).toEqual([]);
      expect(firstResult.evStations).toEqual([]);
      expect(firstResult.degradedSources).toEqual([
        "A3:closure",
        "A3:warning",
        "A3:webcam",
        "A3:parking_lorry",
        "A3:electric_charging_station",
      ]);

      // Immediate retry: healthy service stays cached, previously failed services retry and recover
      const retryResult = await getAutobahnFeed(createA3CorridorRoute());
      expect(retryResult.degradedSources).toEqual([]);
      expect(retryResult.closures).toHaveLength(2);
      expect(retryResult.warnings).toHaveLength(1);
      expect(retryResult.webcams).toHaveLength(2);
      expect(retryResult.parking).toHaveLength(1);
      expect(retryResult.roadworks).toHaveLength(4);
      expect(retryResult.evStations).toHaveLength(4);
      // 6 calls initially + 5 retried failed endpoints (roadworks served from cache)
      expect(fetchMock).toHaveBeenCalledTimes(11);
    });

    it("handles fallback titles, mixed description types, and corridor-mode multi-road deduplication", async () => {
      const fetchMock = vi.fn<typeof fetch>(async (input) => {
        const url = getRequestUrl(input);
        if (url.endsWith("/A3/services/warning")) {
          return jsonResponse({
            warning: [
              {
                identifier: "warn-subtitle-fallback",
                title: "   ",
                subtitle: "Gefahr durch Gegenstände",
                description: ["Achtung", 42, null, "  Rechter Fahrstreifen  "],
                coordinate: { lat: "50.015", long: "8.862" },
                isBlocked: null,
              },
              {
                identifier: "warn-no-title-or-subtitle",
                title: "",
                subtitle: "   ",
                description: ["Should be dropped"],
                coordinate: { lat: "50.015", long: "8.862" },
              },
            ],
          });
        }
        if (url.endsWith("/A5/services/warning")) {
          return jsonResponse({
            warning: [
              {
                identifier: "warn-subtitle-fallback",
                title: "Duplicate on A5",
                description: ["Duplicate"],
                coordinate: { lat: "50.015", long: "8.862" },
              },
            ],
          });
        }
        return emptyServiceResponse(url);
      });
      vi.stubGlobal("fetch", fetchMock);

      const result = await getAutobahnFeed(
        createA3CorridorRoute({ autobahnIds: [" A3 ", "A5", ""] }),
      );

      expect(result.roadsQueried).toEqual(["A3", "A5"]);
      expect(result.warnings).toEqual([
        {
          id: "warn-subtitle-fallback",
          roadId: "A3",
          kind: "warning",
          title: "Gefahr durch Gegenstände",
          description: ["Achtung", "Rechter Fahrstreifen"],
          point: { lat: 50.015, lon: 8.862 },
          isBlocked: false,
        },
      ]);
      expect(result.warnings[0]?.subtitle).toBeUndefined();
    });
  });
});
