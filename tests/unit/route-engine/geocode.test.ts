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

  it("aborts when all geocoding providers hang past 8000ms with UPSTREAM_UNAVAILABLE, cleans up timers, and does not cache timeouts", async () => {
    vi.useFakeTimers();
    let failAll = true;
    const fetchMock = vi.fn<typeof fetch>((input, init) => {
      if (failAll) {
        return createHangingFetch()(input, init);
      }
      return Promise.resolve(jsonResponse(searchMuenchenDeFixture));
    });
    vi.stubGlobal("fetch", fetchMock);

    const pending = searchPlaces("München", "de");
    const caught = pending.catch((error: unknown) => error);

    await vi.advanceTimersByTimeAsync(7_999);
    expect(fetchMock).toHaveBeenCalledTimes(3);

    await vi.advanceTimersByTimeAsync(1);
    const error = await caught;

    expect(vi.getTimerCount()).toBe(0);
    expect(isRouteEngineError(error)).toBe(true);
    if (isRouteEngineError(error)) {
      expect(error.code).toBe("UPSTREAM_UNAVAILABLE");
      expect(error.cause).toBeInstanceOf(UpstreamTimeoutError);
    }

    // Timeout failure must not be cached, so an immediate retry succeeds
    failAll = false;
    const recovered = await searchPlaces("München", "de");
    expect(recovered[0]?.state).toBe("BY");
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("falls back to Open-Meteo when Photon hangs past its per-provider timeout slice within the 8000ms budget", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn<typeof fetch>((input, init) => {
      const url = String(input);
      if (url.startsWith("https://photon.komoot.io/api/")) {
        return createHangingFetch()(input, init);
      }
      return Promise.resolve(
        jsonResponse({
          results: [
            {
              name: "München",
              latitude: 48.13743,
              longitude: 11.57549,
              country_code: "DE",
              country: "Germany",
              admin1: "Bayern",
              admin4: "München",
            },
          ],
        }),
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const pending = searchPlaces("München", "de");
    await vi.advanceTimersByTimeAsync(3_500);
    const results = await pending;

    expect(vi.getTimerCount()).toBe(0);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(results).toEqual([
      {
        label: "München, Bayern",
        city: "München",
        state: "BY",
        point: { lat: 48.13743, lon: 11.57549 },
      },
    ]);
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

  it("resolves Bundesland from Nominatim address.state even when ISO3166-2-lvl4 is omitted", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError("connect ECONNREFUSED"))
      .mockResolvedValueOnce(jsonResponse({ generationtime_ms: 0.1 }))
      .mockResolvedValueOnce(
        jsonResponse([
          {
            lat: "48.13743",
            lon: "11.57549",
            name: "Marienplatz",
            display_name: "Marienplatz, 80331 München, Bayern, Deutschland",
            address: {
              road: "Marienplatz",
              postcode: "80331",
              city: "München",
              state: "Bayern",
              country: "Deutschland",
              country_code: "de",
            },
          },
        ]),
      );
    vi.stubGlobal("fetch", fetchMock);

    const results = await searchPlaces("Marienplatz 80331", "de");

    expect(results).toEqual([
      {
        label: "Marienplatz, 80331 München, Bayern",
        city: "München",
        postcode: "80331",
        state: "BY",
        point: { lat: 48.13743, lon: 11.57549 },
      },
    ]);
  });

  it("throws UPSTREAM_UNAVAILABLE when Open-Meteo returns 0 matches and Nominatim fails (429/503) instead of false GEOCODE_EMPTY", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError("connect ECONNREFUSED"))
      .mockResolvedValueOnce(jsonResponse({ generationtime_ms: 0.1 }))
      .mockResolvedValueOnce(new Response("Too Many Requests", { status: 429 }));
    vi.stubGlobal("fetch", fetchMock);

    const err = await searchPlaces("47051", "de").catch((e: unknown) => e);
    expect(isRouteEngineError(err)).toBe(true);
    expect((err as RouteEngineError).code).toBe("UPSTREAM_UNAVAILABLE");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("falls through to Nominatim when Open-Meteo returns error:true, invalid schema, or out-of-range coordinates without caching invalid payloads", async () => {
    const openMeteoBadResponses = [
      jsonResponse({ error: true, reason: "Database unavailable" }),
      jsonResponse({ results: null }),
      jsonResponse({
        results: [
          {
            name: "Bad Coords",
            latitude: 95,
            longitude: 10,
            country_code: "DE",
          },
        ],
      }),
    ];

    let badIndex = 0;
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.startsWith("https://photon.komoot.io/api/")) {
        throw new TypeError("connect ECONNREFUSED");
      }
      if (url.startsWith("https://geocoding-api.open-meteo.com/v1/search")) {
        return openMeteoBadResponses[badIndex++] ?? jsonResponse({ generationtime_ms: 0.1 });
      }
      return jsonResponse([
        {
          lat: "51.4326231",
          lon: "6.7678271",
          name: "47051",
          address: {
            postcode: "47051",
            city: "Duisburg",
            state: "Nordrhein-Westfalen",
            country_code: "de",
          },
        },
      ]);
    });
    vi.stubGlobal("fetch", fetchMock);

    for (let i = 0; i < 3; i += 1) {
      clearHttpCache();
      const results = await searchPlaces("47051", "de");
      expect(results[0]?.state).toBe("NW");
    }
    expect(badIndex).toBe(3);
  });

  it("rejects blank, whitespace, non-numeric, or out-of-range Nominatim coordinates without coercing to Null Island or caching", async () => {
    const badNominatimPayloads = [
      [{ lat: "", lon: "", name: "Blank", address: { city: "Berlin", country_code: "de" } }],
      [
        {
          lat: "   ",
          lon: "13.4",
          name: "Spaces",
          address: { city: "Berlin", country_code: "de" },
        },
      ],
      [{ lat: "abc", lon: "13.4", name: "NaN", address: { city: "Berlin", country_code: "de" } }],
      [
        {
          lat: "95",
          lon: "13.4",
          name: "OutOfRange",
          address: { city: "Berlin", country_code: "de" },
        },
      ],
    ];

    let payloadIndex = 0;
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.startsWith("https://photon.komoot.io/api/")) {
        throw new TypeError("connect ECONNREFUSED");
      }
      if (url.startsWith("https://geocoding-api.open-meteo.com/v1/search")) {
        return jsonResponse({ generationtime_ms: 0.1 });
      }
      const next = badNominatimPayloads[payloadIndex++];
      if (next) {
        return jsonResponse(next);
      }
      return jsonResponse([
        {
          lat: "52.52",
          lon: "13.405",
          name: "Berlin",
          address: { city: "Berlin", state: "Berlin", country_code: "de" },
        },
      ]);
    });
    vi.stubGlobal("fetch", fetchMock);

    for (let i = 0; i < badNominatimPayloads.length; i += 1) {
      const err = await searchPlaces("10117", "de").catch((e: unknown) => e);
      expect(isRouteEngineError(err)).toBe(true);
      expect((err as RouteEngineError).code).toBe("UPSTREAM_UNAVAILABLE");
    }

    // Invalid Nominatim responses must not be cached, so recovery succeeds immediately
    const recovered = await searchPlaces("10117", "de");
    expect(recovered[0]?.point).toEqual({ lat: 52.52, lon: 13.405 });
  });

  it("skips Nominatim for incomplete postcode prefixes and <3-char queries when Open-Meteo returns no matches", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.startsWith("https://photon.komoot.io/api/")) {
        throw new TypeError("connect ECONNREFUSED");
      }
      if (url.startsWith("https://geocoding-api.open-meteo.com/v1/search")) {
        return jsonResponse({ generationtime_ms: 0.1 });
      }
      throw new Error(`Nominatim must not be called for incomplete prefix: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const shortErr = await searchPlaces("xy", "de").catch((e: unknown) => e);
    expect(isRouteEngineError(shortErr)).toBe(true);
    expect((shortErr as RouteEngineError).code).toBe("GEOCODE_EMPTY");

    const partialPostcodeErr = await searchPlaces("4705", "de").catch((e: unknown) => e);
    expect(isRouteEngineError(partialPostcodeErr)).toBe(true);
    expect((partialPostcodeErr as RouteEngineError).code).toBe("GEOCODE_EMPTY");

    // 2 calls per query (Photon + Open-Meteo), 0 Nominatim calls
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("suppresses official city-state labels like 'Land Berlin' while preserving 'Bremerhaven, Bremen' and avoiding non-settlement city mislabeling", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError("connect ECONNREFUSED"))
      .mockResolvedValueOnce(
        jsonResponse({
          results: [
            {
              name: "Berlin",
              latitude: 52.52,
              longitude: 13.405,
              country_code: "DE",
              feature_code: "PPLC",
              admin1: "Land Berlin",
              admin4: "Berlin",
            },
            {
              name: "Berlin",
              latitude: 52.5201,
              longitude: 13.4051,
              country_code: "DE",
              feature_code: "PPLC",
              admin1: "Berlin",
              admin4: "Berlin",
            },
            {
              name: "Bremerhaven",
              latitude: 53.5396,
              longitude: 8.5809,
              country_code: "DE",
              feature_code: "PPLA3",
              admin1: "Bremen",
              admin4: "Bremerhaven",
            },
            {
              name: "Bavaria",
              latitude: 48.7904,
              longitude: 11.4979,
              country_code: "DE",
              feature_code: "ADM1",
              admin1: "Bavaria",
            },
            {
              name: "Zugspitze",
              latitude: 47.4211,
              longitude: 10.9854,
              country_code: "DE",
              feature_code: "MT",
              admin1: "Bavaria",
            },
          ],
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const openMeteoResults = await searchPlaces("Berlin", "en");
    expect(openMeteoResults).toEqual([
      {
        label: "Berlin",
        city: "Berlin",
        state: "BE",
        point: { lat: 52.52, lon: 13.405 },
      },
      {
        label: "Bremerhaven, Bremen",
        city: "Bremerhaven",
        state: "HB",
        point: { lat: 53.5396, lon: 8.5809 },
      },
      {
        label: "Bavaria",
        state: "BY",
        point: { lat: 48.7904, lon: 11.4979 },
      },
      {
        label: "Zugspitze, Bavaria",
        state: "BY",
        point: { lat: 47.4211, lon: 10.9854 },
      },
    ]);

    // Nominatim must not label a POI named 'Hamburg' in Bayern as city: 'Hamburg'
    clearHttpCache();
    const nominatimMock = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError("connect ECONNREFUSED"))
      .mockResolvedValueOnce(jsonResponse({ generationtime_ms: 0.1 }))
      .mockResolvedValueOnce(
        jsonResponse([
          {
            lat: "48.14",
            lon: "11.58",
            name: "Hamburg",
            address: {
              state: "Bayern",
              country_code: "de",
            },
          },
        ]),
      );
    vi.stubGlobal("fetch", nominatimMock);

    const nominatimResults = await searchPlaces("Hamburg Bayern", "de");
    expect(nominatimResults).toEqual([
      {
        label: "Hamburg, Bayern",
        state: "BY",
        point: { lat: 48.14, lon: 11.58 },
      },
    ]);
  });
});
