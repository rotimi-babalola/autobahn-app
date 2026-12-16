import "server-only";
import { z } from "zod";
import { mapWithConcurrency } from "@/lib/async";
import { isValidGeoPoint, preparePolyline, type GeoPoint } from "@/lib/geo";
import { DEFAULT_HTTP_TIMEOUT_MS, fetchJsonWithCache } from "@/lib/http";
import type { RouteContext } from "@/modules/route-engine";
import {
  hasUsableGeoJsonGeometry,
  matchesRouteSpatially,
  parseNinaWarningGeoJsonResponse,
} from "./geojson";
import {
  collectBundeslandCodesFromAlertId,
  collectBundeslandCodesFromMetadata,
  formatRoundedCoord,
  normalizeNonEmptyString,
  sampleWaypointsForIntelligence,
  type SampledWaypoint,
} from "./shared";
import type {
  AlertSeverity,
  AlertSource,
  BundeslandCode,
  OfficialAlert,
  OfficialAlertsResult,
} from "./types";

const BRIGHTSKY_ALERTS_URL = "https://api.brightsky.dev/alerts";
const NINA_API_BASE_URL = "https://warnung.bund.de/api31";
const ALERTS_CACHE_TTL_SECONDS = 180;
const MAX_CONCURRENT_ALERT_REQUESTS = 6;
const SAFE_WARNING_ID_REGEX = /^[A-Za-z0-9._:-]+$/;

const SEVERITY_RANK: Readonly<Record<AlertSeverity, number>> = {
  extreme: 4,
  severe: 3,
  moderate: 2,
  minor: 1,
};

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

const BrightSkyAlertsEnvelopeSchema = z.object({
  alerts: z.array(z.unknown()),
});

const RawBrightSkyAlertSchema = z.object({
  id: z.union([z.string(), z.number()]).optional(),
  alert_id: z.string().nullable().optional(),
  status: z.string().nullable().optional(),
  effective: z.string().nullable().optional(),
  onset: z.string().nullable().optional(),
  expires: z.string().nullable().optional(),
  severity: z.string().nullable().optional(),
  event_de: z.string().nullable().optional(),
  event_en: z.string().nullable().optional(),
  headline_de: z.string().nullable().optional(),
  headline_en: z.string().nullable().optional(),
  description_de: z.string().nullable().optional(),
  description_en: z.string().nullable().optional(),
});

const NinaMapDataEnvelopeSchema = z.array(z.unknown());

