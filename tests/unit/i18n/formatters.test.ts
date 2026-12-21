import { describe, expect, it } from "vitest";
import {
  createFormatters,
  formatCivilDateRange,
  formatDateTime,
  formatDistanceKm,
  formatDurationMinutes,
  formatEtaTime,
  formatExtent,
  formatFuelPrice,
  formatNumber,
  formatPowerKw,
  formatPrecipitationMm,
  formatSavingsCents,
  formatTemperatureC,
  formatVisibility,
  formatWindSpeedKmh,
} from "@/i18n/formatters";

describe("locale-aware tabular formatters (#25)", () => {
  it("formats fuel prices to 3 decimal places with locale decimal separators", () => {
    expect(formatFuelPrice("en", 1.729)).toBe("1.729 €/L");
    expect(formatFuelPrice("de", 1.729)).toBe("1,729 €/L");
    expect(formatFuelPrice("en", 1.8)).toBe("1.800 €/L");
    expect(formatFuelPrice("de", 1.8)).toBe("1,800 €/L");
  });

  it("formats fuel savings deltas vs route average with consistent sign semantics", () => {
    expect(formatSavingsCents("en", 14)).toBe("-14 ct/L");
    expect(formatSavingsCents("de", 14)).toBe("-14 ct/L");
    expect(formatSavingsCents("en", 14.2)).toBe("-14.2 ct/L");
    expect(formatSavingsCents("de", 14.2)).toBe("-14,2 ct/L");
    expect(formatSavingsCents("en", -5.5)).toBe("+5.5 ct/L");
    expect(formatSavingsCents("de", -5.5)).toBe("+5,5 ct/L");
    expect(formatSavingsCents("en", 0)).toBe("0 ct/L");
    expect(formatSavingsCents("de", 0.04)).toBe("0 ct/L");
  });

  it("formats short off-route and long trip distances with locale separators", () => {
    expect(formatDistanceKm("en", 1.4)).toBe("1.4 km");
    expect(formatDistanceKm("de", 1.4)).toBe("1,4 km");
    expect(formatDistanceKm("en", 775)).toBe("775 km");
    expect(formatDistanceKm("en", 1250)).toBe("1,250 km");
    expect(formatDistanceKm("de", 1250)).toBe("1.250 km");
    expect(formatDistanceKm("en", 3, { fractionDigits: 1 })).toBe("3.0 km");
    expect(formatDistanceKm("de", 3, { fractionDigits: 1 })).toBe("3,0 km");
  });

  it("formats trip durations cleanly in EN and DE and guards invalid inputs", () => {
    expect(formatDurationMinutes("en", 45)).toBe("45 min");
    expect(formatDurationMinutes("de", 45)).toBe("45 Min.");
    expect(formatDurationMinutes("en", 120)).toBe("2 h");
    expect(formatDurationMinutes("de", 120)).toBe("2 Std.");
    expect(formatDurationMinutes("en", 135)).toBe("2 h 15 min");
    expect(formatDurationMinutes("de", 135)).toBe("2 Std. 15 Min.");
    expect(formatDurationMinutes("en", 0)).toBe("0 min");
    expect(formatDurationMinutes("de", -10)).toBe("0 Min.");
    expect(formatDurationMinutes("en", Number.NaN)).toBe("0 min");
  });

  it("formats EV charging power, weather measurements, and generic numbers", () => {
    expect(formatPowerKw("en", 300)).toBe("300 kW");
    expect(formatPowerKw("de", 300)).toBe("300 kW");
    expect(formatPowerKw("en", 1200)).toBe("1,200 kW");
    expect(formatPowerKw("de", 1200)).toBe("1.200 kW");

    expect(formatTemperatureC("en", -1.5)).toBe("-1.5 °C");
    expect(formatTemperatureC("de", -1.5)).toBe("-1,5 °C");
    expect(formatPrecipitationMm("en", 4.5)).toBe("4.5 mm");
    expect(formatPrecipitationMm("de", 4.5)).toBe("4,5 mm");
    expect(formatWindSpeedKmh("en", 62.4)).toBe("62 km/h");
    expect(formatWindSpeedKmh("de", 62.6)).toBe("63 km/h");

    expect(formatVisibility("en", 450)).toBe("450 m");
    expect(formatVisibility("de", 450)).toBe("450 m");
    expect(formatVisibility("en", 1500)).toBe("1.5 km");
    expect(formatVisibility("de", 1500)).toBe("1,5 km");
    expect(formatVisibility("en", 10000)).toBe("10 km");

    expect(formatNumber("en", 12345.6)).toBe("12,345.6");
    expect(formatNumber("de", 12345.6)).toBe("12.345,6");
  });

  it("formats ETA timestamps deterministically in Europe/Berlin and supports timeZone override", () => {
    // 2026-07-15T12:30:00Z is 14:30 CEST (UTC+2) in Europe/Berlin
    expect(formatEtaTime("en", "2026-07-15T12:30:00Z")).toBe("14:30");
    expect(formatEtaTime("de", "2026-07-15T12:30:00Z")).toBe("14:30");

    // 2026-01-15T12:30:00Z is 13:30 CET (UTC+1) in Europe/Berlin
    expect(formatEtaTime("en", "2026-01-15T12:30:00Z")).toBe("13:30");
    expect(formatEtaTime("de", "2026-01-15T12:30:00Z")).toBe("13:30");

    // Explicit timezone override
    expect(formatEtaTime("en", "2026-07-15T12:30:00Z", { timeZone: "UTC" })).toBe("12:30");

    // Invalid timestamp degrades safely
    expect(formatEtaTime("en", "not-a-date")).toBe("--:--");
    expect(formatEtaTime("de", "")).toBe("--:--");
  });

  it("returns cached bound formatters from createFormatters matching standalone helpers", () => {
    const enFmt = createFormatters("en");
    const deFmt = createFormatters("de");

    expect(createFormatters("en")).toBe(enFmt);
    expect(createFormatters("de")).toBe(deFmt);

    expect(enFmt.fuelPrice(1.729)).toBe("1.729 €/L");
    expect(deFmt.fuelPrice(1.729)).toBe("1,729 €/L");
    expect(enFmt.savingsCents(12.5)).toBe("-12.5 ct/L");
    expect(deFmt.savingsCents(12.5)).toBe("-12,5 ct/L");
    expect(enFmt.distanceKm(420)).toBe("420 km");
    expect(deFmt.durationMinutes(95)).toBe("1 Std. 35 Min.");
    expect(enFmt.powerKw(150)).toBe("150 kW");
    expect(deFmt.temperatureC(0.5)).toBe("0,5 °C");
    expect(deFmt.precipitationMm(2.3)).toBe("2,3 mm");
    expect(enFmt.windSpeedKmh(48)).toBe("48 km/h");
    expect(deFmt.visibility(2500)).toBe("2,5 km");
    expect(enFmt.etaTime("2026-07-15T12:30:00Z")).toBe("14:30");
    expect(enFmt.dateTime("2026-04-15T20:00:00.000+0200")).toContain("20:00");
    expect(deFmt.civilDateRange("2026-11-02", "2026-11-06")).toBe("02.11.2026 – 06.11.2026");
    expect(enFmt.extent("9.1400,49.9680,9.1650,49.9800", { lat: 49.972, lon: 9.152 })).toBe(
      "~2.2 km",
    );
    expect(deFmt.extent("9.1400,49.9680,9.1650,49.9800", { lat: 49.972, lon: 9.152 })).toBe(
      "ca. 2,2 km",
    );
    expect(deFmt.number(2500)).toBe("2.500");
  });

  it("formats strict ISO-8601 date-times in Europe/Berlin and falls back verbatim for German DD.MM.YYYY, date-only, or invalid strings", () => {
    // Die Autobahn GmbH compact timezone offset (+0200) -> 20:00 in Europe/Berlin
    const enAutobahn = formatDateTime("en", "2026-04-15T20:00:00.000+0200");
    const deAutobahn = formatDateTime("de", "2026-04-15T20:00:00.000+0200");
    expect(enAutobahn).toContain("15");
    expect(enAutobahn).toContain("20:00");
    expect(deAutobahn).toContain("15");
    expect(deAutobahn).toContain("20:00");

    // UTC Z timestamp -> CET (UTC+1) in November
    expect(formatDateTime("en", "2026-11-15T14:00:00Z")).toContain("15:00");
    expect(formatDateTime("de", "2026-11-15T14:00:00Z")).toContain("15:00");

    // Explicit timezone override
    expect(formatDateTime("en", "2026-11-15T14:00:00Z", { timeZone: "UTC" })).toContain("14:00");

    // Standard colon offset (+01:00) and minute-precision ISO
    expect(formatDateTime("en", "2026-11-10T06:30+01:00")).toContain("06:30");

    // Non-ISO German DD.MM.YYYY HH:mm MUST fall back verbatim (never misparsed as US MM.DD.YYYY)
    expect(formatDateTime("en", "10.04.2026 07:00")).toBe("10.04.2026 07:00");
    expect(formatDateTime("de", "10.04.2026 07:00")).toBe("10.04.2026 07:00");

    // Date-only and timezone-less strings fall back verbatim instead of inventing local offsets
    expect(formatDateTime("en", "2026-04-15")).toBe("2026-04-15");
    expect(formatDateTime("de", "2026-04-15T20:00:00")).toBe("2026-04-15T20:00:00");

    // Impossible calendar dates or invalid offsets fall back verbatim
    expect(formatDateTime("en", "2026-02-30T10:00:00Z")).toBe("2026-02-30T10:00:00Z");
    expect(formatDateTime("en", "2026-04-15T25:00:00Z")).toBe("2026-04-15T25:00:00Z");
    expect(formatDateTime("en", "Approx. tonight")).toBe("Approx. tonight");

    // Missing or blank inputs return null
    expect(formatDateTime("en", undefined)).toBeNull();
    expect(formatDateTime("en", "")).toBeNull();
    expect(formatDateTime("de", "   ")).toBeNull();
  });

  it("formats civil date ranges cleanly across locales and edge cases", () => {
    expect(formatCivilDateRange("de", "2026-11-02", "2026-11-06")).toBe("02.11.2026 – 06.11.2026");
    expect(formatCivilDateRange("en", "2026-11-02", "2026-11-06")).toBe(
      "Nov 02, 2026 – Nov 06, 2026",
    );

    // Identical start and end collapses to single date
    expect(formatCivilDateRange("de", "2026-10-31", "2026-10-31")).toBe("31.10.2026");
    expect(formatCivilDateRange("en", "2026-10-31", "2026-10-31")).toBe("Oct 31, 2026");

    // Missing endDate or missing startDate never produces a dangling dash
    expect(formatCivilDateRange("de", "2026-11-02", "")).toBe("02.11.2026");
    expect(formatCivilDateRange("de", "", "2026-11-06")).toBe("06.11.2026");
    expect(formatCivilDateRange("en", "   ", "2026-11-06")).toBe("Nov 06, 2026");
    expect(formatCivilDateRange("en", "", "")).toBe("");

    // Invalid calendar dates fall back verbatim
    expect(formatCivilDateRange("de", "2026-02-30", "2026-03-02")).toBe("2026-02-30 – 02.03.2026");
  });

  it("normalizes -0, handles non-finite inputs uniformly, and promotes visibility rounding across 1000 m", () => {
    expect(formatWindSpeedKmh("en", -0.2)).toBe("0 km/h");
    expect(formatTemperatureC("en", -0.04)).toBe("0 °C");
    expect(formatTemperatureC("de", -0.04)).toBe("0 °C");
    expect(formatFuelPrice("en", -0.0001)).toBe("0.000 €/L");
    expect(formatNumber("en", -0)).toBe("0");

    expect(formatVisibility("en", 999.6)).toBe("1 km");
    expect(formatVisibility("de", 999.6)).toBe("1 km");

    expect(formatNumber("en", Number.NaN)).toBe("--");
    expect(formatFuelPrice("en", Number.NaN)).toBe("-- €/L");
    expect(formatDistanceKm("de", Number.POSITIVE_INFINITY)).toBe("-- km");
    expect(formatPowerKw("en", Number.NaN)).toBe("-- kW");
    expect(formatTemperatureC("en", Number.NaN)).toBe("-- °C");
    expect(formatPrecipitationMm("de", Number.NEGATIVE_INFINITY)).toBe("-- mm");
    expect(formatWindSpeedKmh("en", Number.NaN)).toBe("-- km/h");
    expect(formatVisibility("en", Number.NaN)).toBe("-- m");
    expect(formatSavingsCents("en", Number.NaN)).toBe("0 ct/L");
  });

  it("formats Autobahn coordinate bounding-box extents into readable locale-aware spans", () => {
    // Live Autobahn API lat,lon,lat,lon extent (AD Köln-Heumar -> AK Köln-Gremberg, ~1.23 km)
    const koelnExtent = "50.919128533671376,7.078014935355472,50.922764592923535,7.061460579956353";
    expect(formatExtent("en", koelnExtent, { lat: 50.92, lon: 7.07 })).toBe("~1.2 km");
    expect(formatExtent("de", koelnExtent, { lat: 50.92, lon: 7.07 })).toBe("ca. 1,2 km");
    // Also disambiguates without referencePoint via Germany bounds
    expect(formatExtent("en", koelnExtent)).toBe("~1.2 km");

    // Standard lon,lat,lon,lat bounding-box extent (Aschaffenburg, ~2.23 km)
    expect(formatExtent("en", "9.1400,49.9680,9.1650,49.9800", { lat: 49.972, lon: 9.152 })).toBe(
      "~2.2 km",
    );
    expect(formatExtent("de", "9.1400,49.9680,9.1650,49.9800", { lat: 49.972, lon: 9.152 })).toBe(
      "ca. 2,2 km",
    );
    expect(formatExtent("en", " 9.1400 , 49.9680 , 9.1650 , 49.9800 ")).toBe("~2.2 km");

    // Multi-kilometer stretch >= 10 km rounds to integer km
    expect(formatExtent("en", "50.0000,8.5000,50.1000,8.6500", { lat: 50.05, lon: 8.58 })).toBe(
      "~15 km",
    );
    expect(formatExtent("de", "50.0000,8.5000,50.1000,8.6500", { lat: 50.05, lon: 8.58 })).toBe(
      "ca. 15 km",
    );

    // Sub-kilometer stretches round to nearest 50 m and promote cleanly at 1000 m
    expect(formatExtent("en", "50.0000,8.5000,50.0036,8.5000", { lat: 50.002, lon: 8.5 })).toBe(
      "~400 m",
    );
    expect(formatExtent("de", "50.0000,8.5000,50.0036,8.5000", { lat: 50.002, lon: 8.5 })).toBe(
      "ca. 400 m",
    );
    expect(formatExtent("en", "50.0000,8.5000,50.0089,8.5000", { lat: 50.004, lon: 8.5 })).toBe(
      "~1 km",
    );
    expect(formatExtent("de", "50.0000,8.5000,50.0089,8.5000", { lat: 50.004, lon: 8.5 })).toBe(
      "ca. 1 km",
    );

    // Very short (< 100 m) and collapsed single-point extents
    expect(formatExtent("en", "50.0000,8.5000,50.0005,8.5000", { lat: 50.0, lon: 8.5 })).toBe(
      "< 100 m",
    );
    expect(formatExtent("de", "50.0000,8.5000,50.0005,8.5000", { lat: 50.0, lon: 8.5 })).toBe(
      "< 100 m",
    );
    expect(
      formatExtent("en", "8.220136,53.044915,8.220136,53.044915", { lat: 53.045, lon: 8.22 }),
    ).toBe("Point location");
    expect(
      formatExtent("de", "8.220136,53.044915,8.220136,53.044915", { lat: 53.045, lon: 8.22 }),
    ).toBe("Punktuell");

    // Non-coordinate human-readable extents pass through verbatim
    expect(formatExtent("en", "4.5 km")).toBe("4.5 km");
    expect(formatExtent("de", "  6,0 km  ")).toBe("6,0 km");

    // Missing, blank, or out-of-range coordinate tuples return null
    expect(formatExtent("en", undefined)).toBeNull();
    expect(formatExtent("en", "")).toBeNull();
    expect(formatExtent("de", "   ")).toBeNull();
    expect(formatExtent("en", "200,300,400,500")).toBeNull();
  });
});
