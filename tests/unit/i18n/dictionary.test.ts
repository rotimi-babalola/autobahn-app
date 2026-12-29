import { describe, expect, it } from "vitest";
import { de } from "@/i18n/de";
import { en } from "@/i18n/en";
import {
  createTranslator,
  DEFAULT_LOCALE,
  dictionaries,
  getDictionary,
  isLocale,
  LOCALE_COOKIE_NAME,
  LOCALE_STORAGE_KEY,
  SUPPORTED_LOCALES,
  translate,
  translateDegradedSource,
  translateTripReason,
  translateWeatherCondition,
  translateWeatherHazard,
  type AllParityChecksTrue,
  type AssertPlaceholderParity,
  type TranslationKey,
} from "@/i18n";
import type {
  BundeslandCode,
  MapLayerKey,
  RiskLevel,
  TripReasonKey,
  VehicleFuelType,
} from "@/lib/domain";

function collectLeafEntries(obj: Record<string, unknown>, prefix = ""): Array<[string, string]> {
  const entries: Array<[string, string]> = [];
  for (const [key, value] of Object.entries(obj)) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") {
      entries.push([fullKey, value]);
    } else if (value !== null && typeof value === "object") {
      entries.push(...collectLeafEntries(value as Record<string, unknown>, fullKey));
    }
  }
  return entries;
}

function extractPlaceholderNames(template: string): string[] {
  const matches = [...template.matchAll(/\{([^{}]+)\}/g)];
  return [...new Set(matches.map((m) => m[1] ?? ""))].sort();
}

