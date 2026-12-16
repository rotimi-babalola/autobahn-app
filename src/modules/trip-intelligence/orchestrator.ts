import "server-only";
import type { RouteContext } from "@/modules/route-engine";
import { getOfficialAlerts } from "./alerts";
import { getHolidayAdvisories } from "./holidays";
import { computeTripRiskSummary } from "./risk";
import type { AutobahnTripStats, TripIntelligenceResult } from "./types";
import { getRouteWeather } from "./weather";

const CANONICAL_DEGRADED_ORDER = ["brightsky", "nina", "holidays"] as const;

function consolidateDegradedSources(...lists: ReadonlyArray<readonly string[]>): string[] {
  const present = new Set<string>();
  for (const list of lists) {
    for (const source of list) {
      present.add(source);
    }
  }
  return CANONICAL_DEGRADED_ORDER.filter((source) => present.has(source));
}

export async function getTripIntelligence(
  route: RouteContext,
  autobahnStats?: AutobahnTripStats,
): Promise<TripIntelligenceResult> {
  const [weatherResult, alertsResult, holidaysResult] = await Promise.all([
    getRouteWeather(route).catch(() => ({
      weatherAlongRoute: [],
      degradedSources: ["brightsky"],
    })),
    getOfficialAlerts(route).catch(() => ({
      alerts: [],
      degradedSources: ["brightsky", "nina"],
    })),
    getHolidayAdvisories(route).catch(() => ({
      holidayAdvisories: [],
      degradedSources: ["holidays"],
    })),
  ]);

  const summary = computeTripRiskSummary({
    weatherAlongRoute: weatherResult.weatherAlongRoute,
    alerts: alertsResult.alerts,
    holidayAdvisories: holidaysResult.holidayAdvisories,
    autobahnStats,
  });

  return {
    weatherAlongRoute: weatherResult.weatherAlongRoute,
    alerts: alertsResult.alerts,
    holidayAdvisories: holidaysResult.holidayAdvisories,
    summary,
    degradedSources: consolidateDegradedSources(
      weatherResult.degradedSources,
      alertsResult.degradedSources,
      holidaysResult.degradedSources,
    ),
  };
}
