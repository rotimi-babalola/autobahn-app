import type { RouteWaypoint } from "@/modules/route-engine";
import type { BundeslandCode } from "./types";

const MAX_SAMPLED_WAYPOINTS = 6;
const OFFICIAL_STATE_PREFIX_REGEX =
  /^(?:freistaat|freie und hansestadt|freie hansestadt|hansestadt|land)\s+/;
const NINA_STATE_ID_REGEX = /\bDE-([A-Z]{2})(?:[-.]|$)/gi;
const STRICT_AGS_CODE_REGEX = /^(0[1-9]|1[0-6])(?:\d{3,10})?$/;

export interface SampledWaypoint {
  readonly waypointIndex: number;
  readonly waypoint: RouteWaypoint;
}

const BUNDESLAND_ALIASES: Readonly<Record<BundeslandCode, readonly string[]>> = {
  SH: ["schleswig holstein"],
  HH: ["hamburg"],
  NI: ["niedersachsen", "lower saxony"],
  HB: ["bremen"],
  NW: ["nordrhein westfalen", "north rhine westphalia"],
  HE: ["hessen", "hesse"],
  RP: ["rheinland pfalz", "rhineland palatinate"],
  BW: ["baden wurttemberg", "baden wuerttemberg"],
  BY: ["bayern", "bavaria"],
  SL: ["saarland"],
  BE: ["berlin"],
  BB: ["brandenburg"],
  MV: ["mecklenburg vorpommern", "mecklenburg western pomerania", "mecklenburg west pomerania"],
  SN: ["sachsen", "saxony"],
  ST: ["sachsen anhalt", "saxony anhalt"],
  TH: ["thuringen", "thueringen", "thuringia"],
};

const AGS_PREFIX_TO_BUNDESLAND: Readonly<Record<string, BundeslandCode>> = {
  "01": "SH",
  "02": "HH",
  "03": "NI",
  "04": "HB",
  "05": "NW",
  "06": "HE",
  "07": "RP",
  "08": "BW",
  "09": "BY",
  "10": "SL",
  "11": "BE",
  "12": "BB",
  "13": "MV",
  "14": "SN",
  "15": "ST",
  "16": "TH",
};

const VALID_BUNDESLAND_CODES = new Set<BundeslandCode>(
  Object.keys(BUNDESLAND_ALIASES) as BundeslandCode[],
);

const NORMALIZED_STATE_NAME_MAP = new Map<string, BundeslandCode>();
for (const [code, aliases] of Object.entries(BUNDESLAND_ALIASES) as Array<
  [BundeslandCode, readonly string[]]
>) {
  const lowerCode = code.toLowerCase();
  NORMALIZED_STATE_NAME_MAP.set(lowerCode, code);
  NORMALIZED_STATE_NAME_MAP.set(`de ${lowerCode}`, code);
  for (const alias of aliases) {
    NORMALIZED_STATE_NAME_MAP.set(alias, code);
  }
}

export function normalizeNonEmptyString(raw: unknown): string | undefined {
  if (typeof raw !== "string") {
    return undefined;
  }
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function formatRoundedCoord(value: number): string {
  const formatted = value.toFixed(2);
  return formatted === "-0.00" ? "0.00" : formatted;
}

export function sampleWaypointsForIntelligence(
  waypoints: readonly RouteWaypoint[],
): SampledWaypoint[] {
  const count = waypoints.length;
  if (count === 0) {
    return [];
  }

  if (count <= MAX_SAMPLED_WAYPOINTS) {
    return waypoints.map((waypoint, waypointIndex) => ({ waypointIndex, waypoint }));
  }

  const sampled: SampledWaypoint[] = [];
  const lastIndex = count - 1;
  const stepDivisor = MAX_SAMPLED_WAYPOINTS - 1;

  for (let i = 0; i < MAX_SAMPLED_WAYPOINTS; i += 1) {
    const waypointIndex = Math.round((i * lastIndex) / stepDivisor);
    sampled.push({ waypointIndex, waypoint: waypoints[waypointIndex] });
  }

  return sampled;
}

function normalizeStateLookupKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/ß/g, "ss")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function resolveBundeslandFromMetadataString(raw: string): BundeslandCode | undefined {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return undefined;
  }

  const agsMatch = STRICT_AGS_CODE_REGEX.exec(trimmed);
  if (agsMatch !== null) {
    return AGS_PREFIX_TO_BUNDESLAND[agsMatch[1]];
  }

  const normalized = normalizeStateLookupKey(trimmed);
  if (normalized.length === 0) {
    return undefined;
  }

  const direct = NORMALIZED_STATE_NAME_MAP.get(normalized);
  if (direct !== undefined) {
    return direct;
  }

  const stripped = normalized.replace(OFFICIAL_STATE_PREFIX_REGEX, "");
  return stripped !== normalized ? NORMALIZED_STATE_NAME_MAP.get(stripped) : undefined;
}

export function collectBundeslandCodesFromAlertId(id: string, out: Set<BundeslandCode>): void {
  for (const match of id.matchAll(NINA_STATE_ID_REGEX)) {
    const upper = match[1].toUpperCase() as BundeslandCode;
    if (VALID_BUNDESLAND_CODES.has(upper)) {
      out.add(upper);
    }
  }
}

export function collectBundeslandCodesFromMetadata(value: unknown, out: Set<BundeslandCode>): void {
  if (typeof value === "string") {
    collectBundeslandCodesFromAlertId(value, out);
    const resolved = resolveBundeslandFromMetadataString(value);
    if (resolved !== undefined) {
      out.add(resolved);
    }
    return;
  }

  if (Array.isArray(value)) {
    for (const entry of value) {
      collectBundeslandCodesFromMetadata(entry, out);
    }
    return;
  }

  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    for (const key of [
      "value",
      "geocode",
      "area",
      "region",
      "name",
      "state",
      "areaDesc",
    ] as const) {
      if (key in record) {
        collectBundeslandCodesFromMetadata(record[key], out);
      }
    }
  }
}
