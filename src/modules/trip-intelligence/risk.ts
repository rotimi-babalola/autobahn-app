import type {
  AlertSeverity,
  HolidayAdvisoryKind,
  RiskLevel,
  TripIntelligenceSummary,
  TripReasonKey,
  TripRiskSummaryInput,
  WeatherHazard,
} from "./types";

const MODERATE_ROADWORKS_THRESHOLD = 3;

type HolidaySignalKey = `${HolidayAdvisoryKind}:${RiskLevel}`;

interface RiskRule {
  readonly risk: Exclude<RiskLevel, "low">;
  readonly reason: TripReasonKey;
  readonly active: boolean;
}

function sanitizeCount(raw: number | undefined): number {
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) {
    return 0;
  }
  return raw;
}

export function computeTripRiskSummary(input: TripRiskSummaryInput): TripIntelligenceSummary {
  const closuresCount = sanitizeCount(input.autobahnStats?.closuresCount);
  const roadworksCount = sanitizeCount(input.autobahnStats?.roadworksCount);
  const warningsCount = sanitizeCount(input.autobahnStats?.warningsCount);

  const weatherHazards = new Set<WeatherHazard>();
  for (const segment of input.weatherAlongRoute) {
    for (const hazard of segment.hazards) {
      weatherHazards.add(hazard);
    }
  }

  const alertSeverities = new Set<AlertSeverity>();
  for (const alert of input.alerts) {
    alertSeverities.add(alert.severity);
  }

  const holidaySignals = new Set<HolidaySignalKey>();
  for (const advisory of input.holidayAdvisories) {
    holidaySignals.add(`${advisory.kind}:${advisory.congestionRisk}`);
  }

  const rules: readonly RiskRule[] = [
    { risk: "high", reason: "closures_active", active: closuresCount > 0 },
    { risk: "high", reason: "alert_extreme", active: alertSeverities.has("extreme") },
    { risk: "high", reason: "alert_severe", active: alertSeverities.has("severe") },
    { risk: "high", reason: "weather_ice_risk", active: weatherHazards.has("ice_risk") },
    {
      risk: "high",
      reason: "holiday_school_transition",
      active: holidaySignals.has("school_vacation:high"),
    },
    {
      risk: "high",
      reason: "holiday_bridge_day",
      active: holidaySignals.has("bridge_day_window:high"),
    },
    { risk: "high", reason: "holiday_public", active: holidaySignals.has("public_holiday:high") },
    { risk: "moderate", reason: "weather_heavy_rain", active: weatherHazards.has("heavy_rain") },
    { risk: "moderate", reason: "weather_strong_wind", active: weatherHazards.has("strong_wind") },
    {
      risk: "moderate",
      reason: "weather_low_visibility",
      active: weatherHazards.has("low_visibility"),
    },
    { risk: "moderate", reason: "alert_moderate", active: alertSeverities.has("moderate") },
    { risk: "moderate", reason: "warnings_active", active: warningsCount > 0 },
    {
      risk: "moderate",
      reason: "roadworks_active",
      active: roadworksCount >= MODERATE_ROADWORKS_THRESHOLD,
    },
    {
      risk: "moderate",
      reason: "holiday_bridge_day",
      active: holidaySignals.has("bridge_day_window:moderate"),
    },
    {
      risk: "moderate",
      reason: "holiday_public",
      active: holidaySignals.has("public_holiday:moderate"),
    },
    {
      risk: "moderate",
      reason: "holiday_school_mid",
      active: holidaySignals.has("school_vacation:moderate"),
    },
  ];

  const reasons: TripReasonKey[] = [];
  const emitted = new Set<TripReasonKey>();
  let hasHighRisk = false;

  for (const rule of rules) {
    if (!rule.active) {
      continue;
    }
    if (rule.risk === "high") {
      hasHighRisk = true;
    }
    if (!emitted.has(rule.reason)) {
      emitted.add(rule.reason);
      reasons.push(rule.reason);
    }
  }

  if (reasons.length === 0) {
    return {
      overallRisk: "low",
      reasons: ["clear_conditions"],
    };
  }

  return {
    overallRisk: hasHighRisk ? "high" : "moderate",
    reasons,
  };
}
