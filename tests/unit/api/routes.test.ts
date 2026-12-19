import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dynamic as geocodeDynamic, GET as getGeocode } from "@/app/api/geocode/route";
import { dynamic as roadsDynamic, GET as getRoads } from "@/app/api/roads/route";
import { clearHttpCache, DEFAULT_HTTP_TIMEOUT_MS } from "@/lib/http";
import type { PlaceSuggestion } from "@/modules/route-engine";
import type {
  ApiErrorCode,
  ApiErrorResponse,
  ApiValidationIssue,
  TripPlanRequest,
  TripPlanResponse,
} from "@/types/trip-plan";
import roadsFixture from "../../fixtures/autobahn/roads.json";
import searchEmptyFixture from "../../fixtures/photon/search-empty.json";
import searchMuenchenDeFixture from "../../fixtures/photon/search-muenchen-de.json";
import searchMunichEnFixture from "../../fixtures/photon/search-munich-en.json";
import { createHangingFetch, getRequestUrl, jsonResponse } from "../helpers/http";

const TRIP_PLAN_TYPES_PATH = path.resolve(import.meta.dirname, "../../../src/types/trip-plan.ts");

async function expectSanitized503(
  response: Response,
  forbiddenSubstrings: readonly string[],
): Promise<void> {
  expect(response.status).toBe(503);
  expect(response.headers.get("content-type")).toContain("application/json");

  const rawBody = await response.text();
  for (const forbidden of forbiddenSubstrings) {
    expect(rawBody).not.toContain(forbidden);
  }

  const body = JSON.parse(rawBody) as ApiErrorResponse;
  expect(body.error.code).toBe("UPSTREAM_UNAVAILABLE");
  expect(body.error.issues).toBeUndefined();
}

describe("client-safe BFF API contracts (src/types/trip-plan.ts)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("imports cleanly in a browser runtime without triggering server-only or reading TANKERKOENIG_API_KEY", async () => {
    const envGetter = vi.fn(() => "canary-secret-do-not-read");
    const originalEnv = process.env;
    const guardedEnv = new Proxy(originalEnv, {
      get(target, prop, receiver) {
        if (prop === "TANKERKOENIG_API_KEY") {
          return envGetter();
        }
        return Reflect.get(target, prop, receiver);
      },
    });

    vi.resetModules();
    vi.stubGlobal("window", {});
    vi.stubGlobal("process", { ...process, env: guardedEnv });

    const mod = await import("@/types/trip-plan");
    expect(Object.keys(mod)).toEqual([]);
    expect(envGetter).not.toHaveBeenCalled();

    const source = readFileSync(TRIP_PLAN_TYPES_PATH, "utf8");
    expect(source).not.toContain("server-only");
    expect(source).not.toContain("TANKERKOENIG_API_KEY");
    expect(source).not.toContain("process.env");
    expect(source).not.toMatch(/^\s*import\s+(?!type\b)/m);
    expect(source).not.toMatch(/^\s*export\s+(?!type\b|interface\b)/m);
  });

  it("exposes structurally valid TripPlanRequest, TripPlanResponse, and ApiErrorResponse shapes", () => {
    const request: TripPlanRequest = {
      origin: { lat: 48.1371, lon: 11.5754 },
      destination: { lat: 53.5511, lon: 9.9937 },
      departureIso: "2026-04-15T10:00:00.000Z",
      vehicleType: "e10",
    };

    const response: TripPlanResponse = {
      route: {
        mode: "trip",
        departureIso: "2026-04-15T10:00:00.000Z",
        distanceKm: 750,
        durationMinutes: 420,
        geometry: [request.origin, request.destination],
        autobahnIds: ["A9", "A7"],
        waypoints: [],
        statesCrossed: ["BY", "HH"],
      },
      autobahn: {
        roadsQueried: ["A9", "A7"],
        roadworks: [],
        closures: [],
        warnings: [],
        webcams: [],
        parking: [],
        evStations: [],
        degradedSources: [],
      },
      intelligence: {
        weatherAlongRoute: [],
        alerts: [],
        holidayAdvisories: [],
        summary: { overallRisk: "low", reasons: ["clear_conditions"] },
        degradedSources: [],
      },
      stops: {
        vehicleType: "e10",
        isDemoPrices: true,
        fuelStops: [],
        evStops: [],
        degradedSources: [],
      },
      degradedSources: [],
    };

    const codes: ApiErrorCode[] = [
      "VALIDATION_ERROR",
      "GEOCODE_EMPTY",
      "ROUTE_NOT_FOUND",
      "UPSTREAM_UNAVAILABLE",
      "INTERNAL_ERROR",
    ];
    const issue: ApiValidationIssue = { path: "q", message: "Required" };
    const errorPayload: ApiErrorResponse = {
      error: {
        code: codes[0],
        message: "Invalid request parameters.",
        issues: [issue],
      },
    };

    expect(response.route.mode).toBe("trip");
    expect(response.degradedSources).toEqual([]);
    expect(errorPayload.error.code).toBe("VALIDATION_ERROR");
    expect(errorPayload.error.issues).toEqual([issue]);
  });
});

