import "server-only";
import { z } from "zod";
import { mapWithConcurrency } from "@/lib/async";
import { DEFAULT_HTTP_TIMEOUT_MS, fetchJsonWithCache } from "@/lib/http";
import type { RouteContext } from "@/modules/route-engine";
import {
  buildOfficialAlert,
  compareBySeveritySourceId,
  isExpiredBeforeDeparture,
  normalizeSeverity,
  pickSeverityOrder,
} from "./alert-merge";
import {
  hasUsableGeoJsonGeometry,
  matchesRouteSpatially,
  parseNinaWarningGeoJsonResponse,
  prepareRouteSpatialIndex,
  type ParsedWarningGeoJson,
  type PreparedRouteSpatialIndex,
} from "./geojson";
import {
  collectBundeslandCodesFromAlertId,
  collectBundeslandCodesFromGeocodes,
  collectBundeslandCodesFromStateField,
  normalizeNonEmptyString,
} from "./shared";
import type { AlertSeverity, AlertSource, BundeslandCode, OfficialAlert } from "./types";

const NINA_API_BASE_URL = "https://warnung.bund.de/api31";
const NINA_CACHE_TTL_SECONDS = 180;
const MAX_CONCURRENT_NINA_REQUESTS = 6;
export const MAX_NINA_GEOJSON_CANDIDATES = 30;
export const NINA_GEOJSON_BUDGET_MS = 12_000;
const SAFE_WARNING_ID_REGEX = /^[A-Za-z0-9._:-]+$/;

type NinaAlertSource = Extract<AlertSource, "nina_mowas" | "nina_lhp" | "nina_police">;

interface NinaFeedDefinition {
  readonly feed: "mowas" | "lhp" | "police";
  readonly source: NinaAlertSource;
}

const NINA_FEEDS: readonly NinaFeedDefinition[] = [
  { feed: "mowas", source: "nina_mowas" },
  { feed: "lhp", source: "nina_lhp" },
  { feed: "police", source: "nina_police" },
];

const NinaMapDataEnvelopeSchema = z.array(z.unknown());

const RawNinaMapDataItemSchema = z.object({
  id: z.string(),
  type: z.string().nullable().optional(),
  status: z.string().nullable().optional(),
  severity: z.string().nullable().optional(),
  startDate: z.string().nullable().optional(),
  expiresDate: z.string().nullable().optional(),
  title: z.string().nullable().optional(),
  i18nTitle: z
    .object({
      de: z.string().nullable().optional(),
      en: z.string().nullable().optional(),
    })
    .nullable()
    .optional(),
  geocode: z.unknown().optional(),
  area: z.unknown().optional(),
  region: z.unknown().optional(),
});

interface ParsedNinaCandidate {
  readonly id: string;
  readonly source: NinaAlertSource;
  readonly severity: AlertSeverity;
  readonly headline: string;
  readonly effectiveIso?: string;
  readonly expiresIso?: string;
  readonly states: readonly BundeslandCode[];
}

function isSafeWarningId(id: string): boolean {
  return (
    id.length > 0 &&
    id !== "." &&
    id !== ".." &&
    !id.includes("..") &&
    SAFE_WARNING_ID_REGEX.test(id)
  );
}

function extractStatesFromNinaSummary(
  id: string,
  geocode: unknown,
  area: unknown,
  region: unknown,
): BundeslandCode[] {
  const states = new Set<BundeslandCode>();
  collectBundeslandCodesFromAlertId(id, states);
  collectBundeslandCodesFromGeocodes(geocode, states);
  collectBundeslandCodesFromStateField(area, states);
  collectBundeslandCodesFromStateField(region, states);
  return Array.from(states);
}

