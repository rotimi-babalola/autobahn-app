import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearHttpCache, UpstreamHttpError, UpstreamTimeoutError } from "@/lib/http";
import { searchPlaces } from "@/modules/route-engine/geocode";
import { isRouteEngineError, RouteEngineError } from "@/modules/route-engine/types";
import searchEmptyFixture from "../../fixtures/photon/search-empty.json";
import searchMuenchenDeFixture from "../../fixtures/photon/search-muenchen-de.json";
import searchMunichEnFixture from "../../fixtures/photon/search-munich-en.json";
import { createHangingFetch, jsonResponse } from "../helpers/http";

describe("searchPlaces", () => {
  beforeEach(() => {
    clearHttpCache();
  });

  afterEach(() => {
    clearHttpCache();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("queries Photon bounded to Germany for searchPlaces('München', 'de') and maps coordinates, labels, and BundeslandCode", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(searchMuenchenDeFixture));
    vi.stubGlobal("fetch", fetchMock);

    const results = await searchPlaces("München", "de");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const requestedUrl = new URL(String(fetchMock.mock.calls[0]?.[0]));
    expect(requestedUrl.origin + requestedUrl.pathname).toBe("https://photon.komoot.io/api/");
    expect(requestedUrl.searchParams.get("q")).toBe("München");
    expect(requestedUrl.searchParams.get("limit")).toBe("6");
    expect(requestedUrl.searchParams.get("lang")).toBe("de");
    expect(requestedUrl.searchParams.get("bbox")).toBe("5.86,47.27,15.04,55.06");

    expect(results).toEqual([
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
  });

  it("handles English queries, trims whitespace, excludes non-German border results, resolves city-states, tolerates unknown states, and deduplicates labels", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(searchMunichEnFixture));
    vi.stubGlobal("fetch", fetchMock);

    const results = await searchPlaces("  Munich  ", "en");

    const requestedUrl = new URL(String(fetchMock.mock.calls[0]?.[0]));
    expect(requestedUrl.searchParams.get("q")).toBe("Munich");
    expect(requestedUrl.searchParams.get("lang")).toBe("en");

    expect(results).toEqual([
      {
        label: "Munich, Bavaria",
        city: "Munich",
        state: "BY",
        point: { lat: 48.1371079, lon: 11.5753822 },
      },
      {
        label: "10117 Berlin",
        city: "Berlin",
        postcode: "10117",
        state: "BE",
        point: { lat: 52.5170365, lon: 13.3888599 },
      },
      {
        label: "Autohof Nord, 20095, Unknown Region",
        postcode: "20095",
        point: { lat: 53.551086, lon: 9.993682 },
      },
    ]);
  });

  it("avoids repeating city-state names when postcode, city, and state all match, and caps returned suggestions at 6", async () => {
    const manyFeatures = Array.from({ length: 8 }, (_, index) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [13.38 + index * 0.01, 52.51] },
      properties: {
        name: index === 0 ? "Berlin" : `Station ${index}`,
        postcode: `1011${index}`,
        city: "Berlin",
        state: "Berlin",
        countrycode: "DE",
      },
    }));

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ type: "FeatureCollection", features: manyFeatures }));
    vi.stubGlobal("fetch", fetchMock);

    const results = await searchPlaces("Berlin", "de");

    expect(results).toHaveLength(6);
    expect(results[0]?.label).toBe("10110 Berlin");
    expect(results[0]?.state).toBe("BE");
    expect(results[1]?.label).toBe("Station 1, 10111 Berlin");
  });

  it("retains omitted-countrycode features, derives city and state for bare city-state or locality features, and deduplicates name === city alongside street", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      jsonResponse({
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            geometry: { type: "Point", coordinates: [13.405, 52.52] },
            properties: {
              name: "Berlin",
            },
          },
          {
            type: "Feature",
            geometry: { type: "Point", coordinates: [13.3889, 52.517] },
            properties: {
              name: "Berlin",
              locality: "Mitte",
              countrycode: "DE",
            },
          },
          {
            type: "Feature",
            geometry: { type: "Point", coordinates: [13.3889, 52.517] },
            properties: {
              name: "Berlin",
              street: "Unter den Linden",
              postcode: "10117",
              city: "Berlin",
              state: "Berlin",
              countrycode: "DE",
            },
          },
        ],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const results = await searchPlaces("Berlin", "de");

    expect(results).toEqual([
      {
        label: "Berlin",
        city: "Berlin",
        state: "BE",
        point: { lat: 52.52, lon: 13.405 },
      },
      {
        label: "Berlin, Mitte",
        city: "Mitte",
        state: "BE",
        point: { lat: 52.517, lon: 13.3889 },
      },
      {
        label: "Unter den Linden, 10117 Berlin",
        city: "Berlin",
        postcode: "10117",
        state: "BE",
        point: { lat: 52.517, lon: 13.3889 },
      },
    ]);
  });

  it("excludes foreign features identified only by country, tolerates nullable/unused upstream properties, and does not mislabel non-settlement city-state names as city", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      jsonResponse({
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            geometry: { type: "Point", coordinates: [7.7521, 48.5734] },
            properties: {
              name: "Strasbourg",
              postcode: "67000",
              country: "France",
            },
          },
          {
            type: "Feature",
            geometry: { type: "Point", coordinates: [11.57, 48.13] },
            properties: {
              type: "street",
              name: "Berlin",
              street: null,
              housenumber: null,
              postcode: null,
              state: "Bayern",
              district: 123,
              county: null,
              countrycode: "DE",
            },
          },
          {
            type: "Feature",
            geometry: { type: "Point", coordinates: [11.58, 48.14] },
            properties: {
              name: "Hamburg",
              state: "Bayern",
              countrycode: "DE",
            },
          },
        ],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const results = await searchPlaces("Berlin", "de");

    expect(results).toEqual([
      {
        label: "Berlin, Bayern",
        state: "BY",
        point: { lat: 48.13, lon: 11.57 },
      },
      {
        label: "Hamburg, Bayern",
        state: "BY",
        point: { lat: 48.14, lon: 11.58 },
      },
    ]);
  });

  it("throws GEOCODE_EMPTY without calling fetch on blank or oversized queries and when Photon returns no usable German features", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(searchEmptyFixture))
      .mockResolvedValueOnce(
        jsonResponse({
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              geometry: { type: "Point", coordinates: [13.05501, 47.80949] },
              properties: { name: "Salzburg", countrycode: "AT" },
            },
            {
              type: "Feature",
              geometry: { type: "Point", coordinates: [10.0, 50.0] },
              properties: { countrycode: "DE" },
            },
          ],
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const blankErr = await searchPlaces("   ", "de").catch((e: unknown) => e);
    expect(isRouteEngineError(blankErr)).toBe(true);
    expect((blankErr as RouteEngineError).code).toBe("GEOCODE_EMPTY");

    const oversizedErr = await searchPlaces("a".repeat(201), "de").catch((e: unknown) => e);
    expect(isRouteEngineError(oversizedErr)).toBe(true);
    expect((oversizedErr as RouteEngineError).code).toBe("GEOCODE_EMPTY");
    expect(fetchMock).not.toHaveBeenCalled();

    const emptyErr = await searchPlaces("zzzzzznotaplace", "de").catch((e: unknown) => e);
    expect(isRouteEngineError(emptyErr)).toBe(true);
    expect((emptyErr as RouteEngineError).code).toBe("GEOCODE_EMPTY");

    const filteredErr = await searchPlaces("Salzburg", "de").catch((e: unknown) => e);
    expect(isRouteEngineError(filteredErr)).toBe(true);
    expect((filteredErr as RouteEngineError).code).toBe("GEOCODE_EMPTY");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("caches repeated normalized queries per language while isolating en vs de", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(searchMuenchenDeFixture))
      .mockResolvedValueOnce(jsonResponse(searchMunichEnFixture));
    vi.stubGlobal("fetch", fetchMock);

    const first = await searchPlaces("München", "de");
    const cached = await searchPlaces("  münchen  ", "de");
    const english = await searchPlaces("München", "en");

    expect(cached).toEqual(first);
    expect(english[0]?.label).toBe("Munich, Bavaria");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("aborts hung Photon requests after 8000ms with UPSTREAM_UNAVAILABLE and cleans up timers", async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockImplementationOnce(createHangingFetch())
      .mockResolvedValueOnce(jsonResponse(searchMuenchenDeFixture));
    vi.stubGlobal("fetch", fetchMock);

    const pending = searchPlaces("München", "de");
    const caught = pending.catch((error: unknown) => error);

    await vi.advanceTimersByTimeAsync(7_999);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    const error = await caught;

    expect(vi.getTimerCount()).toBe(0);
    expect(isRouteEngineError(error)).toBe(true);
    if (isRouteEngineError(error)) {
      expect(error.code).toBe("UPSTREAM_UNAVAILABLE");
      expect(error.cause).toBeInstanceOf(UpstreamTimeoutError);
    }

    // Timeout failure must not be cached, so an immediate retry succeeds
    const recovered = await searchPlaces("München", "de");
    expect(recovered[0]?.state).toBe("BY");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("falls back to Open-Meteo when Photon is unreachable for prefix queries like 'duisbur'", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError("connect ECONNREFUSED 116.202.51.114:443"))
      .mockResolvedValueOnce(
        jsonResponse({
          results: [
            {
              id: 2934691,
              name: "Duisburg",
              latitude: 51.43247,
              longitude: 6.76516,
              country_code: "DE",
              country: "Germany",
              admin1: "North Rhine-Westphalia",
              admin4: "Duisburg",
              postcodes: ["47259"],
            },
            {
              id: 2813505,
              name: "Wedau",
              latitude: 51.3921,
              longitude: 6.79387,
              country_code: "DE",
              country: "Germany",
              admin1: "North Rhine-Westphalia",
              admin4: "Duisburg",
            },
          ],
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const results = await searchPlaces("duisbur", "en");

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const fallbackUrl = new URL(String(fetchMock.mock.calls[1]?.[0]));
    expect(fallbackUrl.origin + fallbackUrl.pathname).toBe(
      "https://geocoding-api.open-meteo.com/v1/search",
    );
    expect(fallbackUrl.searchParams.get("name")).toBe("duisbur");
    expect(fallbackUrl.searchParams.get("countryCode")).toBe("DE");
    expect(fallbackUrl.searchParams.get("language")).toBe("en");

    expect(results).toEqual([
      {
        label: "Duisburg, North Rhine-Westphalia",
        city: "Duisburg",
        state: "NW",
        point: { lat: 51.43247, lon: 6.76516 },
      },
      {
        label: "Wedau, Duisburg, North Rhine-Westphalia",
        city: "Duisburg",
        state: "NW",
        point: { lat: 51.3921, lon: 6.79387 },
      },
    ]);
  });

  it("falls back to Nominatim when Photon is unreachable and Open-Meteo returns no matches (e.g. postcodes or street addresses)", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError("connect ECONNREFUSED 116.202.51.114:443"))
      .mockResolvedValueOnce(jsonResponse({ generationtime_ms: 0.1 }))
      .mockResolvedValueOnce(
        jsonResponse([
          {
            lat: "51.4326231",
            lon: "6.7678271",
            name: "47051",
            display_name: "47051, Duisburg, Nordrhein-Westfalen, Deutschland",
            address: {
              postcode: "47051",
              city: "Duisburg",
              state: "Nordrhein-Westfalen",
              "ISO3166-2-lvl4": "DE-NW",
              country: "Deutschland",
              country_code: "de",
            },
          },
        ]),
      );
    vi.stubGlobal("fetch", fetchMock);

    const results = await searchPlaces("47051", "de");

    expect(fetchMock).toHaveBeenCalledTimes(3);
    const nominatimUrl = new URL(String(fetchMock.mock.calls[2]?.[0]));
    expect(nominatimUrl.origin + nominatimUrl.pathname).toBe(
      "https://nominatim.openstreetmap.org/search",
    );
    expect(nominatimUrl.searchParams.get("q")).toBe("47051");
    expect(nominatimUrl.searchParams.get("countrycodes")).toBe("de");

    expect(results).toEqual([
      {
        label: "47051 Duisburg, Nordrhein-Westfalen",
        city: "Duisburg",
        postcode: "47051",
        state: "NW",
        point: { lat: 51.4326231, lon: 6.7678271 },
      },
    ]);
  });

  it("throws GEOCODE_EMPTY when Photon is unavailable and fallback providers confirm zero matches", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError("connect ECONNREFUSED"))
      .mockResolvedValueOnce(jsonResponse({ generationtime_ms: 0.1 }))
      .mockResolvedValueOnce(jsonResponse([]));
    vi.stubGlobal("fetch", fetchMock);

    const err = await searchPlaces("zzzzzznotaplace", "en").catch((e: unknown) => e);
    expect(isRouteEngineError(err)).toBe(true);
    expect((err as RouteEngineError).code).toBe("GEOCODE_EMPTY");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("maps HTTP 5xx/429 errors, network failures, malformed JSON, and invalid schemas/coordinates to UPSTREAM_UNAVAILABLE without caching failures", async () => {
    const photonResponses: Array<() => Promise<Response>> = [
      async () => new Response("Service Unavailable", { status: 503 }),
      async () => new Response("Too Many Requests", { status: 429 }),
      async () => {
        throw new TypeError("network down");
      },
      async () => new Response("<html>oops</html>", { status: 200 }),
      async () => jsonResponse({ type: "FeatureCollection", features: "not-an-array" }),
      async () =>
        jsonResponse({
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              geometry: { type: "Point", coordinates: [200, 95] },
              properties: { name: "Invalid Coords", countrycode: "DE" },
            },
          ],
        }),
      async () => jsonResponse(searchMuenchenDeFixture),
    ];

    let photonCallIndex = 0;
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.startsWith("https://photon.komoot.io/api/")) {
        const next = photonResponses[photonCallIndex++];
        if (!next) {
          throw new Error("Unexpected extra Photon call");
        }
        return next();
      }
      return new Response("Fallback unavailable", { status: 503 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const http503Err = await searchPlaces("München", "de").catch((e: unknown) => e);
    expect(isRouteEngineError(http503Err)).toBe(true);
    if (isRouteEngineError(http503Err)) {
      expect(http503Err.code).toBe("UPSTREAM_UNAVAILABLE");
      expect(http503Err.cause).toBeInstanceOf(UpstreamHttpError);
    }

    const http429Err = await searchPlaces("München", "de").catch((e: unknown) => e);
    expect(isRouteEngineError(http429Err)).toBe(true);
    if (isRouteEngineError(http429Err)) {
      expect(http429Err.code).toBe("UPSTREAM_UNAVAILABLE");
      expect(http429Err.cause).toBeInstanceOf(UpstreamHttpError);
    }

    const netErr = await searchPlaces("München", "de").catch((e: unknown) => e);
    expect(isRouteEngineError(netErr)).toBe(true);
    expect((netErr as RouteEngineError).code).toBe("UPSTREAM_UNAVAILABLE");

    const parseErr = await searchPlaces("München", "de").catch((e: unknown) => e);
    expect(isRouteEngineError(parseErr)).toBe(true);
    expect((parseErr as RouteEngineError).code).toBe("UPSTREAM_UNAVAILABLE");

    const schemaErr = await searchPlaces("München", "de").catch((e: unknown) => e);
    expect(isRouteEngineError(schemaErr)).toBe(true);
    expect((schemaErr as RouteEngineError).code).toBe("UPSTREAM_UNAVAILABLE");

    const coordErr = await searchPlaces("München", "de").catch((e: unknown) => e);
    expect(isRouteEngineError(coordErr)).toBe(true);
    expect((coordErr as RouteEngineError).code).toBe("UPSTREAM_UNAVAILABLE");

    const recovered = await searchPlaces("München", "de");
    expect(recovered).toHaveLength(2);
    expect(photonCallIndex).toBe(7);
  });
});
