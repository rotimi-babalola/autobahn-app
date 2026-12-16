import { describe, expect, it } from "vitest";
import { de } from "@/i18n/de";
import { en } from "@/i18n/en";
import type { TripReasonKey } from "@/lib/domain";
import {
  computeTripRiskSummary,
  type HolidayAdvisory,
  type OfficialAlert,
  type WeatherSegment,
} from "@/modules/trip-intelligence";

function makeWeatherSegment(hazards: WeatherSegment["hazards"]): WeatherSegment {
  return {
    waypointIndex: 0,
    point: { lat: 48.137, lon: 11.576 },
    etaIso: "2026-08-05T09:00:00.000Z",
    temperatureC: 15,
    precipitationMm: 0,
    windSpeedKmh: 15,
    visibilityM: 10_000,
    condition: "dry",
    icon: "clear-day",
    hazards,
  };
}

function makeAlert(severity: OfficialAlert["severity"], id = `alert-${severity}`): OfficialAlert {
  return {
    id,
    source: "dwd",
    severity,
    headline: `Alert (${severity})`,
  };
}

function makeHoliday(
  kind: HolidayAdvisory["kind"],
  congestionRisk: HolidayAdvisory["congestionRisk"],
  state: HolidayAdvisory["state"] = "BY",
): HolidayAdvisory {
  return {
    state,
    kind,
    name: `${kind}-${congestionRisk}`,
    startDate: "2026-08-03",
    endDate: "2026-08-05",
    congestionRisk,
  };
}

