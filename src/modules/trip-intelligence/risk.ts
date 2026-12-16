import type {
  AlertSeverity,
  HolidayAdvisoryKind,
  RiskLevel,
  TripReasonKey,
  TripRiskSummaryInput,
  WeatherHazard,
} from "./types";

const MODERATE_ROADWORKS_THRESHOLD = 3;

const HOLIDAY_REASON_BY_KIND_AND_RISK: Readonly<
  Record<HolidayAdvisoryKind, Readonly<Partial<Record<RiskLevel, TripReasonKey>>>>
> = {
  school_vacation: {
    high: "holiday_school_transition",
    moderate: "holiday_school_mid",
  },
  bridge_day_window: {
    high: "holiday_bridge_day",
    moderate: "holiday_bridge_day",
  },
  public_holiday: {
    high: "holiday_public",
    moderate: "holiday_public",
  },
};

const ALERT_REASON_BY_SEVERITY: Readonly<
  Partial<
    Record<AlertSeverity, { readonly reason: TripReasonKey; readonly risk: "high" | "moderate" }>
  >
> = {
  extreme: { reason: "alert_extreme", risk: "high" },
  severe: { reason: "alert_severe", risk: "high" },
  moderate: { reason: "alert_moderate", risk: "moderate" },
};

const WEATHER_REASON_BY_HAZARD: Readonly<
  Record<WeatherHazard, { readonly reason: TripReasonKey; readonly risk: "high" | "moderate" }>
> = {
  ice_risk: { reason: "weather_ice_risk", risk: "high" },
  heavy_rain: { reason: "weather_heavy_rain", risk: "moderate" },
  strong_wind: { reason: "weather_strong_wind", risk: "moderate" },
  low_visibility: { reason: "weather_low_visibility", risk: "moderate" },
};

const HIGH_REASON_ORDER: readonly TripReasonKey[] = [
  "closures_active",
  "alert_extreme",
  "alert_severe",
  "weather_ice_risk",
  "holiday_school_transition",
  "holiday_bridge_day",
  "holiday_public",
];

const MODERATE_REASON_ORDER: readonly TripReasonKey[] = [
  "weather_heavy_rain",
  "weather_strong_wind",
  "weather_low_visibility",
  "alert_moderate",
  "warnings_active",
  "roadworks_active",
  "holiday_bridge_day",
  "holiday_public",
  "holiday_school_mid",
];

function sanitizeCount(raw: number | undefined): number {
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) {
    return 0;
  }
  return raw;
}

export function computeTripRiskSummary(input: TripRiskSummaryInput): {
  overallRisk: RiskLevel;
  reasons: TripReasonKey[];
} {
  const highReasons = new Set<TripReasonKey>();
  const moderateReasons = new Set<TripReasonKey>();

  const closuresCount = sanitizeCount(input.autobahnStats?.closuresCount);
  const roadworksCount = sanitizeCount(input.autobahnStats?.roadworksCount);
  const warningsCount = sanitizeCount(input.autobahnStats?.warningsCount);

  if (closuresCount > 0) {
    highReasons.add("closures_active");
  }
  if (warningsCount > 0) {
    moderateReasons.add("warnings_active");
  }
  if (roadworksCount >= MODERATE_ROADWORKS_THRESHOLD) {
    moderateReasons.add("roadworks_active");
  }

  for (const segment of input.weatherAlongRoute) {
    for (const hazard of segment.hazards) {
      const mapped = WEATHER_REASON_BY_HAZARD[hazard];
      if (mapped.risk === "high") {
        highReasons.add(mapped.reason);
      } else {
        moderateReasons.add(mapped.reason);
      }
    }
  }

  for (const alert of input.alerts) {
    const mapped = ALERT_REASON_BY_SEVERITY[alert.severity];
    if (mapped === undefined) {
      continue;
    }
    if (mapped.risk === "high") {
      highReasons.add(mapped.reason);
    } else {
      moderateReasons.add(mapped.reason);
    }
  }

  for (const advisory of input.holidayAdvisories) {
    const reason = HOLIDAY_REASON_BY_KIND_AND_RISK[advisory.kind][advisory.congestionRisk];
    if (reason === undefined) {
      continue;
    }
    if (advisory.congestionRisk === "high") {
      highReasons.add(reason);
    } else if (advisory.congestionRisk === "moderate") {
      moderateReasons.add(reason);
    }
  }

  const reasons: TripReasonKey[] = [];
  const emitted = new Set<TripReasonKey>();

  for (const reason of HIGH_REASON_ORDER) {
    if (highReasons.has(reason) && !emitted.has(reason)) {
      emitted.add(reason);
      reasons.push(reason);
    }
  }
  for (const reason of MODERATE_REASON_ORDER) {
    if (moderateReasons.has(reason) && !emitted.has(reason)) {
      emitted.add(reason);
      reasons.push(reason);
    }
  }

  if (reasons.length === 0) {
    return {
      overallRisk: "low",
      reasons: ["clear_conditions"],
    };
  }

  return {
    overallRisk: highReasons.size > 0 ? "high" : "moderate",
    reasons,
  };
}