describe("bilingual EN/DE dictionary & translation helpers (#24)", () => {
  it("exports canonical locale constants and validates locales with isLocale", () => {
    expect(SUPPORTED_LOCALES).toEqual(["en", "de"]);
    expect(DEFAULT_LOCALE).toBe("en");
    expect(LOCALE_STORAGE_KEY).toBe("autobahn-copilot.locale");
    expect(LOCALE_COOKIE_NAME).toBe("NEXT_LOCALE");

    expect(isLocale("en")).toBe(true);
    expect(isLocale("de")).toBe(true);
    expect(isLocale("fr")).toBe(false);
    expect(isLocale("EN")).toBe(false);
    expect(isLocale("")).toBe(false);
    expect(isLocale(null)).toBe(false);
    expect(isLocale(undefined)).toBe(false);
    expect(isLocale(123)).toBe(false);
  });

  it("maintains 100% recursive key parity, non-empty leaves, and identical interpolation placeholders across EN and DE", () => {
    const enLeaves = collectLeafEntries(en);
    const deLeaves = collectLeafEntries(de);

    const enMap = new Map(enLeaves);
    const deMap = new Map(deLeaves);

    expect(enLeaves.length).toBeGreaterThan(80);
    expect([...deMap.keys()].sort()).toEqual([...enMap.keys()].sort());

    for (const [key, enText] of enLeaves) {
      const deText = deMap.get(key);
      expect(enText.trim().length, `EN leaf "${key}" must be non-empty`).toBeGreaterThan(0);
      expect(deText?.trim().length, `DE leaf "${key}" must be non-empty`).toBeGreaterThan(0);
      const enPlaceholders = extractPlaceholderNames(enText);
      const dePlaceholders = extractPlaceholderNames(deText ?? "");
      for (const name of enPlaceholders) {
        expect(name, `Placeholder "{${name}}" in "${key}" must be alphanumeric`).toMatch(
          /^[a-zA-Z0-9_]+$/,
        );
      }
      expect(dePlaceholders, `Placeholder mismatch between EN and DE for "${key}"`).toEqual(
        enPlaceholders,
      );
    }
  });

  it("covers all V1 risk states, fuel types, map layers, modes, demo prices, and all 16 German Bundesländer", () => {
    expect(translate("en", "modes.tripPlanner")).toBe("Trip Planner");
    expect(translate("de", "modes.tripPlanner")).toBe("Routenplaner");
    expect(translate("en", "modes.corridorExplorer")).toBe("Corridor Explorer");
    expect(translate("de", "modes.corridorExplorer")).toBe("Korridor-Explorer");

    const riskExpectations: Record<RiskLevel, { en: string; de: string }> = {
      low: { en: "Go", de: "Freie Fahrt" },
      moderate: { en: "Caution", de: "Vorsicht" },
      high: { en: "Expect Delays", de: "Verzögerungen erwarten" },
    };
    for (const [level, expected] of Object.entries(riskExpectations)) {
      expect(dictionaries.en.risk.levels[level as RiskLevel]).toBe(expected.en);
      expect(dictionaries.de.risk.levels[level as RiskLevel]).toBe(expected.de);
    }

    const fuelTypes: VehicleFuelType[] = ["e10", "e5", "diesel", "ev"];
    for (const fuelType of fuelTypes) {
      expect(getDictionary("en").fuelTypes[fuelType].length).toBeGreaterThan(0);
      expect(getDictionary("de").fuelTypes[fuelType].length).toBeGreaterThan(0);
    }

    const mapLayers: MapLayerKey[] = ["closures", "warnings", "roadworks", "stops", "weather"];
    for (const layer of mapLayers) {
      expect(getDictionary("en").map.layers[layer].length).toBeGreaterThan(0);
      expect(getDictionary("de").map.layers[layer].length).toBeGreaterThan(0);
    }

    const bundeslaender: BundeslandCode[] = [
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
    for (const code of bundeslaender) {
      expect(getDictionary("en").states[code].length).toBeGreaterThan(0);
      expect(getDictionary("de").states[code].length).toBeGreaterThan(0);
    }
    expect(getDictionary("en").states.BY).toBe("Bavaria");
    expect(getDictionary("de").states.BY).toBe("Bayern");

    expect(translate("en", "app.localeEn")).toBe("EN");
    expect(translate("en", "app.localeDe")).toBe("DE");
    expect(translate("de", "app.localeEn")).toBe("EN");
    expect(translate("de", "app.localeDe")).toBe("DE");

    expect(translate("en", "demoPrices.badge")).toBe("Demo prices");
    expect(translate("de", "demoPrices.badge")).toBe("Demopreise");
    expect(translate("en", "demoPrices.setupHint")).toContain("TANKERKOENIG_API_KEY");
    expect(translate("en", "demoPrices.setupHint")).toContain(".env.local");
    expect(translate("de", "demoPrices.setupHint")).toContain("TANKERKOENIG_API_KEY");
    expect(translate("de", "demoPrices.setupHint")).toContain(".env.local");
  });

  it("defines bilingual SEO titles, templates, and descriptions within SERP budgets and target keywords", () => {
    expect(translate("en", "seo.titleTemplate")).toBe("%s | Bahnblick");
    expect(translate("de", "seo.titleTemplate")).toBe("%s | Bahnblick");

    const enTitle = translate("en", "seo.title");
    const enDescription = translate("en", "seo.description");
    expect(enTitle.length).toBeGreaterThanOrEqual(55);
    expect(enTitle.length).toBeLessThanOrEqual(65);
    expect(enTitle).toContain("Bahnblick");
    expect(enTitle).toMatch(/autobahn/i);

    expect(enDescription.length).toBeGreaterThanOrEqual(130);
    expect(enDescription.length).toBeLessThanOrEqual(160);
    expect(enDescription).toMatch(/closures/i);
    expect(enDescription).toMatch(/roadworks/i);
    expect(enDescription).toMatch(/DWD/);
    expect(enDescription).toMatch(/NINA/);
    expect(enDescription).toMatch(/Reisewelle/);
    expect(enDescription).toMatch(/fuel/i);
    expect(enDescription).toMatch(/\bEV\b/);

    const deTitle = translate("de", "seo.title");
    const deDescription = translate("de", "seo.description");
    expect(deTitle.length).toBeGreaterThanOrEqual(55);
    expect(deTitle.length).toBeLessThanOrEqual(65);
    expect(deTitle).toContain("Bahnblick");

    expect(deDescription.length).toBeGreaterThanOrEqual(130);
    expect(deDescription.length).toBeLessThanOrEqual(160);

    const combinedDeSeo = `${deTitle} ${deDescription}`;
    expect(combinedDeSeo).toMatch(/Autobahn/);
    expect(combinedDeSeo).toMatch(/Baustellen/);
    expect(combinedDeSeo).toMatch(/Sperrungen/);
    expect(combinedDeSeo).toMatch(/DWD/);
    expect(combinedDeSeo).toMatch(/NINA/);
    expect(combinedDeSeo).toMatch(/Reisewelle/);
    expect(combinedDeSeo).toMatch(/günstig tanken/i);
    expect(combinedDeSeo).toMatch(/Laden/i);
    expect(combinedDeSeo).toMatch(/\bEV\b/);

    // Corridor page headings and SEO strings interpolate {roadId} cleanly in both locales
    expect(translate("en", "corridorPage.heading", { roadId: "A3" })).toContain("A3");
    expect(translate("de", "corridorPage.heading", { roadId: "A3" })).toContain("A3");
    expect(translate("en", "corridorPage.subtitle", { roadId: "A3" })).toContain("A3");
    expect(translate("de", "corridorPage.subtitle", { roadId: "A3" })).toContain("A3");
    expect(translate("en", "seo.corridorTitle", { roadId: "A3" })).toContain("A3");
    expect(translate("de", "seo.corridorTitle", { roadId: "A3" })).toContain("A3");
    expect(translate("en", "seo.corridorDescription", { roadId: "A3" })).toContain("A3");
    expect(translate("de", "seo.corridorDescription", { roadId: "A3" })).toContain("A3");

    // Route page headings and SEO strings interpolate {origin} and {destination} cleanly in both locales
    expect(
      translate("en", "routePage.heading", { origin: "Munich", destination: "Hamburg" }),
    ).toMatch(/Munich.*Hamburg/);
    expect(
      translate("de", "routePage.heading", { origin: "München", destination: "Hamburg" }),
    ).toMatch(/München.*Hamburg/);
    expect(
      translate("en", "routePage.subtitle", { origin: "Munich", destination: "Hamburg" }),
    ).toMatch(/Munich.*Hamburg/);
    expect(
      translate("de", "routePage.subtitle", { origin: "München", destination: "Hamburg" }),
    ).toMatch(/München.*Hamburg/);
    expect(translate("en", "seo.routeTitle", { origin: "Munich", destination: "Hamburg" })).toMatch(
      /Munich.*Hamburg/,
    );
    expect(
      translate("de", "seo.routeTitle", { origin: "München", destination: "Hamburg" }),
    ).toMatch(/München.*Hamburg/);
    expect(
      translate("en", "seo.routeDescription", { origin: "Munich", destination: "Hamburg" }),
    ).toMatch(/Munich.*Hamburg/);
    expect(
      translate("de", "seo.routeDescription", { origin: "München", destination: "Hamburg" }),
    ).toMatch(/München.*Hamburg/);
  });

  it("interpolates typed placeholders accurately in both EN and DE via translate and createTranslator", () => {
    expect(translate("en", "stops.offRouteDistance", { distance: "1.4 km" })).toBe(
      "1.4 km off route",
    );
    expect(translate("de", "stops.offRouteDistance", { distance: "1,4 km" })).toBe(
      "1,4 km abseits der Route",
    );

    const tEn = createTranslator("en");
    const tDe = createTranslator("de");
    expect(tEn("stops.savingsBadge", { savings: "-14.2 ct/L" })).toBe("-14.2 ct/L vs avg");
    expect(tDe("stops.savingsBadge", { savings: "-14,2 ct/L" })).toBe("-14,2 ct/L vs. Routen-Ø");
    expect(translate("en", "timeline.countSummaryOne")).toBe("1 item");
    expect(translate("de", "timeline.countSummaryOne")).toBe("1 Eintrag");

    // Cached translator singletons per locale
    expect(createTranslator("en")).toBe(tEn);
    expect(createTranslator("de")).toBe(tDe);

    // Prototype keys never leak through flat dictionary lookup
    expect(translate("en", "constructor.name" as TranslationKey)).toBe("constructor.name");
    expect(translate("de", "toString" as TranslationKey)).toBe("toString");
  });

  it("translates structured trip-intelligence reason keys, bare hazard/holiday keys, and falls back safely for unknown keys", () => {
    const knownReasons: TripReasonKey[] = [
      "closures_active",
      "roadworks_active",
      "warnings_active",
      "weather_ice_risk",
      "weather_heavy_rain",
      "weather_strong_wind",
      "weather_low_visibility",
      "alert_extreme",
      "alert_severe",
      "alert_moderate",
      "holiday_public",
      "holiday_bridge_day",
      "holiday_school_transition",
      "holiday_school_mid",
      "clear_conditions",
    ];

    for (const reason of knownReasons) {
      const enReason = translateTripReason("en", reason);
      const deReason = translateTripReason("de", reason);
      expect(enReason).not.toBe(reason);
      expect(deReason).not.toBe(reason);
    }

    // Also resolves bare hazard/holiday enum keys emitted by trip-intelligence
    expect(translateTripReason("en", "ice_risk")).toBe(en.weather.hazards.ice_risk);
    expect(translateTripReason("de", "ice_risk")).toBe(de.weather.hazards.ice_risk);
    expect(translateTripReason("en", "bridge_day_window")).toBe(
      en.holidays.kinds.bridge_day_window,
    );
    expect(translateTripReason("de", "bridge_day_window")).toBe(
      de.holidays.kinds.bridge_day_window,
    );

    // Safe runtime fallback for unknown keys
    expect(translateTripReason("en", "custom_upstream_note")).toBe("custom_upstream_note");
    expect(translateTripReason("de", "custom_upstream_note")).toBe("custom_upstream_note");
  });

  it("resolves known, road-scoped, and unknown degraded source identifiers cleanly", () => {
    expect(translateDegradedSource("en", "nina")).toBe("NINA civil alerts");
    expect(translateDegradedSource("de", "nina")).toBe("NINA-Warnmeldungen");
    expect(translateDegradedSource("en", "tankerkoenig")).toBe("Tankerkönig fuel prices");
    expect(translateDegradedSource("de", "tankerkoenig")).toBe("Tankerkönig-Kraftstoffpreise");

    expect(translateDegradedSource("en", "A3:warning")).toBe("A3 (Warnings)");
    expect(translateDegradedSource("de", "A3:roadworks")).toBe("A3 (Baustellen)");
    expect(translateDegradedSource("en", "A7:closure")).toBe("A7 (Closures)");
    expect(translateDegradedSource("de", "A7:closure")).toBe("A7 (Sperrungen)");

    expect(translateDegradedSource("en", "unknown_feed")).toBe("unknown_feed");
    expect(translateDegradedSource("de", "A9:custom_service")).toBe("A9 (custom_service)");
  });

  it("translates weather conditions and hazards with prototype-safe fallbacks", () => {
    expect(translateWeatherCondition("en", "sleet")).toBe("Sleet");
    expect(translateWeatherCondition("de", "sleet")).toBe("Schneeregen");
    expect(translateWeatherCondition("de", "  Rain ")).toBe("Regen");
    expect(translateWeatherCondition("en", "unusual_squall")).toBe("unusual_squall");
    expect(translateWeatherCondition("en", "   ")).toBe("--");
    expect(translateWeatherCondition("en", "constructor")).toBe("constructor");
    expect(translateWeatherCondition("de", "toString")).toBe("toString");

    expect(translateWeatherHazard("en", "ice_risk")).toBe("Ice / snow risk");
    expect(translateWeatherHazard("de", "ice_risk")).toBe("Glätte-/Eisgefahr");
    expect(translateWeatherHazard("en", "unknown_hazard")).toBe("unknown_hazard");
    expect(translateWeatherHazard("de", "constructor")).toBe("constructor");
  });

  it("enforces non-distributive compile-time placeholder parity so partial mismatches fail typecheck", () => {
    type GoodPair = AssertPlaceholderParity<
      { readonly ok: "Hello {name}"; readonly other: "Plain" },
      { readonly ok: "Hallo {name}"; readonly other: "Text" }
    >;
    const validParity: AllParityChecksTrue<GoodPair> = true;
    expect(validParity).toBe(true);

    type BadPair = AssertPlaceholderParity<
      { readonly ok: "Hello {name}"; readonly broken: "{count} items" },
      { readonly ok: "Hallo {name}"; readonly broken: "{anzahl} Einträge" }
    >;
    // @ts-expect-error Placeholder mismatch must cause AllParityChecksTrue to evaluate to false
    const invalidParity: AllParityChecksTrue<BadPair> = true;
    expect(invalidParity).toBe(true);
  });
});
