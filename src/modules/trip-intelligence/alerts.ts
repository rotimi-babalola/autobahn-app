import "server-only";
import type { RouteContext } from "@/modules/route-engine";
import { deduplicateAndSortAlerts } from "./alert-merge";
import { fetchBrightSkyAlertsForRoute } from "./brightsky-alerts";
import { fetchNinaAlertsForRoute } from "./nina-alerts";
import { resolveDepartureMs, sampleWaypointsForIntelligence } from "./shared";
import type { OfficialAlertsResult, TripIntelligenceDegradedSource } from "./types";

export async function getOfficialAlerts(route: RouteContext): Promise<OfficialAlertsResult> {
  const sampledWaypoints = sampleWaypointsForIntelligence(route.waypoints);
  const departureMs = resolveDepartureMs(route.departureIso);

  const [brightSkyResult, ninaResult] = await Promise.all([
    fetchBrightSkyAlertsForRoute(sampledWaypoints, departureMs),
    fetchNinaAlertsForRoute(route, departureMs),
  ]);

  const degradedSources: TripIntelligenceDegradedSource[] = [];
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