describe("BFF discovery endpoints", () => {
  beforeEach(() => {
    clearHttpCache();
  });

  afterEach(() => {
    clearHttpCache();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  describe("GET /api/geocode", () => {
    it("opts into dynamic server execution", () => {
      expect(geocodeDynamic).toBe("force-dynamic");
    });

    it("returns 200 with PlaceSuggestion[] for valid de and en queries and defaults omitted lang to en", async () => {
      const fetchMock = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(jsonResponse(searchMuenchenDeFixture))
        .mockResolvedValueOnce(jsonResponse(searchMunichEnFixture))
        .mockResolvedValueOnce(jsonResponse(searchMunichEnFixture));
      vi.stubGlobal("fetch", fetchMock);

      const deResponse = await getGeocode(
        new Request("http://localhost/api/geocode?q=M%C3%BCnchen&lang=de"),
      );
      expect(deResponse.status).toBe(200);
      expect(deResponse.headers.get("content-type")).toContain("application/json");
      const deBody = (await deResponse.json()) as PlaceSuggestion[];
      expect(deBody).toEqual([
        {
          label: "München, Bayern",
          city: "München",
          state: "BY",
          point: { lat: 48.1371079, lon: 11.5753822 },
        },
        {
          label: "Marienplatz 1, 80331 München, Bayern",
          city: "München",
          postcode: "80331",
          state: "BY",
          point: { lat: 48.13743, lon: 11.57549 },
        },
      ]);

      const explicitEnResponse = await getGeocode(
        new Request("http://localhost/api/geocode?q=Munich&lang=en"),
      );
      expect(explicitEnResponse.status).toBe(200);
      expect(explicitEnResponse.headers.get("content-type")).toContain("application/json");
      const explicitEnBody = (await explicitEnResponse.json()) as PlaceSuggestion[];
      expect(explicitEnBody[0]).toEqual({
        label: "Munich, Bavaria",
        city: "Munich",
        state: "BY",
        point: { lat: 48.1371079, lon: 11.5753822 },
      });

      const omittedLangResponse = await getGeocode(
        new Request("http://localhost/api/geocode?q=%20%20Bavaria%20%20"),
      );
      expect(omittedLangResponse.status).toBe(200);
      expect(omittedLangResponse.headers.get("content-type")).toContain("application/json");
      const omittedLangBody = (await omittedLangResponse.json()) as PlaceSuggestion[];
      expect(omittedLangBody[0]?.label).toBe("Munich, Bavaria");

      expect(fetchMock).toHaveBeenCalledTimes(3);
      const deUrl = new URL(getRequestUrl(fetchMock.mock.calls[0][0]));
      expect(deUrl.searchParams.get("q")).toBe("München");
      expect(deUrl.searchParams.get("lang")).toBe("de");

      const explicitEnUrl = new URL(getRequestUrl(fetchMock.mock.calls[1][0]));
      expect(explicitEnUrl.searchParams.get("q")).toBe("Munich");
      expect(explicitEnUrl.searchParams.get("lang")).toBe("en");

      const omittedLangUrl = new URL(getRequestUrl(fetchMock.mock.calls[2][0]));
      expect(omittedLangUrl.searchParams.get("q")).toBe("Bavaria");
      expect(omittedLangUrl.searchParams.get("lang")).toBe("en");
    });

    it("returns 200 [] when Photon returns no German matches (GEOCODE_EMPTY)", async () => {
      const fetchMock = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(jsonResponse(searchEmptyFixture));
      vi.stubGlobal("fetch", fetchMock);

      const response = await getGeocode(
        new Request("http://localhost/api/geocode?q=zzzznotaplace&lang=en"),
      );

      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toContain("application/json");
      expect(await response.json()).toEqual([]);
    });

    it("returns 400 VALIDATION_ERROR with field issues without calling fetch for missing, blank, oversized q or invalid lang", async () => {
      const fetchMock = vi.fn<typeof fetch>();
      vi.stubGlobal("fetch", fetchMock);

      const invalidCases = [
        { url: "http://localhost/api/geocode", expectedPath: "q" },
        { url: "http://localhost/api/geocode?q=", expectedPath: "q" },
        { url: "http://localhost/api/geocode?q=%20%20%20", expectedPath: "q" },
        { url: `http://localhost/api/geocode?q=${"a".repeat(201)}`, expectedPath: "q" },
        { url: "http://localhost/api/geocode?q=Munich&lang=fr", expectedPath: "lang" },
        { url: "http://localhost/api/geocode?q=Munich&lang=", expectedPath: "lang" },
      ];

      for (const { url, expectedPath } of invalidCases) {
        const response = await getGeocode(new Request(url));
        expect(response.status).toBe(400);
        expect(response.headers.get("content-type")).toContain("application/json");

        const body = (await response.json()) as ApiErrorResponse;
        expect(body.error.code).toBe("VALIDATION_ERROR");
        expect(body.error.issues).toEqual(
          expect.arrayContaining([expect.objectContaining({ path: expectedPath })]),
        );
      }

      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("returns 503 UPSTREAM_UNAVAILABLE on Photon HTTP 500 without leaking upstream URLs", async () => {
      const fetchMock = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(new Response("Internal Photon Error", { status: 500 }));
      vi.stubGlobal("fetch", fetchMock);

      const response = await getGeocode(
        new Request("http://localhost/api/geocode?q=Munich&lang=en"),
      );
      await expectSanitized503(response, ["photon.komoot.io", "Internal Photon Error"]);
    });

    it("returns 503 UPSTREAM_UNAVAILABLE on 8-second Photon timeout with zero leaked timers", async () => {
      vi.useFakeTimers();
      const fetchMock = vi.fn<typeof fetch>().mockImplementationOnce(createHangingFetch());
      vi.stubGlobal("fetch", fetchMock);

      const responsePromise = getGeocode(
        new Request("http://localhost/api/geocode?q=Munich&lang=de"),
      );

      await vi.advanceTimersByTimeAsync(DEFAULT_HTTP_TIMEOUT_MS);
      const response = await responsePromise;

      expect(vi.getTimerCount()).toBe(0);
      await expectSanitized503(response, ["photon.komoot.io"]);
    });
  });

  describe("GET /api/roads", () => {
    it("opts into dynamic server execution", () => {
      expect(roadsDynamic).toBe("force-dynamic");
    });

    it("returns 200 with normalized Autobahn road IDs from the roads fixture", async () => {
      const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(jsonResponse(roadsFixture));
      vi.stubGlobal("fetch", fetchMock);

      const response = await getRoads();
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toContain("application/json");
      expect(await response.json()).toEqual(["A1", "A2", "A3", "A5", "A7", "A9", "A100", "A995"]);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(getRequestUrl(fetchMock.mock.calls[0][0])).toBe(
        "https://verkehr.autobahn.de/o/autobahn/",
      );
    });

    it("returns 503 UPSTREAM_UNAVAILABLE on HTTP 503, malformed JSON, or invalid payload schema without leaking upstream URLs", async () => {
      const fetchMock = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(new Response("Autobahn outage", { status: 503 }))
        .mockResolvedValueOnce(new Response("<html>bad gateway</html>", { status: 200 }))
        .mockResolvedValueOnce(jsonResponse({ unexpected: true }));
      vi.stubGlobal("fetch", fetchMock);

      for (let attempt = 0; attempt < 3; attempt += 1) {
        const response = await getRoads();
        await expectSanitized503(response, [
          "verkehr.autobahn.de",
          "Autobahn outage",
          "unexpected",
        ]);
      }
    });

    it("returns 503 UPSTREAM_UNAVAILABLE on 8-second timeout with zero leaked timers", async () => {
      vi.useFakeTimers();
      const fetchMock = vi.fn<typeof fetch>().mockImplementationOnce(createHangingFetch());
      vi.stubGlobal("fetch", fetchMock);

      const responsePromise = getRoads();
      await vi.advanceTimersByTimeAsync(DEFAULT_HTTP_TIMEOUT_MS);
      const response = await responsePromise;

      expect(vi.getTimerCount()).toBe(0);
      await expectSanitized503(response, ["verkehr.autobahn.de"]);
    });
  });
});
