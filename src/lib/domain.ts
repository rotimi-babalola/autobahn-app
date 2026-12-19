export const VEHICLE_FUEL_TYPES = ["e10", "e5", "diesel", "ev"] as const;

export type VehicleFuelType = (typeof VEHICLE_FUEL_TYPES)[number];

export type RiskLevel = "low" | "moderate" | "high";

export type MapLayerKey = "closures" | "warnings" | "roadworks" | "webcams" | "stops" | "weather";

export type BundeslandCode =
  | "BW"
  | "BY"
  | "BE"
  | "BB"
  | "HB"
  | "HH"
  | "HE"
  | "MV"
  | "NI"
  | "NW"
  | "RP"
  | "SL"
  | "SN"
  | "ST"
  | "SH"
  | "TH";

export type WeatherHazard = "heavy_rain" | "ice_risk" | "strong_wind" | "low_visibility";

export type WeatherCondition =
  "dry" | "rain" | "snow" | "sleet" | "fog" | "thunderstorm" | "cloudy" | "clear";

export type AlertSeverity = "minor" | "moderate" | "severe" | "extreme";

export type AlertSource = "dwd" | "nina_mowas" | "nina_lhp" | "nina_police";

export type HolidayAdvisoryKind = "public_holiday" | "school_vacation" | "bridge_day_window";

export type KnownDegradedSource =
  "autobahn" | "weather" | "brightsky" | "nina" | "holidays" | "tankerkoenig" | "geocode" | "route";

export type AutobahnServiceKey =
  "roadworks" | "closure" | "warning" | "webcam" | "parking_lorry" | "electric_charging_station";

const AUTOBAHN_ID_REGEX = /^A\s?(\d{1,3})$/i;

export function normalizeAutobahnId(raw: string): string | undefined {
  const match = AUTOBAHN_ID_REGEX.exec(raw.trim());
  if (!match) {
    return undefined;
  }
  return `A${match[1]}`;
}

export function normalizeUniqueRoadIds(rawRoadIds: readonly unknown[]): string[] {
  const unique: string[] = [];
  const seen = new Set<string>();

  for (const rawId of rawRoadIds) {
    if (typeof rawId !== "string") {
      continue;
    }
    const normalized = normalizeAutobahnId(rawId);
    if (normalized === undefined || seen.has(normalized)) {
      continue;
    }
    seen.add(normalized);
    unique.push(normalized);
  }

  return unique;
}

export type TripReasonKey =
  | "closures_active"
  | "roadworks_active"
  | "warnings_active"
  | "weather_ice_risk"
  | "weather_heavy_rain"
  | "weather_strong_wind"
  | "weather_low_visibility"
  | "alert_extreme"
  | "alert_severe"
  | "alert_moderate"
  | "holiday_public"
  | "holiday_bridge_day"
  | "holiday_school_transition"
  | "holiday_school_mid"
  | "clear_conditions";
