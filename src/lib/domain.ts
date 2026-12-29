export const VEHICLE_FUEL_TYPES = ["e10", "e5", "diesel", "ev"] as const;

export type VehicleFuelType = (typeof VEHICLE_FUEL_TYPES)[number];

export type RiskLevel = "low" | "moderate" | "high";

export type MapLayerKey = "closures" | "warnings" | "roadworks" | "stops" | "weather";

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
  "roadworks" | "closure" | "warning" | "parking_lorry" | "electric_charging_station";

export const MAJOR_AUTOBAHN_IDS = ["A1", "A2", "A3", "A5", "A7", "A9"] as const;

const AUTOBAHN_ID_REGEX = /^A\s?(\d{1,3})$/i;

export function normalizeAutobahnId(raw: string): string | undefined {
  const match = AUTOBAHN_ID_REGEX.exec(raw.trim());
  if (!match) {
    return undefined;
  }
  return `A${match[1]}`;
}

function parseAutobahnNumber(roadId: string): number {
  const match = AUTOBAHN_ID_REGEX.exec(roadId.trim());
  if (!match) {
    return Number.POSITIVE_INFINITY;
  }
  return Number.parseInt(match[1] ?? "", 10);
}

export function compareAutobahnIds(a: string, b: string): number {
  const numA = parseAutobahnNumber(a);
  const numB = parseAutobahnNumber(b);
  if (numA !== numB) {
    return numA - numB;
  }
  if (a < b) {
    return -1;
  }
  if (a > b) {
    return 1;
  }
  return 0;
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

export function sortAutobahnIds(rawRoadIds: readonly unknown[]): string[] {
  return normalizeUniqueRoadIds(rawRoadIds).sort(compareAutobahnIds);
}

export function toAutobahnSlug(roadId: string): string {
  const normalized = normalizeAutobahnId(roadId);
  if (normalized === undefined) {
    throw new RangeError(`Invalid Autobahn road identifier: "${roadId}".`);
  }
  return normalized.toLowerCase();
}

export interface AutobahnDirectoryGroups {
  readonly major: readonly string[];
  readonly national: readonly string[];
  readonly regional: readonly string[];
  readonly urban: readonly string[];
}

export function groupAutobahnRoads(rawRoadIds: readonly unknown[]): AutobahnDirectoryGroups {
  const sorted = sortAutobahnIds(rawRoadIds);
  const roadSet = new Set(sorted);
  const major = MAJOR_AUTOBAHN_IDS.filter((roadId) => roadSet.has(roadId));
  const national: string[] = [];
  const regional: string[] = [];
  const urban: string[] = [];

  for (const roadId of sorted) {
    const number = parseAutobahnNumber(roadId);
    if (number >= 1 && number <= 9) {
      national.push(roadId);
    } else if (number >= 10 && number <= 99) {
      regional.push(roadId);
    } else if (number >= 100 && Number.isFinite(number)) {
      urban.push(roadId);
    }
  }

  return {
    major,
    national,
    regional,
    urban,
  };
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