function parseNinaMapDataResponse(
  raw: unknown,
  source: NinaAlertSource,
  departureMs: number,
): ParsedNinaCandidate[] {
  const entries = NinaMapDataEnvelopeSchema.parse(raw);
  const candidates: ParsedNinaCandidate[] = [];

  for (const entry of entries) {
    const parsed = RawNinaMapDataItemSchema.safeParse(entry);
    if (!parsed.success) {
      continue;
    }
    const data = parsed.data;
    const id = data.id.trim();
    if (!isSafeWarningId(id)) {
      continue;
    }

    const alertType = normalizeNonEmptyString(data.type)?.toLowerCase();
    if (alertType === "cancel") {
      continue;
    }

    const status = normalizeNonEmptyString(data.status)?.toLowerCase();
    if (status !== undefined && status !== "actual") {
      continue;
    }

    const headline =
      normalizeNonEmptyString(data.i18nTitle?.de) ??
      normalizeNonEmptyString(data.i18nTitle?.en) ??
      normalizeNonEmptyString(data.title);
    if (headline === undefined) {
      continue;
    }

    const expiresIso = normalizeNonEmptyString(data.expiresDate);
    if (isExpiredBeforeDeparture(expiresIso, departureMs)) {
      continue;
    }

    candidates.push({
      id,
      source,
      severity: normalizeSeverity(data.severity),
      headline,
      effectiveIso: normalizeNonEmptyString(data.startDate),
      expiresIso,
      states: extractStatesFromNinaSummary(id, data.geocode, data.area, data.region),
    });
  }

  return candidates;
}

function mergeNinaCandidates(
  existing: ParsedNinaCandidate,
  incoming: ParsedNinaCandidate,
): ParsedNinaCandidate {
  const [primary, secondary] = pickSeverityOrder(existing, incoming);

  return {
    id: primary.id,
    source: primary.source,
    severity: primary.severity,
    headline: primary.headline,
    effectiveIso: primary.effectiveIso ?? secondary.effectiveIso,
    expiresIso: primary.expiresIso ?? secondary.expiresIso,
    states: Array.from(new Set([...primary.states, ...secondary.states])),
  };
}

function findMatchingState(
  candidateStates: readonly BundeslandCode[],
  crossedStates: ReadonlySet<BundeslandCode>,
): BundeslandCode | undefined {
  for (const state of candidateStates) {
    if (crossedStates.has(state)) {
      return state;
    }
  }
  return candidateStates[0];
}

function evaluateCandidateMatch(
  geo: ParsedWarningGeoJson,
  combinedStates: readonly BundeslandCode[],
  crossedStates: ReadonlySet<BundeslandCode>,
  routeIndex: PreparedRouteSpatialIndex | undefined,
): boolean {
  if (routeIndex !== undefined && hasUsableGeoJsonGeometry(geo)) {
    return matchesRouteSpatially(geo, routeIndex);
  }
  return combinedStates.some((state) => crossedStates.has(state));
}

async function fetchNinaFeedCandidates(
  crossedStates: ReadonlySet<BundeslandCode>,
  departureMs: number,
): Promise<{ readonly candidates: ParsedNinaCandidate[]; readonly degraded: boolean }> {
  type FeedOutcome =
    | { readonly status: "fulfilled"; readonly candidates: ParsedNinaCandidate[] }
    | { readonly status: "degraded" };

  const feedOutcomes = await mapWithConcurrency(
    NINA_FEEDS,
    NINA_FEEDS.length,
    async (definition): Promise<FeedOutcome> => {
      const url = `${NINA_API_BASE_URL}/${definition.feed}/mapData.json`;
      const cacheKey = `nina:mapData:${definition.feed}`;

      try {
        const candidates = await fetchJsonWithCache(url, {
          ttlSeconds: NINA_CACHE_TTL_SECONDS,
          timeoutMs: DEFAULT_HTTP_TIMEOUT_MS,
          cacheKey,
          parse: (raw) => parseNinaMapDataResponse(raw, definition.source, departureMs),
        });
        return { status: "fulfilled", candidates };
      } catch {
        return { status: "degraded" };
      }
    },
  );

  let degraded = false;
  const selectedById = new Map<string, ParsedNinaCandidate>();

  for (const outcome of feedOutcomes) {
    if (outcome.status === "degraded") {
      degraded = true;
      continue;
    }

    for (const candidate of outcome.candidates) {
      const hasKnownState = candidate.states.length > 0;
      const matchesCrossedState = candidate.states.some((state) => crossedStates.has(state));

      if (crossedStates.size > 0 && hasKnownState && !matchesCrossedState) {
        continue;
      }

      const existing = selectedById.get(candidate.id);
      selectedById.set(
        candidate.id,
        existing === undefined ? candidate : mergeNinaCandidates(existing, candidate),
      );
    }
  }

  const sortedCandidates = Array.from(selectedById.values()).sort(compareBySeveritySourceId);
  if (sortedCandidates.length > MAX_NINA_GEOJSON_CANDIDATES) {
    return {
      candidates: sortedCandidates.slice(0, MAX_NINA_GEOJSON_CANDIDATES),
      degraded: true,
    };
  }

  return { candidates: sortedCandidates, degraded };
}

