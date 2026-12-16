import "server-only";
import { z } from "zod";
import { mapWithConcurrency } from "@/lib/async";
import { formatRoundedCoord, isValidGeoPoint } from "@/lib/geo";
import { DEFAULT_HTTP_TIMEOUT_MS, fetchJsonWithCache } from "@/lib/http";
import { buildOfficialAlert, isExpiredBeforeDeparture, normalizeSeverity } from "./alert-merge";
import { normalizeNonEmptyString, type SampledWaypoint } from "./shared";
import type { BundeslandCode, OfficialAlert } from "./types";

const BRIGHTSKY_ALERTS_URL = "https://api.brightsky.dev/alerts";
const BRIGHTSKY_ALERTS_CACHE_TTL_SECONDS = 180;
const MAX_CONCURRENT_BRIGHTSKY_ALERT_REQUESTS = 6;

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

function parseBrightSkyAlertsResponse(
  raw: unknown,
  waypointState: BundeslandCode | undefined,
  departureMs: number,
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

    const fallbackId = data.id !== undefined ? normalizeNonEmptyString(String(data.id)) : undefined;
    const id =
      normalizeNonEmptyString(data.alert_id) ??
      (fallbackId !== undefined ? `dwd:${fallbackId}` : undefined);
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

export async function fetchBrightSkyAlertsForRoute(
  sampledWaypoints: readonly SampledWaypoint[],
  departureMs: number,
): Promise<{ readonly alerts: OfficialAlert[]; readonly degraded: boolean }> {
  const validWaypoints = sampledWaypoints.filter(({ waypoint }) => isValidGeoPoint(waypoint.point));
  if (validWaypoints.length === 0) {
    return { alerts: [], degraded: false };
  }

  type Outcome =
    | { readonly status: "fulfilled"; readonly alerts: OfficialAlert[] }
    | { readonly status: "degraded" };

  const outcomes = await mapWithConcurrency(
    validWaypoints,
    MAX_CONCURRENT_BRIGHTSKY_ALERT_REQUESTS,
    async ({ waypoint }): Promise<Outcome> => {
      const params = new URLSearchParams({
        lat: String(waypoint.point.lat),
        lon: String(waypoint.point.lon),
      });
      const url = `${BRIGHTSKY_ALERTS_URL}?${params.toString()}`;
      const cacheKey = `brightsky:alerts:${formatRoundedCoord(waypoint.point.lat)},${formatRoundedCoord(waypoint.point.lon)}`;

      try {
        const alerts = await fetchJsonWithCache(url, {
          ttlSeconds: BRIGHTSKY_ALERTS_CACHE_TTL_SECONDS,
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
