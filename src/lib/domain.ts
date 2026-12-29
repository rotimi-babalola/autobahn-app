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

export const STATIC_AUTOBAHN_IDS = [
  "A1",
  "A2",
  "A3",
  "A4",
  "A5",
  "A6",
  "A7",
  "A8",
  "A9",
  "A10",
  "A11",
  "A12",
  "A13",
  "A14",
  "A15",
  "A17",
  "A19",
  "A20",
  "A21",
  "A23",
  "A24",
  "A25",
  "A26",
  "A27",
  "A28",
  "A29",
  "A30",
  "A31",
  "A33",
  "A36",
  "A37",
  "A38",
  "A39",
  "A40",
  "A42",
  "A43",
  "A44",
  "A45",
  "A46",
  "A48",
  "A49",
  "A52",
  "A57",
  "A59",
  "A60",
  "A61",
  "A62",
  "A63",
  "A64",
  "A65",
  "A66",
  "A67",
  "A70",
  "A71",
  "A72",
  "A73",
  "A81",
  "A92",
  "A93",
  "A94",
  "A95",
  "A96",
  "A98",
  "A99",
  "A100",
  "A103",
  "A111",
  "A113",
  "A114",
  "A115",
  "A117",
  "A143",
  "A210",
  "A215",
  "A226",
  "A255",
  "A261",
  "A270",
  "A280",
  "A281",
  "A293",
  "A352",
  "A369",
  "A391",
  "A392",
  "A445",
  "A448",
  "A480",
  "A485",
  "A516",
  "A524",
  "A535",
  "A542",
  "A544",
  "A553",
  "A555",
  "A559",
  "A560",
  "A562",
  "A565",
  "A571",
  "A573",
  "A602",
  "A620",
  "A623",
  "A643",
  "A648",
  "A650",
  "A656",
  "A659",
  "A661",
  "A671",
  "A672",
  "A831",
  "A861",
  "A864",
  "A952",
  "A980",
  "A995",
] as const;

const STATIC_AUTOBAHN_ID_SET: ReadonlySet<string> = new Set(STATIC_AUTOBAHN_IDS);

export function isKnownStaticAutobahnId(roadId: string): boolean {
  return STATIC_AUTOBAHN_ID_SET.has(roadId);
}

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
  const numDiff = parseAutobahnNumber(a) - parseAutobahnNumber(b);
  if (numDiff !== 0) {
    return numDiff;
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