export async function fetchNinaAlertsForRoute(
  route: RouteContext,
  departureMs: number,
): Promise<{ readonly alerts: OfficialAlert[]; readonly degraded: boolean }> {
  const waypointPoints = route.waypoints.map((wp) => wp.point);
  const routePolylinePoints = route.geometry.length > 0 ? route.geometry : waypointPoints;
  const routeIndex = prepareRouteSpatialIndex(routePolylinePoints, waypointPoints);
  const crossedStates = new Set<BundeslandCode>(route.statesCrossed);

  if (routeIndex === undefined && crossedStates.size === 0) {
    return { alerts: [], degraded: false };
  }

  const feedSelection = await fetchNinaFeedCandidates(crossedStates, departureMs);
  let degraded = feedSelection.degraded;

  if (feedSelection.candidates.length === 0) {
    return { alerts: [], degraded };
  }

  const deadlineMs = Date.now() + NINA_GEOJSON_BUDGET_MS;

  type GeoOutcome =
    | { readonly status: "matched"; readonly alert: OfficialAlert }
    | { readonly status: "excluded" }
    | { readonly status: "degraded" };

  const geoOutcomes = await mapWithConcurrency(
    feedSelection.candidates,
    MAX_CONCURRENT_NINA_REQUESTS,
    async (candidate): Promise<GeoOutcome> => {
      const remainingMs = deadlineMs - Date.now();
      if (remainingMs <= 0) {
        return { status: "degraded" };
      }

      const url = `${NINA_API_BASE_URL}/warnings/${encodeURIComponent(candidate.id)}.geojson`;
      const cacheKey = `nina:warning:${candidate.id}`;

      try {
        const geo = await fetchJsonWithCache(url, {
          ttlSeconds: NINA_CACHE_TTL_SECONDS,
          timeoutMs: Math.min(DEFAULT_HTTP_TIMEOUT_MS, remainingMs),
          cacheKey,
          parse: parseNinaWarningGeoJsonResponse,
        });

        const combinedStates = Array.from(new Set([...candidate.states, ...geo.states]));
        if (!evaluateCandidateMatch(geo, combinedStates, crossedStates, routeIndex)) {
          return { status: "excluded" };
        }

        return {
          status: "matched",
          alert: buildOfficialAlert({
            id: candidate.id,
            source: candidate.source,
            severity: candidate.severity,
            headline: candidate.headline,
            description: geo.description,
            effectiveIso: candidate.effectiveIso,
            expiresIso: candidate.expiresIso,
            state: findMatchingState(combinedStates, crossedStates),
          }),
        };
      } catch {
        return { status: "degraded" };
      }
    },
  );

  const alerts: OfficialAlert[] = [];
  for (const outcome of geoOutcomes) {
    if (outcome.status === "matched") {
      alerts.push(outcome.alert);
    } else if (outcome.status === "degraded") {
      degraded = true;
    }
  }

  return { alerts, degraded };
}
