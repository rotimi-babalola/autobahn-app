import { RouteEngineError, type RouteContext } from "./types";

const AUTOBAHN_ID_REGEX = /^A\s?(\d{1,3})$/i;
const ISO_DATETIME_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(?:Z|([+-])(\d{2}):?(\d{2}))$/i;

export interface ParsedDeparture {
  readonly epochMs: number;
  readonly isoUtc: string;
}

export function normalizeAutobahnId(raw: string): string | undefined {
  const match = AUTOBAHN_ID_REGEX.exec(raw.trim());
  if (!match) {
    return undefined;
  }
  return `A${match[1]}`;
}

export function extractAutobahnIdsFromRefs(refs: Iterable<string | null | undefined>): string[] {
  const result: string[] = [];
  const seen = new Set<string>();

  for (const ref of refs) {
    if (!ref) {
      continue;
    }
    for (const token of ref.split(";")) {
      const normalized = normalizeAutobahnId(token);
      if (normalized !== undefined && !seen.has(normalized)) {
        seen.add(normalized);
        result.push(normalized);
      }
    }
  }

  return result;
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

export function parseDepartureIso(departureIso: string): ParsedDeparture {
  const trimmed = departureIso.trim();
  const match = ISO_DATETIME_REGEX.exec(trimmed);
  if (!match) {
    throw new RouteEngineError(
      "ROUTE_NOT_FOUND",
      `Invalid departure ISO-8601 timestamp: "${departureIso}".`,
    );
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] !== undefined ? Number(match[6]) : 0;
  const offsetHour = match[9] !== undefined ? Number(match[9]) : 0;
  const offsetMinute = match[10] !== undefined ? Number(match[10]) : 0;

  if (
    !isValidCalendarDate(year, month, day) ||
    hour > 23 ||
    minute > 59 ||
    second > 59 ||
    offsetHour > 23 ||
    offsetMinute > 59
  ) {
    throw new RouteEngineError(
      "ROUTE_NOT_FOUND",
      `Invalid departure ISO-8601 timestamp: "${departureIso}".`,
    );
  }

  const epochMs = Date.parse(trimmed);
  if (!Number.isFinite(epochMs)) {
    throw new RouteEngineError(
      "ROUTE_NOT_FOUND",
      `Invalid departure ISO-8601 timestamp: "${departureIso}".`,
    );
  }

  return {
    epochMs,
    isoUtc: new Date(epochMs).toISOString(),
  };
}

export async function buildCorridorRoute(
  roadId: string,
  departureIso: string,
): Promise<RouteContext> {
  const normalizedRoadId = normalizeAutobahnId(roadId);
  if (normalizedRoadId === undefined) {
    throw new RouteEngineError("ROUTE_NOT_FOUND", `Invalid Autobahn road identifier: "${roadId}".`);
  }

  const { isoUtc } = parseDepartureIso(departureIso);

  return {
    mode: "corridor",
    departureIso: isoUtc,
    distanceKm: 0,
    durationMinutes: 0,
    geometry: [],
    autobahnIds: [normalizedRoadId],
    waypoints: [],
    statesCrossed: [],
  };
}