const RawNinaMapDataItemSchema = z.object({
  id: z.string(),
  type: z.string().nullable().optional(),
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

interface BuildOfficialAlertFields {
  readonly id: string;
  readonly source: AlertSource;
  readonly severity: AlertSeverity;
  readonly headline: string;
  readonly description?: string;
  readonly effectiveIso?: string;
  readonly expiresIso?: string;
  readonly state?: BundeslandCode;
}

function buildOfficialAlert(fields: BuildOfficialAlertFields): OfficialAlert {
  const alert: OfficialAlert = {
    id: fields.id,
    source: fields.source,
    severity: fields.severity,
    headline: fields.headline,
  };

  if (fields.description !== undefined) {
    alert.description = fields.description;
  }
  if (fields.effectiveIso !== undefined) {
    alert.effectiveIso = fields.effectiveIso;
  }
  if (fields.expiresIso !== undefined) {
    alert.expiresIso = fields.expiresIso;
  }
  if (fields.state !== undefined) {
    alert.state = fields.state;
  }

  return alert;
}

function normalizeSeverity(raw: string | null | undefined): AlertSeverity {
  const normalized = normalizeNonEmptyString(raw)?.toLowerCase();
  if (
    normalized === "minor" ||
    normalized === "moderate" ||
    normalized === "severe" ||
    normalized === "extreme"
  ) {
    return normalized;
  }
  return "minor";
}

function isExpiredBeforeDeparture(
  expiresIso: string | undefined,
  departureMs: number | undefined,
): boolean {
  if (expiresIso === undefined || departureMs === undefined) {
    return false;
  }
  const expiresMs = Date.parse(expiresIso);
  return Number.isFinite(expiresMs) && expiresMs < departureMs;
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
  collectBundeslandCodesFromMetadata(geocode, states);
  collectBundeslandCodesFromMetadata(area, states);
  collectBundeslandCodesFromMetadata(region, states);
  return Array.from(states);
}

function parseBrightSkyAlertsResponse(
  raw: unknown,
  waypointState: BundeslandCode | undefined,
  departureMs: number | undefined,
): OfficialAlert[] {
  const envelope = BrightSkyAlertsEnvelopeSchema.parse(raw);
  const alerts: OfficialAlert[] = [];

  for (const entry of envelope.alerts) {
    const parsed = RawBrightSkyAlertSchema.safeParse(entry);
    if (!parsed.success) {
      continue;
    }
    const data = parsed.data;
    const status = normalizeNonEmptyString(data.status)?.toLowerCase();
    if (status !== undefined && status !== "actual") {
      continue;
    }

    const id =
      normalizeNonEmptyString(data.alert_id) ??
      (data.id !== undefined ? normalizeNonEmptyString(String(data.id)) : undefined);
    const headline =
      normalizeNonEmptyString(data.headline_de) ??
      normalizeNonEmptyString(data.headline_en) ??
      normalizeNonEmptyString(data.event_de) ??
      normalizeNonEmptyString(data.event_en);

    if (id === undefined || headline === undefined) {
      continue;
    }

    const expiresIso = normalizeNonEmptyString(data.expires);
    if (isExpiredBeforeDeparture(expiresIso, departureMs)) {
      continue;
    }

    alerts.push(
      buildOfficialAlert({
        id,
        source: "dwd",
        severity: normalizeSeverity(data.severity),
        headline,
        description:
          normalizeNonEmptyString(data.description_de) ??
          normalizeNonEmptyString(data.description_en),
        effectiveIso:
          normalizeNonEmptyString(data.onset) ?? normalizeNonEmptyString(data.effective),
        expiresIso,
        state: waypointState,
      }),
    );
  }

  return alerts;
}

function parseNinaMapDataResponse(
  raw: unknown,
  source: NinaAlertSource,
  departureMs: number | undefined,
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
  const primary =
    SEVERITY_RANK[incoming.severity] > SEVERITY_RANK[existing.severity] ? incoming : existing;
  const secondary = primary === incoming ? existing : incoming;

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

function mergeAlertMetadata(existing: OfficialAlert, incoming: OfficialAlert): OfficialAlert {
  const primary =
    SEVERITY_RANK[incoming.severity] > SEVERITY_RANK[existing.severity] ? incoming : existing;
  const secondary = primary === incoming ? existing : incoming;

  return buildOfficialAlert({
    id: primary.id,
    source: primary.source,
    severity: primary.severity,
    headline: primary.headline,
    description: primary.description ?? secondary.description,
    effectiveIso: primary.effectiveIso ?? secondary.effectiveIso,
    expiresIso: primary.expiresIso ?? secondary.expiresIso,
    state: primary.state ?? secondary.state,
  });
}

function deduplicateAndSortAlerts(alerts: readonly OfficialAlert[]): OfficialAlert[] {
  const byId = new Map<string, OfficialAlert>();

  for (const alert of alerts) {
    const existing = byId.get(alert.id);
    byId.set(alert.id, existing === undefined ? alert : mergeAlertMetadata(existing, alert));
  }

  return Array.from(byId.values()).sort((a, b) => {
    const severityDiff = SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity];
    if (severityDiff !== 0) {
      return severityDiff;
    }
    if (a.source !== b.source) {
      return a.source < b.source ? -1 : 1;
    }
    if (a.id !== b.id) {
      return a.id < b.id ? -1 : 1;
    }
    return 0;
  });
}

async function fetchBrightSkyAlertsForRoute(
  sampledWaypoints: readonly SampledWaypoint[],
  departureMs: number | undefined,
): Promise<{ readonly alerts: OfficialAlert[]; readonly degraded: boolean }> {
  if (sampledWaypoints.length === 0) {
    return { alerts: [], degraded: false };
  }

  type Outcome =
    | { readonly status: "fulfilled"; readonly alerts: OfficialAlert[] }
    | { readonly status: "degraded" };

  const outcomes = await mapWithConcurrency(
    sampledWaypoints,
    MAX_CONCURRENT_ALERT_REQUESTS,
    async ({ waypoint }): Promise<Outcome> => {
      if (!isValidGeoPoint(waypoint.point)) {
        return { status: "degraded" };
      }

      const params = new URLSearchParams({
        lat: String(waypoint.point.lat),
        lon: String(waypoint.point.lon),
      });
      const url = `${BRIGHTSKY_ALERTS_URL}?${params.toString()}`;
      const cacheKey = `brightsky:alerts:${formatRoundedCoord(waypoint.point.lat)},${formatRoundedCoord(waypoint.point.lon)}`;

      try {
        const alerts = await fetchJsonWithCache(url, {
          ttlSeconds: ALERTS_CACHE_TTL_SECONDS,
          timeoutMs: DEFAULT_HTTP_TIMEOUT_MS,
          cacheKey,
          parse: (raw) => parseBrightSkyAlertsResponse(raw, waypoint.state, departureMs),
        });
        return { status: "fulfilled", alerts };
      } catch {
        return { status: "degraded" };
      }
    },
  );

  const alerts: OfficialAlert[] = [];
  let degraded = false;

  for (const outcome of outcomes) {
    if (outcome.status === "fulfilled") {
      alerts.push(...outcome.alerts);
    } else {
      degraded = true;
    }
  }

  return { alerts, degraded };
}

async function fetchNinaAlertsForRoute(
  route: RouteContext,
  departureMs: number | undefined,
): Promise<{ readonly alerts: OfficialAlert[]; readonly degraded: boolean }> {
  const routePolylinePoints =
    route.geometry.length > 0 ? route.geometry : route.waypoints.map((wp) => wp.point);
  const hasRoutePoints = routePolylinePoints.length > 0;
  const crossedStates = new Set<BundeslandCode>(route.statesCrossed);

  if (!hasRoutePoints && crossedStates.size === 0) {
    return { alerts: [], degraded: false };
  }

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
          ttlSeconds: ALERTS_CACHE_TTL_SECONDS,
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
  const selectedCandidates = new Map<string, ParsedNinaCandidate>();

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

      const existing = selectedCandidates.get(candidate.id);
      selectedCandidates.set(
        candidate.id,
        existing === undefined ? candidate : mergeNinaCandidates(existing, candidate),
      );
    }
  }

  const candidatesToVerify = Array.from(selectedCandidates.values());
  if (candidatesToVerify.length === 0) {
    return { alerts: [], degraded };
  }

  const preparedRoute = hasRoutePoints ? preparePolyline(routePolylinePoints) : undefined;
  const routeCheckPoints: GeoPoint[] = hasRoutePoints
    ? [...route.geometry, ...route.waypoints.map((wp) => wp.point)]
    : [];

  type GeoOutcome =
    | { readonly status: "matched"; readonly alert: OfficialAlert }
    | { readonly status: "excluded" }
    | { readonly status: "degraded" };

  const geoOutcomes = await mapWithConcurrency(
    candidatesToVerify,
    MAX_CONCURRENT_ALERT_REQUESTS,
    async (candidate): Promise<GeoOutcome> => {
      const url = `${NINA_API_BASE_URL}/warnings/${encodeURIComponent(candidate.id)}.geojson`;
      const cacheKey = `nina:warning:${candidate.id}`;

      try {
        const geo = await fetchJsonWithCache(url, {
          ttlSeconds: ALERTS_CACHE_TTL_SECONDS,
          timeoutMs: DEFAULT_HTTP_TIMEOUT_MS,
          cacheKey,
          parse: parseNinaWarningGeoJsonResponse,
        });

        const combinedStates = Array.from(new Set([...candidate.states, ...geo.states]));
        const hasCrossedStateMatch = combinedStates.some((state) => crossedStates.has(state));
        const matched =
          preparedRoute !== undefined && hasUsableGeoJsonGeometry(geo)
            ? matchesRouteSpatially(geo, routeCheckPoints, preparedRoute)
            : hasCrossedStateMatch;

        if (!matched) {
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

export async function getOfficialAlerts(route: RouteContext): Promise<OfficialAlertsResult> {
  const sampledWaypoints = sampleWaypointsForIntelligence(route.waypoints);
  const parsedDeparture = Date.parse(route.departureIso);
  const departureMs = Number.isFinite(parsedDeparture) ? parsedDeparture : undefined;

  const [brightSkyResult, ninaResult] = await Promise.all([
    fetchBrightSkyAlertsForRoute(sampledWaypoints, departureMs),
    fetchNinaAlertsForRoute(route, departureMs),
  ]);

  const degradedSources: string[] = [];
  if (brightSkyResult.degraded) {
    degradedSources.push("brightsky");
  }
  if (ninaResult.degraded) {
    degradedSources.push("nina");
  }

  return {
    alerts: deduplicateAndSortAlerts([...brightSkyResult.alerts, ...ninaResult.alerts]),
    degradedSources,
  };
}
