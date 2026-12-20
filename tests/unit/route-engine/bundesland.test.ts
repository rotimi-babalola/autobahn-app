import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BundeslandCode as DomainBundeslandCode } from "@/lib/domain";
import type { GeoPoint as LibGeoPoint } from "@/lib/geo";
import { clearHttpCache } from "@/lib/http";
import {
  isRouteEngineError,
  RouteEngineError,
  type BundeslandCode,
  type GeocodeLanguage,
  type GeoPoint,
  type PlaceSuggestion,
  type RouteContext,
  type RouteEngineErrorCode,
  type RouteWaypoint,
} from "@/modules/route-engine/types";
import {
  resolveBundeslandByCoordinates,
  resolveBundeslandByPostcode,
  resolveBundeslandCode,
  resolveBundeslandForPoint,
  resolveCityStateCode,
} from "@/modules/route-engine/bundesland";
import openPlz60311Fixture from "../../fixtures/openplz/localities-60311.json";
import reverseBayernFixture from "../../fixtures/photon/reverse-bayern.json";
import reverseBerlinCityStateFixture from "../../fixtures/photon/reverse-berlin-city-state.json";
import reverseForeignAustriaFixture from "../../fixtures/photon/reverse-foreign-austria.json";
import reverseMissingStatePostcodeFixture from "../../fixtures/photon/reverse-missing-state-postcode.json";
import searchEmptyFixture from "../../fixtures/photon/search-empty.json";
import { createHangingFetch, jsonResponse } from "../helpers/http";

describe("route-engine boundary contracts and RouteEngineError", () => {
  it("constructs typed RouteEngineError instances with code, message, and optional cause and discriminates them via isRouteEngineError", () => {
    const rootCause = new Error("socket hang up");
    const codes: readonly RouteEngineErrorCode[] = [
      "GEOCODE_EMPTY",
      "ROUTE_NOT_FOUND",
      "UPSTREAM_UNAVAILABLE",
    ];

    for (const code of codes) {
      const error = new RouteEngineError(code, `Failure: ${code}`, { cause: rootCause });
      expect(error).toBeInstanceOf(Error);
      expect(error).toBeInstanceOf(RouteEngineError);
      expect(error.name).toBe("RouteEngineError");
      expect(error.code).toBe(code);
      expect(error.message).toBe(`Failure: ${code}`);
      expect(error.cause).toBe(rootCause);
      expect(isRouteEngineError(error)).toBe(true);
    }

    expect(isRouteEngineError(new Error("plain error"))).toBe(false);
    expect(isRouteEngineError({ code: "GEOCODE_EMPTY" })).toBe(false);
    expect(isRouteEngineError(null)).toBe(false);
    expect(isRouteEngineError(undefined)).toBe(false);
  });

  it("re-exports canonical BundeslandCode and GeoPoint compatible with shared lib types and exposes full RouteContext contract", () => {
    const state: BundeslandCode = "BY";
    const domainState: DomainBundeslandCode = state;
    const point: GeoPoint = { lat: 48.137154, lon: 11.576124 };
    const libPoint: LibGeoPoint = point;
    const lang: GeocodeLanguage = "de";

    const origin: PlaceSuggestion = {
      label: "München, Bayern",
      city: "München",
      postcode: "80331",
      state: domainState,
      point: libPoint,
    };

    const waypoint: RouteWaypoint = {
      point: libPoint,
      distanceFromStartKm: 0,
      etaIso: "2026-06-01T08:00:00.000Z",
      state: domainState,
    };

    const route: RouteContext = {
      mode: "trip",
      origin,
      departureIso: "2026-06-01T08:00:00.000Z",
      distanceKm: 12.5,
      durationMinutes: 14,
      geometry: [libPoint],
      autobahnIds: ["A9"],
      waypoints: [waypoint],
      statesCrossed: [domainState],
    };

    expect(lang).toBe("de");
    expect(route.statesCrossed).toEqual(["BY"]);
    expect(route.origin?.point).toEqual({ lat: 48.137154, lon: 11.576124 });
  });
});

