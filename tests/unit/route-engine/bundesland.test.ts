import { describe, expect, it } from "vitest";
import type { BundeslandCode as DomainBundeslandCode } from "@/lib/domain";
import type { GeoPoint as LibGeoPoint } from "@/lib/geo";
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
import { resolveBundeslandCode } from "@/modules/route-engine/bundesland";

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