describe("computeTripRiskSummary (deterministic overallRisk & bilingual reason keys)", () => {
  it("returns low risk with clear_conditions when no high or moderate signals exist", () => {
    expect(
      computeTripRiskSummary({
        weatherAlongRoute: [],
        alerts: [],
        holidayAdvisories: [],
      }),
    ).toEqual({
      overallRisk: "low",
      reasons: ["clear_conditions"],
    });

    // Minor alerts and < 3 roadworks stay low risk
    expect(
      computeTripRiskSummary({
        weatherAlongRoute: [makeWeatherSegment([])],
        alerts: [makeAlert("minor")],
        holidayAdvisories: [makeHoliday("public_holiday", "low")],
        autobahnStats: { closuresCount: 0, roadworksCount: 2, warningsCount: 0 },
      }),
    ).toEqual({
      overallRisk: "low",
      reasons: ["clear_conditions"],
    });

    // Negative and non-finite autobahnStats are sanitized safely to 0
    expect(
      computeTripRiskSummary({
        weatherAlongRoute: [],
        alerts: [],
        holidayAdvisories: [],
        autobahnStats: {
          closuresCount: -2,
          roadworksCount: Number.NaN,
          warningsCount: Number.POSITIVE_INFINITY,
        },
      }),
    ).toEqual({
      overallRisk: "low",
      reasons: ["clear_conditions"],
    });
  });

  it("elevates overallRisk to high for each individual high-severity trigger", () => {
    expect(
      computeTripRiskSummary({
        weatherAlongRoute: [],
        alerts: [],
        holidayAdvisories: [],
        autobahnStats: { closuresCount: 1, roadworksCount: 0, warningsCount: 0 },
      }),
    ).toEqual({ overallRisk: "high", reasons: ["closures_active"] });

    expect(
      computeTripRiskSummary({
        weatherAlongRoute: [],
        alerts: [makeAlert("extreme")],
        holidayAdvisories: [],
      }),
    ).toEqual({ overallRisk: "high", reasons: ["alert_extreme"] });

    expect(
      computeTripRiskSummary({
        weatherAlongRoute: [],
        alerts: [makeAlert("severe")],
        holidayAdvisories: [],
      }),
    ).toEqual({ overallRisk: "high", reasons: ["alert_severe"] });

    expect(
      computeTripRiskSummary({
        weatherAlongRoute: [makeWeatherSegment(["ice_risk"])],
        alerts: [],
        holidayAdvisories: [],
      }),
    ).toEqual({ overallRisk: "high", reasons: ["weather_ice_risk"] });

    expect(
      computeTripRiskSummary({
        weatherAlongRoute: [],
        alerts: [],
        holidayAdvisories: [makeHoliday("school_vacation", "high")],
      }),
    ).toEqual({ overallRisk: "high", reasons: ["holiday_school_transition"] });

    expect(
      computeTripRiskSummary({
        weatherAlongRoute: [],
        alerts: [],
        holidayAdvisories: [makeHoliday("bridge_day_window", "high")],
      }),
    ).toEqual({ overallRisk: "high", reasons: ["holiday_bridge_day"] });

    expect(
      computeTripRiskSummary({
        weatherAlongRoute: [],
        alerts: [],
        holidayAdvisories: [makeHoliday("public_holiday", "high")],
      }),
    ).toEqual({ overallRisk: "high", reasons: ["holiday_public"] });
  });

  it("elevates overallRisk to moderate for each individual moderate-severity trigger", () => {
    expect(
      computeTripRiskSummary({
        weatherAlongRoute: [makeWeatherSegment(["heavy_rain"])],
        alerts: [],
        holidayAdvisories: [],
      }),
    ).toEqual({ overallRisk: "moderate", reasons: ["weather_heavy_rain"] });

    expect(
      computeTripRiskSummary({
        weatherAlongRoute: [makeWeatherSegment(["strong_wind"])],
        alerts: [],
        holidayAdvisories: [],
      }),
    ).toEqual({ overallRisk: "moderate", reasons: ["weather_strong_wind"] });

    expect(
      computeTripRiskSummary({
        weatherAlongRoute: [makeWeatherSegment(["low_visibility"])],
        alerts: [],
        holidayAdvisories: [],
      }),
    ).toEqual({ overallRisk: "moderate", reasons: ["weather_low_visibility"] });

    expect(
      computeTripRiskSummary({
        weatherAlongRoute: [],
        alerts: [makeAlert("moderate")],
        holidayAdvisories: [],
      }),
    ).toEqual({ overallRisk: "moderate", reasons: ["alert_moderate"] });

    expect(
      computeTripRiskSummary({
        weatherAlongRoute: [],
        alerts: [],
        holidayAdvisories: [],
        autobahnStats: { closuresCount: 0, roadworksCount: 0, warningsCount: 1 },
      }),
    ).toEqual({ overallRisk: "moderate", reasons: ["warnings_active"] });

    expect(
      computeTripRiskSummary({
        weatherAlongRoute: [],
        alerts: [],
        holidayAdvisories: [],
        autobahnStats: { closuresCount: 0, roadworksCount: 3, warningsCount: 0 },
      }),
    ).toEqual({ overallRisk: "moderate", reasons: ["roadworks_active"] });

    expect(
      computeTripRiskSummary({
        weatherAlongRoute: [],
        alerts: [],
        holidayAdvisories: [makeHoliday("bridge_day_window", "moderate")],
      }),
    ).toEqual({ overallRisk: "moderate", reasons: ["holiday_bridge_day"] });

    expect(
      computeTripRiskSummary({
        weatherAlongRoute: [],
        alerts: [],
        holidayAdvisories: [makeHoliday("public_holiday", "moderate")],
      }),
    ).toEqual({ overallRisk: "moderate", reasons: ["holiday_public"] });

    expect(
      computeTripRiskSummary({
        weatherAlongRoute: [],
        alerts: [],
        holidayAdvisories: [makeHoliday("school_vacation", "moderate")],
      }),
    ).toEqual({ overallRisk: "moderate", reasons: ["holiday_school_mid"] });
  });

  it("deduplicates compounding signals in severity-first order and emits only canonical EN/DE dictionary keys", () => {
    const summary = computeTripRiskSummary({
      weatherAlongRoute: [
        makeWeatherSegment(["low_visibility", "heavy_rain"]),
        makeWeatherSegment(["ice_risk", "strong_wind", "heavy_rain"]),
      ],
      alerts: [
        makeAlert("moderate", "a-mod"),
        makeAlert("extreme", "a-ext"),
        makeAlert("severe", "a-sev"),
        makeAlert("severe", "a-sev-2"),
      ],
      holidayAdvisories: [
        makeHoliday("school_vacation", "moderate", "HE"),
        makeHoliday("public_holiday", "moderate", "NI"),
        makeHoliday("bridge_day_window", "high", "BY"),
        makeHoliday("school_vacation", "high", "BW"),
        makeHoliday("bridge_day_window", "moderate", "RP"),
      ],
      autobahnStats: { closuresCount: 2, roadworksCount: 5, warningsCount: 3 },
    });

    expect(summary).toEqual({
      overallRisk: "high",
      reasons: [
        "closures_active",
        "alert_extreme",
        "alert_severe",
        "weather_ice_risk",
        "holiday_school_transition",
        "holiday_bridge_day",
        "weather_heavy_rain",
        "weather_strong_wind",
        "weather_low_visibility",
        "alert_moderate",
        "warnings_active",
        "roadworks_active",
        "holiday_public",
        "holiday_school_mid",
      ],
    });

    const allEmittedKeys: TripReasonKey[] = [
      ...(summary.reasons as TripReasonKey[]),
      "clear_conditions",
    ];
    for (const key of allEmittedKeys) {
      expect(en.reasons[key]).toBeTruthy();
      expect(de.reasons[key]).toBeTruthy();
    }
  });
});
