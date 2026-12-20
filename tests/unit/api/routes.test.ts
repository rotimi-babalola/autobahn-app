import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dynamic as geocodeDynamic, GET as getGeocode } from "@/app/api/geocode/route";
import { dynamic as roadsDynamic, GET as getRoads } from "@/app/api/roads/route";
import { clearHttpCache, DEFAULT_HTTP_TIMEOUT_MS } from "@/lib/http";
import { MAX_GEOCODE_QUERY_LENGTH, type PlaceSuggestion } from "@/modules/route-engine";
import type { ApiErrorResponse } from "@/types/trip-plan";
import roadsFixture from "../../fixtures/autobahn/roads.json";
import searchEmptyFixture from "../../fixtures/photon/search-empty.json";
import searchMuenchenDeFixture from "../../fixtures/photon/search-muenchen-de.json";
import searchMunichEnFixture from "../../fixtures/photon/search-munich-en.json";
import { createHangingFetch, getRequestUrl, jsonResponse } from "../helpers/http";
import { expectSanitized503 } from "./helpers";

describe("BFF API route handlers", () => {
  beforeEach(() => {
    clearHttpCache();
    vi.stubEnv("OSRM_BASE_URL", "");
    vi.stubEnv("TANKERKOENIG_API_KEY", "");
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
        {
          url: `http://localhost/api/geocode?q=${"a".repeat(MAX_GEOCODE_QUERY_LENGTH + 1)}`,
          expectedPath: "q",
        },
        {
          url: "http://localhost/api/geocode?q=Munich&lang=fr-untrusted-canary",
          expectedPath: "lang",
          expectedMessage: "Query parameter 'lang' must be 'en' or 'de'.",
          forbiddenSubstring: "fr-untrusted-canary",
        },
        {
          url: "http://localhost/api/geocode?q=Munich&lang=",
          expectedPath: "lang",
          expectedMessage: "Query parameter 'lang' must be 'en' or 'de'.",
        },
      ];

      for (const { url, expectedPath, expectedMessage, forbiddenSubstring } of invalidCases) {
        const response = await getGeocode(new Request(url));
        expect(response.status).toBe(400);
        expect(response.headers.get("content-type")).toContain("application/json");

        const rawBody = await response.text();
        if (forbiddenSubstring) {
          expect(rawBody).not.toContain(forbiddenSubstring);
        }

        const body = JSON.parse(rawBody) as ApiErrorResponse;
        expect(body.error.code).toBe("VALIDATION_ERROR");
        expect(body.error.issues).toEqual(
          expect.arrayContaining([
            expectedMessage
              ? { path: expectedPath, message: expectedMessage }
              : expect.objectContaining({ path: expectedPath }),
          ]),
        );
      }

      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("returns 503 UPSTREAM_UNAVAILABLE when Photon returns HTTP 500 and fallbacks are unavailable without leaking upstream URLs", async () => {
      const fetchMock = vi.fn<typeof fetch>(async (input) => {
        const url = getRequestUrl(input);
        if (url.startsWith("https://photon.komoot.io/api/")) {
          return new Response("Internal Photon Error", { status: 500 });
        }
        return new Response("Fallback unavailable", { status: 503 });
      });
      vi.stubGlobal("fetch", fetchMock);

      const response = await getGeocode(
        new Request("http://localhost/api/geocode?q=Munich&lang=en"),
      );
      expect(fetchMock).toHaveBeenCalledTimes(3);
      await expectSanitized503(response, [
        "photon.komoot.io",
        "open-meteo.com",
        "nominatim.openstreetmap.org",
        "Internal Photon Error",
      ]);
    });

    it("returns 503 UPSTREAM_UNAVAILABLE on 8-second timeout across hung geocoding providers with zero leaked timers", async () => {
      vi.useFakeTimers();
      const fetchMock = vi.fn<typeof fetch>().mockImplementation(createHangingFetch());
      vi.stubGlobal("fetch", fetchMock);

      const responsePromise = getGeocode(
        new Request("http://localhost/api/geocode?q=Munich&lang=de"),
      );

      await vi.advanceTimersByTimeAsync(DEFAULT_HTTP_TIMEOUT_MS);
      const response = await responsePromise;

      expect(vi.getTimerCount()).toBe(0);
      expect(fetchMock).toHaveBeenCalledTimes(3);
      await expectSanitized503(response, [
        "photon.komoot.io",
        "open-meteo.com",
        "nominatim.openstreetmap.org",
      ]);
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
