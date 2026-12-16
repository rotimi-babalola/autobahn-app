import {
  isBundeslandCode,
  resolveBundeslandByAgsPrefix,
  resolveBundeslandCode,
} from "@/lib/bundesland";
import type { RouteWaypoint } from "@/modules/route-engine";
import type { BundeslandCode } from "./types";

const MAX_SAMPLED_WAYPOINTS = 6;
const ISO_CIVIL_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_LEADING_DATE_REGEX = /^(\d{4}-\d{2}-\d{2})(?:$|[T\s])/;
const MS_PER_DAY = 86_400_000;
const NINA_STATE_ID_REGEX = /\bDE-([A-Z]{2})(?:[-.]|$)/gi;
const ARS_12_REGEX = /^(0[1-9]|1[0-6])\d{10}$/;
const AGS_8_REGEX = /^(0[1-9]|1[0-6])\d{6}$/;
const AGS_EXPLICIT_REGEX = /^(0[1-9]|1[0-6])(?:\d{3}|\d{6}|\d{10})?$/;
const WARNCELLID_INLAND_REGEX = /^[178](0[1-9]|1[0-6])\d{6}$/;
const MAX_STATE_FIELD_DEPTH = 2;

export interface SampledWaypoint {
  readonly waypointIndex: number;
  readonly waypoint: RouteWaypoint;
}

export function normalizeNonEmptyString(raw: unknown): string | undefined {
  if (typeof raw !== "string") {
    return undefined;
  }
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function parseCivilDateDayNumber(rawDate: string): number | undefined {
  const match = ISO_CIVIL_DATE_REGEX.exec(rawDate.trim());
  if (match === null) {
    return undefined;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utcMs = Date.UTC(year, month - 1, day);
  const date = new Date(utcMs);

  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return undefined;
  }

  return Math.floor(utcMs / MS_PER_DAY);
}

export function resolveDepartureMs(departureIso: string): number {
  const trimmed = departureIso.trim();
  const leadingDateMatch = ISO_LEADING_DATE_REGEX.exec(trimmed);
  if (leadingDateMatch !== null && parseCivilDateDayNumber(leadingDateMatch[1]) === undefined) {
    return Date.now();
  }

  const parsedMs = Date.parse(trimmed);
  return Number.isFinite(parsedMs) ? parsedMs : Date.now();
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

export function collectBundeslandCodesFromAlertId(id: string, out: Set<BundeslandCode>): void {
  for (const match of id.matchAll(NINA_STATE_ID_REGEX)) {
    const upper = match[1].toUpperCase();
    if (isBundeslandCode(upper)) {
      out.add(upper);
    }
  }
}

export function resolveBundeslandFromGeocodeValue(
  valueName: string | null | undefined,
  rawValue: string,
): BundeslandCode | undefined {
  const trimmed = rawValue.trim();
  if (trimmed.length === 0) {
    return undefined;
  }

  const scheme = normalizeNonEmptyString(valueName)?.toUpperCase();

  if (scheme === "ARS") {
    const match = ARS_12_REGEX.exec(trimmed);
    return match !== null ? resolveBundeslandByAgsPrefix(match[1]) : undefined;
  }

  if (scheme === "AGS") {
    const match = AGS_EXPLICIT_REGEX.exec(trimmed);
    return match !== null ? resolveBundeslandByAgsPrefix(match[1]) : undefined;
  }

  if (scheme === "WARNCELLID" || scheme === "WARNCELL") {
    const match = WARNCELLID_INLAND_REGEX.exec(trimmed);
    return match !== null ? resolveBundeslandByAgsPrefix(match[1]) : undefined;
  }

  // Unknown explicit geocode schemes (e.g. POSTCODE, SHN, NUTS) must not be guessed as AGS.
  if (scheme !== undefined) {
    return undefined;
  }

  // Untagged numeric geocode values are accepted only when exact 12-digit ARS or 8-digit AGS.
  const arsOrAgsMatch = ARS_12_REGEX.exec(trimmed) ?? AGS_8_REGEX.exec(trimmed);
  if (arsOrAgsMatch !== null) {
    return resolveBundeslandByAgsPrefix(arsOrAgsMatch[1]);
  }

  return resolveBundeslandCode(trimmed);
}

export function collectBundeslandCodesFromGeocodes(
  rawGeocode: unknown,
  out: Set<BundeslandCode>,
): void {
  if (rawGeocode === null || rawGeocode === undefined) {
    return;
  }

  const entries = Array.isArray(rawGeocode) ? rawGeocode : [rawGeocode];
  for (const entry of entries) {
    if (typeof entry === "string") {
      collectBundeslandCodesFromAlertId(entry, out);
      const resolved = resolveBundeslandFromGeocodeValue(undefined, entry);
      if (resolved !== undefined) {
        out.add(resolved);
      }
      continue;
    }

    if (entry !== null && typeof entry === "object" && !Array.isArray(entry)) {
      const record = entry as Record<string, unknown>;
      const rawValue = typeof record.value === "string" ? record.value : undefined;
      if (rawValue === undefined) {
        continue;
      }
      const valueName = typeof record.valueName === "string" ? record.valueName : undefined;
      collectBundeslandCodesFromAlertId(rawValue, out);
      const resolved = resolveBundeslandFromGeocodeValue(valueName, rawValue);
      if (resolved !== undefined) {
        out.add(resolved);
      }
    }
  }
}

export function collectBundeslandCodesFromStateField(
  value: unknown,
  out: Set<BundeslandCode>,
  depth = 0,
): void {
  if (depth > MAX_STATE_FIELD_DEPTH || value === null || value === undefined) {
    return;
  }

  if (typeof value === "string") {
    collectBundeslandCodesFromAlertId(value, out);
    const resolved = resolveBundeslandCode(value);
    if (resolved !== undefined) {
      out.add(resolved);
    }
    return;
  }

  if (Array.isArray(value)) {
    for (const entry of value) {
      collectBundeslandCodesFromStateField(entry, out, depth + 1);
    }
    return;
  }

  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    if ("geocode" in record) {
      collectBundeslandCodesFromGeocodes(record.geocode, out);
    }
    for (const key of ["area", "region", "name", "state", "areaDesc"] as const) {
      if (key in record) {
        collectBundeslandCodesFromStateField(record[key], out, depth + 1);
      }
    }
  }
}