describe("resolveBundeslandCode", () => {
  it("maps all 16 canonical two-letter codes and ISO-3166-2 DE-* codes case-insensitively", () => {
    const allCodes: readonly BundeslandCode[] = [
      "BW",
      "BY",
      "BE",
      "BB",
      "HB",
      "HH",
      "HE",
      "MV",
      "NI",
      "NW",
      "RP",
      "SL",
      "SN",
      "ST",
      "SH",
      "TH",
    ];

    for (const code of allCodes) {
      expect(resolveBundeslandCode(code)).toBe(code);
      expect(resolveBundeslandCode(`  ${code.toLowerCase()}  `)).toBe(code);
      expect(resolveBundeslandCode(`DE-${code}`)).toBe(code);
      expect(resolveBundeslandCode(`de_${code.toLowerCase()}`)).toBe(code);
    }
  });

  it("maps all 16 German federal states across German names, English names, umlauts, ASCII transliterations, punctuation variants, and official titles", () => {
    const variants: ReadonlyArray<readonly [string, BundeslandCode]> = [
      ["Baden-Württemberg", "BW"],
      ["Baden-Wuerttemberg", "BW"],
      ["Baden Wurttemberg", "BW"],
      ["Land Baden-Württemberg", "BW"],
      ["Bayern", "BY"],
      ["Bavaria", "BY"],
      ["Freistaat Bayern", "BY"],
      ["Berlin", "BE"],
      ["Land Berlin", "BE"],
      ["Brandenburg", "BB"],
      ["Land Brandenburg", "BB"],
      ["Bremen", "HB"],
      ["Freie Hansestadt Bremen", "HB"],
      ["Hansestadt Bremen", "HB"],
      ["Hamburg", "HH"],
      ["Freie und Hansestadt Hamburg", "HH"],
      ["Hansestadt Hamburg", "HH"],
      ["Hessen", "HE"],
      ["Hesse", "HE"],
      ["Mecklenburg-Vorpommern", "MV"],
      ["Mecklenburg-Western Pomerania", "MV"],
      ["Mecklenburg Western Pomerania", "MV"],
      ["Mecklenburg-West Pomerania", "MV"],
      ["Niedersachsen", "NI"],
      ["Lower Saxony", "NI"],
      ["Nordrhein-Westfalen", "NW"],
      ["North Rhine-Westphalia", "NW"],
      ["North Rhine Westphalia", "NW"],
      ["Rheinland-Pfalz", "RP"],
      ["Rhineland-Palatinate", "RP"],
      ["Saarland", "SL"],
      ["Sachsen", "SN"],
      ["Saxony", "SN"],
      ["Freistaat Sachsen", "SN"],
      ["Sachsen-Anhalt", "ST"],
      ["Saxony-Anhalt", "ST"],
      ["Saxony Anhalt", "ST"],
      ["Schleswig-Holstein", "SH"],
      ["Schleswig Holstein", "SH"],
      ["Thüringen", "TH"],
      ["Thueringen", "TH"],
      ["Thuringen", "TH"],
      ["Thuringia", "TH"],
      ["Freistaat Thüringen", "TH"],
      ["Freistaat Thueringen", "TH"],
    ];

    for (const [label, expected] of variants) {
      expect(resolveBundeslandCode(label), `failed for "${label}"`).toBe(expected);
    }
  });

  it("falls back to city-state hints (Berlin, Hamburg, Bremen, Bremerhaven) when state is missing or unrecognized, without overriding valid state names", () => {
    expect(resolveBundeslandCode(undefined, "Berlin")).toBe("BE");
    expect(resolveBundeslandCode(null, "Hamburg")).toBe("HH");
    expect(resolveBundeslandCode("", "Bremen")).toBe("HB");
    expect(resolveBundeslandCode(undefined, "Bremerhaven")).toBe("HB");
    expect(resolveBundeslandCode(undefined, "Freie und Hansestadt Hamburg")).toBe("HH");
    expect(resolveBundeslandCode("Unknown State", "Berlin")).toBe("BE");
    expect(resolveBundeslandCode(undefined, "Mitte", "Berlin")).toBe("BE");
    expect(resolveBundeslandCode("Niedersachsen", "Bremen")).toBe("NI");
    expect(resolveBundeslandCode(undefined, "München")).toBeUndefined();
    expect(resolveBundeslandCode(undefined, "Brandenburg")).toBeUndefined();

    expect(resolveCityStateCode("Berlin")).toBe("BE");
    expect(resolveCityStateCode("Freie und Hansestadt Hamburg")).toBe("HH");
    expect(resolveCityStateCode("Bremerhaven")).toBe("HB");
    expect(resolveCityStateCode("München")).toBeUndefined();
    expect(resolveCityStateCode(null)).toBeUndefined();
  });

  it("returns undefined safely for blank, nullish, prototype, unknown, and foreign values", () => {
    const invalidInputs: ReadonlyArray<string | null | undefined> = [
      undefined,
      null,
      "",
      "   ",
      "DE",
      "DE-XX",
      "XX",
      "Tirol",
      "Salzburg",
      "Zürich",
      "Alsace",
      "California",
      "constructor",
      "toString",
      "__proto__",
    ];

    for (const value of invalidInputs) {
      expect(
        resolveBundeslandCode(value),
        `expected undefined for "${String(value)}"`,
      ).toBeUndefined();
    }
  });
});

describe("resolveBundeslandByPostcode", () => {
  beforeEach(() => {
    clearHttpCache();
  });

  afterEach(() => {
    clearHttpCache();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("queries openplzapi.org for valid 5-digit German postcodes, maps federal state name and AGS keys (including nullable JSON fields), and caches hits", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(openPlz60311Fixture))
      .mockResolvedValueOnce(
        jsonResponse([{ federalState: null }, { federalState: { key: "16", name: null } }]),
      );
    vi.stubGlobal("fetch", fetchMock);

    const hessen = await resolveBundeslandByPostcode(" 60311 ");
    const cachedHessen = await resolveBundeslandByPostcode("60311");
    const thuringiaByKey = await resolveBundeslandByPostcode("99084");

    expect(hessen).toBe("HE");
    expect(cachedHessen).toBe("HE");
    expect(thuringiaByKey).toBe("TH");
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const firstUrl = new URL(String(fetchMock.mock.calls[0]?.[0]));
    expect(firstUrl.origin + firstUrl.pathname).toBe("https://openplzapi.org/de/Localities");
    expect(firstUrl.searchParams.get("postalCode")).toBe("60311");
  });

  it("short-circuits invalid postcodes with zero fetch calls", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);

    expect(await resolveBundeslandByPostcode("")).toBeUndefined();
    expect(await resolveBundeslandByPostcode("1234")).toBeUndefined();
    expect(await resolveBundeslandByPostcode("123456")).toBeUndefined();
    expect(await resolveBundeslandByPostcode("D-60311")).toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("degrades safely to undefined on HTTP errors, schema violations, and 8s timeouts without caching failures", async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("error", { status: 503 }))
      .mockResolvedValueOnce(jsonResponse({ notAnArray: true }))
      .mockImplementationOnce(createHangingFetch())
      .mockResolvedValueOnce(jsonResponse(openPlz60311Fixture));
    vi.stubGlobal("fetch", fetchMock);

    expect(await resolveBundeslandByPostcode("60311")).toBeUndefined();
    expect(await resolveBundeslandByPostcode("60311")).toBeUndefined();

    const pending = resolveBundeslandByPostcode("60311");
    await vi.advanceTimersByTimeAsync(8_000);
    expect(await pending).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);

    // Failures were not cached, so recovery succeeds immediately
    expect(await resolveBundeslandByPostcode("60311")).toBe("HE");
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });
});

describe("resolveBundeslandForPoint", () => {
  // Border-edge coordinate inside Germany's outer bounding box but just outside simplified polygons,
  // used to verify Photon /reverse + OpenPLZ fallback behavior without hitting interior polygons.
  const borderEdgePoint = { lat: 47.8095, lon: 13.051 };
  const borderEdgePointNearby = { lat: 47.8102, lon: 13.054 };
  const borderEdgePointB = { lat: 48.5734, lon: 7.7521 };
  const borderEdgePointC = { lat: 48.5834, lon: 7.7521 };
  const borderEdgePointD = { lat: 47.5596, lon: 7.5886 };

  beforeEach(() => {
    clearHttpCache();
  });

  afterEach(() => {
    clearHttpCache();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("resolves all 16 German federal states (including Berlin, Hamburg, Bremen, Bremerhaven, and Berlin-Munich A9 waypoints) offline with zero network calls", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);

    const germanSamples: ReadonlyArray<readonly [string, GeoPoint, BundeslandCode]> = [
      ["Berlin", { lat: 52.52, lon: 13.405 }, "BE"],
      ["Potsdam", { lat: 52.3906, lon: 13.0645 }, "BB"],
      ["Munich", { lat: 48.1371, lon: 11.5754 }, "BY"],
      ["Hamburg", { lat: 53.5511, lon: 9.9937 }, "HH"],
      ["Bremen", { lat: 53.0793, lon: 8.8017 }, "HB"],
      ["Bremerhaven", { lat: 53.5396, lon: 8.5809 }, "HB"],
      ["Stuttgart", { lat: 48.7758, lon: 9.1829 }, "BW"],
      ["Frankfurt", { lat: 50.1109, lon: 8.6821 }, "HE"],
      ["Schwerin", { lat: 53.6355, lon: 11.4012 }, "MV"],
      ["Hannover", { lat: 52.3759, lon: 9.732 }, "NI"],
      ["Cologne", { lat: 50.9375, lon: 6.9603 }, "NW"],
      ["Mainz", { lat: 49.9929, lon: 8.2473 }, "RP"],
      ["Saarbrücken", { lat: 49.2402, lon: 6.9969 }, "SL"],
      ["Dresden", { lat: 51.0504, lon: 13.7373 }, "SN"],
      ["Magdeburg", { lat: 52.1205, lon: 11.6276 }, "ST"],
      ["Kiel", { lat: 54.3233, lon: 10.1228 }, "SH"],
      ["Erfurt", { lat: 50.9848, lon: 11.0299 }, "TH"],
      ["A9 Dessau", { lat: 51.83, lon: 12.24 }, "ST"],
      ["A9 Hermsdorfer Kreuz", { lat: 50.89, lon: 11.86 }, "TH"],
      ["A9 Nuremberg", { lat: 49.45, lon: 11.2 }, "BY"],
    ];

    for (const [label, point, expected] of germanSamples) {
      expect(resolveBundeslandByCoordinates(point), `sync failed for ${label}`).toBe(expected);
      expect(await resolveBundeslandForPoint(point), `async failed for ${label}`).toBe(expected);
    }

    // Far-foreign coordinates short-circuit without network calls
    expect(await resolveBundeslandForPoint({ lat: 40.7128, lon: -74.006 })).toBeUndefined();
    expect(await resolveBundeslandForPoint({ lat: 48.8566, lon: 2.3522 })).toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("falls back to Photon /reverse for border-edge coordinates outside simplified polygons and caches nearby coordinates by ~2-decimal rounded grid", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(reverseBayernFixture));
    vi.stubGlobal("fetch", fetchMock);

    const first = await resolveBundeslandForPoint(borderEdgePoint);
    const nearby = await resolveBundeslandForPoint(borderEdgePointNearby);

    expect(first).toBe("BY");
    expect(nearby).toBe("BY");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const requestedUrl = new URL(String(fetchMock.mock.calls[0]?.[0]));
    expect(requestedUrl.origin + requestedUrl.pathname).toBe("https://photon.komoot.io/reverse");
    expect(requestedUrl.searchParams.get("lat")).toBe(String(borderEdgePoint.lat));
    expect(requestedUrl.searchParams.get("lon")).toBe(String(borderEdgePoint.lon));
    expect(requestedUrl.searchParams.get("lang")).toBe("de");
  });

  it("resolves city-states directly from Photon /reverse city or name hints without calling openplzapi.org", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(reverseBerlinCityStateFixture))
      .mockResolvedValueOnce(
        jsonResponse({
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              geometry: { type: "Point", coordinates: [13.4, 52.53] },
              properties: {
                name: "Berlin",
                city: "Mitte",
                countrycode: "DE",
              },
            },
          ],
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const state = await resolveBundeslandForPoint(borderEdgePoint);
    const stateFromName = await resolveBundeslandForPoint(borderEdgePointB);

    expect(state).toBe("BE");
    expect(stateFromName).toBe("BE");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("falls back to openplzapi.org when Photon /reverse omits state but provides a 5-digit German postcode", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(reverseMissingStatePostcodeFixture))
      .mockResolvedValueOnce(jsonResponse(openPlz60311Fixture));
    vi.stubGlobal("fetch", fetchMock);

    const state = await resolveBundeslandForPoint(borderEdgePoint);

    expect(state).toBe("HE");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("https://photon.komoot.io/reverse");
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain(
      "https://openplzapi.org/de/Localities?postalCode=60311",
    );
  });

  it("ignores foreign features (by countrycode or country), skips OpenPLZ when country is unknown, allows German country name fallback, tolerates null properties, and short-circuits invalid coordinates", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(reverseForeignAustriaFixture))
      .mockResolvedValueOnce(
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
          ],
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              geometry: { type: "Point", coordinates: [7.7521, 48.5834] },
              properties: {
                name: "Unknown Border Point",
                postcode: "67000",
                housenumber: null,
              },
            },
          ],
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              geometry: { type: "Point", coordinates: [8.6821, 50.1109] },
              properties: {
                name: "Römerberg",
                postcode: "60311",
                street: null,
                country: "Deutschland",
              },
            },
          ],
        }),
      )
      .mockResolvedValueOnce(jsonResponse(openPlz60311Fixture));
    vi.stubGlobal("fetch", fetchMock);

    expect(await resolveBundeslandForPoint({ lat: Number.NaN, lon: 11.5 })).toBeUndefined();
    expect(await resolveBundeslandForPoint({ lat: 95, lon: 11.5 })).toBeUndefined();
    expect(await resolveBundeslandForPoint({ lat: 48.1, lon: -190 })).toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();

    expect(await resolveBundeslandForPoint(borderEdgePoint)).toBeUndefined();
    expect(await resolveBundeslandForPoint(borderEdgePointB)).toBeUndefined();
    expect(await resolveBundeslandForPoint(borderEdgePointC)).toBeUndefined();
    expect(await resolveBundeslandForPoint(borderEdgePointD)).toBe("HE");
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });

  it("degrades safely to undefined on empty responses, HTTP errors, schema violations, and capped fallback timeouts without caching failures", async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(searchEmptyFixture))
      .mockResolvedValueOnce(new Response("Upstream down", { status: 502 }))
      .mockResolvedValueOnce(jsonResponse({ type: "FeatureCollection", features: "bad" }))
      .mockImplementationOnce(createHangingFetch())
      .mockResolvedValueOnce(jsonResponse(reverseBayernFixture));
    vi.stubGlobal("fetch", fetchMock);

    expect(await resolveBundeslandForPoint(borderEdgePointB)).toBeUndefined();
    expect(await resolveBundeslandForPoint(borderEdgePoint)).toBeUndefined();
    expect(await resolveBundeslandForPoint(borderEdgePoint)).toBeUndefined();

    const pending = resolveBundeslandForPoint(borderEdgePoint);
    await vi.advanceTimersByTimeAsync(2_500);
    expect(await pending).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);

    // Failures were not cached, so recovery succeeds on retry
    expect(await resolveBundeslandForPoint(borderEdgePoint)).toBe("BY");
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });
});
